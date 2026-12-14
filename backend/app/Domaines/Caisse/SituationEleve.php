<?php

namespace App\Domaines\Caisse;

use App\Domaines\Caisse\Modeles\FraisScolaire;
use App\Domaines\Caisse\Modeles\Paiement;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Socle\Temps\HeureLocale;
use Illuminate\Database\Eloquent\Builder;

/**
 * Ce qu'un élève doit, a payé et doit encore pour l'année, avec ses
 * paiements et leurs reçus. Même réponse pour la secrétaire et le parent.
 */
final class SituationEleve
{
    /** @return array<string, mixed> */
    public static function pour(Inscription $inscription): array
    {
        $inscription->loadMissing('classe', 'eleve', 'annee');
        $frais = FraisScolaire::where('annee_scolaire_id', $inscription->annee_scolaire_id)
            ->where('niveau_id', $inscription->classe->niveau_id)->where('type', 'scolarite')->with('echeances')->first();

        // Tous les paiements de scolarité de l'année, même faits avant un changement de classe.
        $paiements = self::requetePaiements($inscription)
            ->with('transaction.mode', 'transaction.auteur', 'recu', 'repartition')->latest('id')->get();

        return [
            'inscription' => [
                'id' => $inscription->id,
                'eleve' => ['id' => $inscription->eleve->id, 'nom' => $inscription->eleve->nom, 'prenom' => $inscription->eleve->prenom, 'matricule' => $inscription->eleve->matricule],
                'classe' => ['id' => $inscription->classe->id, 'nom' => $inscription->classe->nom],
                'annee' => $inscription->annee->libelle,
            ],
            'situation' => $frais === null ? null : RepartitionPaiements::situation($frais, (int) $paiements->sum('montant')),
            'paiements' => $paiements->map(fn (Paiement $p) => self::presenterPaiement($p))->values()->all(),
        ];
    }

    /** Somme payée pour la scolarité de l'année de cette inscription (tous niveaux confondus). */
    public static function payeScolarite(Inscription $inscription): int
    {
        return (int) self::requetePaiements($inscription)->sum('montant');
    }

    /** @return Builder<Paiement> */
    private static function requetePaiements(Inscription $inscription): Builder
    {
        return Paiement::valides()->where('inscription_id', $inscription->id)
            ->whereIn('frais_scolaire_id', FraisScolaire::where('annee_scolaire_id', $inscription->annee_scolaire_id)
                ->where('type', 'scolarite')->select('id'));
    }

    /** @return array<string, mixed> */
    public static function presenterPaiement(Paiement $p): array
    {
        return [
            'id' => $p->id,
            'montant' => $p->montant,
            'date' => HeureLocale::versLocal($p->created_at)->format('Y-m-d H:i'),
            'mode' => $p->transaction->mode->libelle,
            'reference' => $p->transaction->reference_externe,
            'payeur' => $p->payeur_nom,
            'encaisse_par' => $p->transaction->auteur?->nomComplet(),
            'transaction' => $p->transaction->numero,
            'recu' => $p->recu === null ? null : ['id' => $p->recu->id, 'numero' => $p->recu->numero],
            'repartition' => $p->repartition->map(fn ($r) => ['libelle' => $r->libelle, 'montant' => $r->montant_affecte])->values()->all(),
        ];
    }
}
