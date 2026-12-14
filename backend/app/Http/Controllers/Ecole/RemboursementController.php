<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Caisse\Actions\GererRemboursements;
use App\Domaines\Caisse\Modeles\DemandeRemboursement;
use App\Domaines\Caisse\Modeles\Paiement;
use App\Domaines\Caisse\SituationEleve;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Http\Controllers\Controller;
use App\Socle\Temps\HeureLocale;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;

/**
 * Remboursements (décision 087).
 *  - droit « remboursements » : voir, demander, exécuter (rendre l'argent) ;
 *  - droit « remboursements.approuver » : voir, approuver ou refuser.
 */
class RemboursementController extends Controller
{
    /** Garde-fou : la liste montre au plus ces demandes (les plus récentes). */
    private const LIGNES_MAX = 300;

    /** Les demandes, les plus récentes d'abord, avec le nombre en attente de décision. */
    public function lister(): JsonResponse
    {
        $demandes = DemandeRemboursement::with('paiement.transaction', 'inscription.eleve', 'inscription.classe',
            'transaction.mode', 'demandeur', 'decideur', 'executant')->latest('id')->limit(self::LIGNES_MAX)->get();

        return response()->json([
            'data' => $demandes->map(fn (DemandeRemboursement $d) => self::presenter($d))->values()->all(),
            'meta' => [
                'en_attente' => DemandeRemboursement::where('statut', 'en_attente')->count(),
                'a_executer' => DemandeRemboursement::where('statut', 'approuvee')->count(),
            ],
        ]);
    }

    /** Les paiements de l'élève, avec ce qu'on peut encore rendre sur chacun. */
    public function paiements(Inscription $inscription): JsonResponse
    {
        $paiements = Paiement::valides()->where('inscription_id', $inscription->id)->with('transaction.mode')->latest('id')->get();
        $rendus = SituationEleve::rendusParPaiement($paiements->pluck('id')->all());
        $enCours = DemandeRemboursement::whereIn('paiement_id', $paiements->pluck('id'))
            ->whereIn('statut', ['en_attente', 'approuvee'])->pluck('paiement_id')->flip();

        return response()->json(['data' => $paiements->map(fn (Paiement $p) => [
            'id' => $p->id,
            'transaction' => $p->transaction->numero,
            'date' => HeureLocale::versLocal($p->created_at)->format('Y-m-d H:i'),
            'montant' => $p->montant,
            'mode' => $p->transaction->mode->libelle,
            'rembourse' => $rendus[$p->id] ?? 0,
            'remboursable' => GererRemboursements::remboursable($p),
            'demande_en_cours' => $enCours->has($p->id),
        ])->values()->all()]);
    }

    public function demander(Request $request, GererRemboursements $action): JsonResponse
    {
        $d = $request->validate([
            'paiement_id' => ['required', 'integer'],
            'montant' => ['required', 'integer', 'min:1'],
            'motif' => ['required', 'string', 'min:5', 'max:255'],
        ], [
            'paiement_id.required' => 'Choisissez le paiement à rembourser.',
            'montant.required' => 'Saisissez le montant à rendre.',
            'montant.min' => 'Saisissez le montant à rendre.',
            'motif.required' => 'Expliquez pourquoi (5 caractères au moins).',
            'motif.min' => 'Expliquez pourquoi (5 caractères au moins).',
        ]);
        // Cherché dans l'école courante seulement : le paiement d'une autre école donne 404.
        $paiement = Paiement::findOrFail($d['paiement_id']);

        $demande = $action->demander($this->utilisateur($request), $paiement, (int) $d['montant'], trim($d['motif']));

        return response()->json(['data' => self::presenter($this->recharger($demande))], 201);
    }

    public function decider(Request $request, DemandeRemboursement $demande, GererRemboursements $action): JsonResponse
    {
        $d = $request->validate([
            'decision' => ['required', Rule::in(['approuver', 'refuser'])],
            'commentaire' => ['required', 'string', 'min:3', 'max:255'],
        ], [
            'decision.in' => 'Choisissez « approuver » ou « refuser ».',
            'commentaire.required' => 'Ajoutez un commentaire (3 caractères au moins).',
            'commentaire.min' => 'Ajoutez un commentaire (3 caractères au moins).',
        ]);

        $demande = $action->decider($this->utilisateur($request), $demande, $d['decision'] === 'approuver', trim($d['commentaire']));

        return response()->json(['data' => self::presenter($this->recharger($demande))]);
    }

    public function executer(Request $request, DemandeRemboursement $demande, GererRemboursements $action): JsonResponse
    {
        $d = $request->validate([
            'mode' => ['required', 'string', Rule::exists('modes_paiement', 'code')->where('actif', true)],
            'reference_externe' => ['nullable', 'string', 'max:100'],
        ], ['mode.exists' => 'Choisissez un mode de paiement de la liste.']);
        $reference = trim((string) ($d['reference_externe'] ?? ''));

        $demande = $action->executer($this->utilisateur($request), $demande, $d['mode'], $reference === '' ? null : $reference);

        return response()->json(['data' => self::presenter($this->recharger($demande))]);
    }

    private function recharger(DemandeRemboursement $d): DemandeRemboursement
    {
        return $d->load('paiement.transaction', 'inscription.eleve', 'inscription.classe', 'transaction.mode', 'demandeur', 'decideur', 'executant');
    }

    /** @return array<string, mixed> */
    public static function presenter(DemandeRemboursement $d): array
    {
        $eleve = $d->inscription->eleve;

        return [
            'id' => $d->id,
            'statut' => $d->statut,
            'date' => $d->created_at->toIso8601String(),
            'eleve' => mb_strtoupper($eleve->nom).' '.$eleve->prenom,
            'classe' => $d->inscription->classe->nom,
            'paiement' => ['id' => $d->paiement_id, 'transaction' => $d->paiement->transaction->numero, 'montant' => $d->paiement->montant],
            'montant' => $d->montant,
            'motif' => $d->motif,
            'demandee_par' => $d->demandeur->nomComplet(),
            'decision' => $d->decidee_le === null ? null : [
                'par' => $d->decideur?->nomComplet(), 'le' => $d->decidee_le->toIso8601String(), 'commentaire' => $d->commentaire_decision,
            ],
            'execution' => $d->executee_le === null ? null : [
                'par' => $d->executant?->nomComplet(), 'le' => $d->executee_le->toIso8601String(),
                'transaction' => $d->transaction?->numero, 'mode' => $d->transaction?->mode->libelle,
                'reference' => $d->transaction?->reference_externe,
            ],
        ];
    }

    private function utilisateur(Request $request): Utilisateur
    {
        $u = $request->user();

        return $u instanceof Utilisateur ? $u : throw new AccessDeniedHttpException;
    }
}
