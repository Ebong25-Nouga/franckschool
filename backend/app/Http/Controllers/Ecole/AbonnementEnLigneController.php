<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Plateforme\Actions\ConfirmerAbonnementEnLigne;
use App\Domaines\Plateforme\Actions\DemarrerAbonnementEnLigne;
use App\Domaines\Plateforme\ClesNelsiusProprietaire;
use App\Domaines\Plateforme\Echeances;
use App\Domaines\Plateforme\Modeles\Abonnement;
use App\Domaines\Plateforme\Modeles\PaiementAbonnement;
use App\Domaines\Plateforme\Modeles\PlanAbonnement;
use App\Domaines\Plateforme\Tarifs;
use App\Http\Controllers\Controller;
use App\Socle\Ecole\EcoleCourante;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Direction > Abonnement (lot 8b, décision 100) : l'école renouvelle en ligne.
 * Elle choisit la formule et 1, 3, 6 ou 12 mois ; le prix vient du serveur.
 * Dès que Nelsius confirme, l'abonnement est prolongé (pas d'attente du propriétaire).
 * shortcut: une école déjà bloquée (« expire ») ne peut plus se connecter, donc ne renouvelle
 * pas ici : elle paie le propriétaire comme au lot 7d ; à revoir si les blocages deviennent fréquents.
 */
class AbonnementEnLigneController extends Controller
{
    // L'école est lue à chaque demande (pas dans le constructeur : le contrôleur peut être gardé d'une demande à l'autre).
    public function voir(EcoleCourante $ecole): JsonResponse
    {
        $reglages = Tarifs::reglages();
        $courant = Echeances::courant((int) $ecole->id());

        return response()->json(['data' => [
            'disponible' => ClesNelsiusProprietaire::configure(),
            'abonnement' => $courant === null ? null : Echeances::etat($courant, $reglages) + ['plan_id' => $courant->plan_id],
            'formules' => PlanAbonnement::where('actif', true)->whereNotNull('prix_mensuel')->orderBy('ordre')->orderBy('id')->get()
                ->map(fn (PlanAbonnement $p) => [
                    'id' => $p->id, 'nom' => $p->nom,
                    'prix' => collect(Tarifs::DUREES)->mapWithKeys(fn (int $m) => [$m => Tarifs::prix((int) $p->prix_mensuel, $m, $reglages)]),
                ])->values(),
        ]]);
    }

    public function demarrer(Request $request, DemarrerAbonnementEnLigne $demarrer, EcoleCourante $ecole): JsonResponse
    {
        $d = $request->validate([
            'plan_id' => ['required', 'integer', Rule::exists('plans_abonnements', 'id')->where('actif', true)],
            'duree_mois' => ['required', 'integer', Rule::in(Tarifs::DUREES)],
        ], ['plan_id.exists' => 'Choisissez une formule en vente.', 'duree_mois.in' => 'Choisissez une durée : 1, 3, 6 ou 12 mois.']);
        $admin = $request->user();
        if (! $admin instanceof Utilisateur) {
            throw new AccessDeniedHttpException;
        }

        $resultat = $demarrer->renouvellement($admin, (int) $ecole->id(), PlanAbonnement::findOrFail($d['plan_id']), (int) $d['duree_mois']);

        return response()->json(['data' => $resultat], 201);
    }

    /** Page de retour : où en est ce paiement ? (seulement un paiement de CETTE école). */
    public function suivre(string $reference, ConfirmerAbonnementEnLigne $confirmer, EcoleCourante $ecole): JsonResponse
    {
        $trouver = fn (): PaiementAbonnement => PaiementAbonnement::where('mode', 'en_ligne')->where('reference_externe', $reference)
            ->where('etablissement_id', $ecole->id())->first() ?? throw new NotFoundHttpException;
        $paiement = $trouver();

        if (in_array($paiement->statut, ['en_attente', 'echoue'], true)) {
            try {
                $confirmer->executer($reference, DemarrerAbonnementEnLigne::client()->etat($reference));
                $paiement = $trouver();
            } catch (\Throwable $e) {
                report($e); // Nelsius injoignable : la vérification horaire rattrapera
            }
        }
        $periode = $paiement->abonnement_id === null ? null : Abonnement::find($paiement->abonnement_id);

        return response()->json(['data' => [
            'reference' => $reference, 'numero' => $paiement->numero, 'statut' => $paiement->statut,
            'montant' => $paiement->montant, 'duree_mois' => $paiement->duree_mois,
            'date_debut' => $periode?->date_debut->toDateString(), 'date_fin' => $periode?->date_fin->toDateString(),
        ]]);
    }
}
