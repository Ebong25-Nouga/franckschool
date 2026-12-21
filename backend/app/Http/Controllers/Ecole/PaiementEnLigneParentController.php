<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Eleves\Modeles\Eleve;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\PaiementEnLigne\Actions\ConfirmerPaiementEnLigne;
use App\Domaines\PaiementEnLigne\Actions\DemarrerPaiementEnLigne;
use App\Domaines\PaiementEnLigne\ClientNelsius;
use App\Domaines\PaiementEnLigne\EtatScolarite;
use App\Domaines\PaiementEnLigne\Modeles\PaiementEnLigne;
use App\Domaines\Structure\Modeles\ParametresEtablissement;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Espace parent, lot 8a : payer la scolarité en ligne (Nelsius).
 * Même règle que la scolarité : être parent de CET élève avec l'accès à
 * l'espace parent, sinon 404. Un parent ne voit que SES paiements en ligne.
 */
class PaiementEnLigneParentController extends Controller
{
    /** Ce que le parent peut payer maintenant : reste, réservé (paiement en cours), maximum, minimum. */
    public function etat(Request $request, Eleve $eleve): JsonResponse
    {
        $parent = $this->parent($request);
        $inscription = $this->inscription($parent, $eleve);
        $parametres = ParametresEtablissement::firstOrFail();
        $actif = $parametres->paiementEnLigneActif();
        $enPause = $parametres->nelsiusConfigure() && $parametres->paiementEnLigneBloque();

        if ($inscription === null) {
            return response()->json(['data' => ['actif' => $actif, 'en_pause' => $enPause, 'scolarite' => null, 'en_cours' => []]]);
        }

        $enCours = PaiementEnLigne::where('inscription_id', $inscription->id)->reservant()->oldest('id')->get();

        return response()->json(['data' => [
            'actif' => $actif,
            'en_pause' => $enPause,
            'scolarite' => EtatScolarite::pour($inscription),
            'en_cours' => $enCours->map(fn (PaiementEnLigne $p) => [
                'montant' => $p->montant, 'expire_a' => $p->expire_a->toIso8601String(),
                'mien' => $p->utilisateur_id === $parent->id,
                // La référence seulement pour SON paiement : elle ouvre la page de retour.
                'reference' => $p->utilisateur_id === $parent->id ? $p->reference : null,
            ])->values()->all(),
        ]]);
    }

    public function demarrer(Request $request, Eleve $eleve, DemarrerPaiementEnLigne $demarrer): JsonResponse
    {
        $parent = $this->parent($request);
        $d = $request->validate(['montant' => ['required', 'integer', 'min:1', 'max:100000000']]);
        $inscription = $this->inscription($parent, $eleve)
            ?? throw new HttpException(409, __('Cet enfant n\'est pas inscrit cette année.'));

        $resultat = $demarrer->executer($parent, $inscription, (int) $d['montant']);

        return response()->json(['data' => [
            'reference' => $resultat['paiement']->reference,
            'adresse' => $resultat['adresse'],
        ]], 201);
    }

    /**
     * Page « retour de paiement » (plan B si l'avis de Nelsius n'arrive pas) :
     * tant que le paiement est en attente, on redemande son état à Nelsius.
     */
    public function voir(Request $request, string $reference, ConfirmerPaiementEnLigne $confirmer): JsonResponse
    {
        $paiement = PaiementEnLigne::where('reference', $reference)
            ->where('utilisateur_id', $this->parent($request)->id)->first()
            ?? throw new NotFoundHttpException;

        if (! $paiement->estTermine()) {
            $cle = ParametresEtablissement::firstOrFail()->nelsius_cle_secrete;

            try {
                if (filled($cle)) {
                    $paiement = $confirmer->executer($paiement, (new ClientNelsius((string) $cle))->etat($paiement->reference));
                }
            } catch (HttpException) {
                // Nelsius injoignable : on montre l'état connu, la page redemandera.
            }
        }

        $paiement->loadMissing('paiement.recu', 'inscription.eleve');
        $eleve = $paiement->inscription->eleve;
        $recu = $paiement->paiement?->recu;

        return response()->json(['data' => [
            'reference' => $paiement->reference,
            'statut' => $paiement->statut,
            'montant' => $paiement->montant,
            'montant_en_trop' => $paiement->montant_en_trop,
            'expire_a' => $paiement->expire_a->toIso8601String(),
            'eleve' => ['id' => $eleve->id, 'prenom' => $eleve->prenom, 'nom' => $eleve->nom],
            'recu' => $recu === null ? null : ['id' => $recu->id, 'numero' => $recu->numero],
        ]]);
    }

    private function parent(Request $request): Utilisateur
    {
        $utilisateur = $request->user();

        return $utilisateur instanceof Utilisateur ? $utilisateur : throw new AccessDeniedHttpException;
    }

    private function inscription(Utilisateur $parent, Eleve $eleve): ?Inscription
    {
        $estParent = $eleve->tuteurs()->where('tuteurs.utilisateur_id', $parent->id)
            ->wherePivot('acces_espace_parent', true)->exists();

        if (! $estParent) {
            throw new NotFoundHttpException;
        }

        return $eleve->inscriptions()->whereIn('statut', Inscription::STATUTS_EN_COURS)->latest('id')->first();
    }
}
