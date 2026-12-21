<?php

namespace App\Domaines\Plateforme\Actions;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Domaines\Journal\Journaliser;
use App\Domaines\Notifications\Actions\Notifier;
use App\Domaines\Plateforme\Echeances;
use App\Domaines\Plateforme\Modeles\Abonnement;
use App\Domaines\Plateforme\Modeles\HistoriqueAbonnement;
use App\Domaines\Plateforme\Modeles\PaiementAbonnement;
use App\Domaines\Plateforme\Tarifs;
use App\Socle\Ecole\EcoleCourante;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Le Super Admin confirme un paiement reçu (décision 095) :
 *  - une nouvelle période commence le lendemain de la fin en cours (ou aujourd'hui si l'école est bloquée) ;
 *    ex. fin le 30 juin, 6 mois payés → du 1er juillet au 31 décembre ;
 *  - la formule peut changer (celle du paiement) ;
 *  - une école bloquée (« expire ») est débloquée tout de suite ;
 *  - les administrateurs de l'école sont prévenus (cloche, e-mail, téléphone).
 */
final class ValiderPaiementAbonnement
{
    public function __construct(private EcoleCourante $ecole, private Notifier $notifier, private Journaliser $journal) {}

    public function executer(PaiementAbonnement $paiement, Utilisateur $auteur, ?string $motif): Abonnement
    {
        return DB::transaction(function () use ($paiement, $auteur, $motif) {
            // L'école d'abord : la photo de la base (REPEATABLE READ) est prise après ce verrou,
            // donc un paiement confirmé juste avant pour la même école est bien vu ici.
            $ecole = Etablissement::lockForUpdate()->findOrFail($paiement->etablissement_id);
            $paiement = PaiementAbonnement::lockForUpdate()->findOrFail($paiement->id);
            $paiement->load('plan:id,nom');
            if (! in_array($paiement->statut, PaiementAbonnement::A_TRAITER, true)) {
                throw ValidationException::withMessages(['motif' => __('Ce paiement a déjà été traité.')]);
            }
            if ($paiement->montant !== $paiement->montant_attendu && mb_strlen(trim((string) $motif)) < 5) {
                throw ValidationException::withMessages(['motif' => __('Le montant reçu n\'est pas le montant attendu : indiquez pourquoi vous le validez (5 caractères au moins).')]);
            }

            $courant = Echeances::courant($ecole->id);
            $courant = $courant === null ? null : Abonnement::lockForUpdate()->find($courant->id);

            $aujourdhui = Echeances::aujourdhui();
            $enCours = $courant !== null && in_array($courant->statut, ['essai', 'actif', 'grace'], true);
            $debut = $enCours ? Echeances::fin($courant)->addDay() : $aujourdhui;
            // Pendant les jours en plus, la suite part quand même du lendemain de la fin : ces jours ont été utilisés.
            // Débordement permis : un départ le 31/01 pour 1 mois finit le 02/03 (un mois plein), pas le 27/02.
            $fin = $debut->addMonthsWithOverflow($paiement->duree_mois)->subDay();

            $nouveau = Abonnement::create([
                'etablissement_id' => $ecole->id,
                'plan_id' => $paiement->plan_id,
                'statut' => 'actif',
                'duree_mois' => $paiement->duree_mois,
                'mois_offerts' => $paiement->duree_mois === 12 ? (int) Tarifs::reglages()['mois_offerts_12_mois'] : 0,
                'montant' => $paiement->montant,
                'date_debut' => $debut->toDateString(),
                'date_fin' => $fin->toDateString(),
                'est_essai' => false,
                'abonnement_precedent_id' => $courant?->id,
                'cree_par' => $auteur->id,
            ]);
            if ($courant?->statut === 'grace') {
                $courant->update(['statut' => 'expire']);
            }
            $ancienStatutEcole = $ecole->statut;
            if ($ecole->statut === 'expire') {
                $ecole->update(['statut' => 'actif']);
            }

            $paiement->update([
                'statut' => 'confirme', 'abonnement_id' => $nouveau->id, 'traite_par' => $auteur->id,
                'traite_le' => now(), 'motif_traitement' => filled($motif) ? $motif : 'Paiement vérifié',
            ]);

            $periode = 'du '.$debut->format('d/m/Y').' au '.$fin->format('d/m/Y');
            HistoriqueAbonnement::create([
                'etablissement_id' => $ecole->id,
                'abonnement_id' => $nouveau->id,
                'ancien_plan_id' => $courant?->plan_id,
                'nouveau_plan_id' => $paiement->plan_id,
                'ancien_statut' => $courant?->statut,
                'nouveau_statut' => 'paiement',
                'motif' => "Paiement {$paiement->numero} confirmé : {$paiement->plan->nom}, {$paiement->duree_mois} mois, {$periode}",
                'effectue_par' => $auteur->id,
            ]);
            $this->journal->ecrire($auteur, 'modification', 'Paiements des écoles', 'paiement_abonnement', $paiement->id,
                "Paiement {$paiement->numero} confirmé ({$ecole->nom}, {$paiement->montant} FCFA)",
                ['avant' => ['statut_ecole' => $ancienStatutEcole], 'apres' => ['statut_ecole' => $ecole->statut, 'periode' => $periode]]);

            $this->ecole->dans($ecole->id, fn () => $this->notifier->envoyer($this->notifier->administrateurs(), 'abonnement_paye', 'paiements',
                fn () => __("Paiement de l'abonnement reçu"),
                fn () => __('Merci ! Paiement de :montant FCFA reçu. Abonnement :formule :periode.',
                    ['montant' => number_format($paiement->montant, 0, ',', ' '), 'formule' => $paiement->plan->nom,
                        'periode' => __('du :debut au :fin', ['debut' => $debut->format('d/m/Y'), 'fin' => $fin->format('d/m/Y')])]),
                '/direction', $nouveau));

            return $nouveau;
        });
    }
}
