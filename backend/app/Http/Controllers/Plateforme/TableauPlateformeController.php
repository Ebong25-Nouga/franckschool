<?php

namespace App\Http\Controllers\Plateforme;

use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\Plateforme\Modeles\DemandeInscription;
use App\Domaines\Plateforme\Modeles\PaiementAbonnement;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;

/**
 * Lot 9e-5 : les chiffres réels de la plateforme pour le Super Admin
 * (accueil « Toutes les écoles », Statistiques, liste « À traiter »).
 * Exemple : 12 écoles, 1 840 élèves inscrits cette année, 2 paiements à vérifier.
 */
class TableauPlateformeController extends Controller
{
    public function voir(): JsonResponse
    {
        // Élèves inscrits (en attente ou actifs) dans l'année active de chaque école.
        $eleves = DB::table('inscriptions')
            ->join('annees_scolaires', 'annees_scolaires.id', '=', 'inscriptions.annee_scolaire_id')
            ->where('annees_scolaires.statut', 'active')
            ->whereIn('inscriptions.statut', Inscription::STATUTS_EN_COURS)
            ->groupBy('inscriptions.etablissement_id')
            ->pluck(DB::raw('COUNT(*)'), 'inscriptions.etablissement_id');

        $comptes = DB::table('utilisateurs')
            ->whereNotNull('etablissement_id')->whereNull('deleted_at')->where('statut', 'actif')
            ->groupBy('etablissement_id')
            ->pluck(DB::raw('COUNT(*)'), 'etablissement_id');

        $ecoles = DB::table('etablissements')->pluck('statut', 'id');
        $mois = now('Africa/Douala');
        $echeances = PaiementsAbonnementsController::echeances();

        return response()->json(['data' => [
            'ecoles' => ['total' => $ecoles->count(), 'par_statut' => $ecoles->countBy()->all()],
            'eleves' => (int) $eleves->sum(),
            'utilisateurs' => (int) $comptes->sum(),
            'par_ecole' => $ecoles->keys()->mapWithKeys(fn ($id) => [$id => [
                'eleves' => (int) ($eleves[$id] ?? 0), 'utilisateurs' => (int) ($comptes[$id] ?? 0),
            ]])->all(),
            'revenus_mois' => (int) PaiementAbonnement::where('statut', 'confirme')
                ->whereBetween('date_paiement', [$mois->copy()->startOfMonth()->toDateString(), $mois->copy()->endOfMonth()->toDateString()])
                ->sum('montant'),
            'a_traiter' => [
                'demandes' => DemandeInscription::where('statut', 'a_verifier')->count(),
                'paiements' => PaiementAbonnement::whereIn('statut', PaiementAbonnement::A_TRAITER)->count(),
                'remboursements' => PaiementAbonnement::where('statut', 'a_rembourser')->count()
                    + DemandeInscription::where('statut', 'a_rembourser')->count(),
                'echeances' => count($echeances),
            ],
            'echeances' => $echeances,
        ]]);
    }
}
