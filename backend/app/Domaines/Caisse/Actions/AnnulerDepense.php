<?php

namespace App\Domaines\Caisse\Actions;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Caisse\Compteurs;
use App\Domaines\Caisse\Modeles\Depense;
use App\Domaines\Caisse\Modeles\Transaction;
use App\Domaines\Journal\Journaliser;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

/**
 * Annuler une dépense faite par erreur (décision 086).
 *
 * Exemple : « TRX-2026-00015 · 35 000 FCFA » saisie deux fois. Rien n'est
 * effacé : une écriture inverse « annulation / entree » de 35 000 FCFA est
 * créée (TRX-2026-00016), la transaction d'origine passe « annulee » et la
 * dépense garde qui l'a annulée, quand et pourquoi. Une seule fois.
 */
final class AnnulerDepense
{
    public function __construct(private Journaliser $journal, private Compteurs $compteurs) {}

    public function executer(Utilisateur $auteur, Depense $depense, string $motif): Depense
    {
        // 3 essais : MySQL peut abandonner une transaction bloquée (erreur 1213).
        return DB::transaction(function () use ($auteur, $depense, $motif) {
            $depense = Depense::whereKey($depense->id)->lockForUpdate()->with('transaction.annee')->firstOrFail();

            if ($depense->estAnnulee()) {
                throw new ConflictHttpException(__('Cette dépense est déjà annulée.'));
            }

            $origine = $depense->transaction;
            $inverse = new Transaction([
                'annee_scolaire_id' => $origine->annee_scolaire_id,
                'numero' => sprintf('TRX-%d-%05d', (int) substr($origine->annee->libelle, 0, 4), $this->compteurs->suivant('transaction', $origine->annee_scolaire_id)),
                'type' => 'annulation', 'sens' => 'entree', 'montant' => $origine->montant,
                'mode_paiement_id' => $origine->mode_paiement_id, 'statut' => 'validee',
            ]);
            $inverse->transaction_origine_id = $origine->id;
            $inverse->effectue_par = $auteur->id;
            $inverse->save();

            $origine->statut = 'annulee';
            $origine->save();

            $depense->annulee_le = now();
            $depense->annulee_par = $auteur->id;
            $depense->motif_annulation = $motif;
            $depense->transaction_annulation_id = $inverse->id;
            $depense->save();

            $this->journal->ecrire($auteur, 'annulation', 'Dépenses', 'depense', $depense->id,
                sprintf('Dépense %s annulée : %s, %s (motif : %s)', $origine->numero, $depense->libelle, EnregistrerDepense::fcfa($origine->montant), $motif),
                ['montant' => $origine->montant, 'motif' => $motif, 'transaction' => $origine->numero, 'ecriture_inverse' => $inverse->numero,
                    'avant' => ['statut' => 'validee'], 'apres' => ['statut' => 'annulee']]);

            return $depense;
        }, 3);
    }
}
