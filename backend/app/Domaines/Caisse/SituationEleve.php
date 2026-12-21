<?php

namespace App\Domaines\Caisse;

use App\Domaines\Caisse\Modeles\DemandeRemboursement;
use App\Domaines\Caisse\Modeles\FraisScolaire;
use App\Domaines\Caisse\Modeles\Paiement;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Socle\Temps\HeureLocale;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;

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
        $rendus = self::rendusParPaiement($paiements->pluck('id')->all());
        $paye = (int) $paiements->sum('montant') - array_sum($rendus);

        return [
            'inscription' => [
                'id' => $inscription->id,
                'eleve' => ['id' => $inscription->eleve->id, 'nom' => $inscription->eleve->nom, 'prenom' => $inscription->eleve->prenom, 'matricule' => $inscription->eleve->matricule],
                'classe' => ['id' => $inscription->classe->id, 'nom' => $inscription->classe->nom],
                'annee' => $inscription->annee->libelle,
            ],
            'situation' => $frais === null ? null : RepartitionPaiements::situation($frais, $paye),
            'paiements' => $paiements->map(fn (Paiement $p) => self::presenterPaiement($p, $rendus[$p->id] ?? 0))->values()->all(),
        ];
    }

    /**
     * Somme payée pour la scolarité de l'année de cette inscription (tous niveaux
     * confondus), moins l'argent déjà rendu (remboursements exécutés, décision 087).
     */
    public static function payeScolarite(Inscription $inscription): int
    {
        $paiements = self::requetePaiements($inscription)->get(['id', 'montant']);

        return (int) $paiements->sum('montant') - array_sum(self::rendusParPaiement($paiements->pluck('id')->all()));
    }

    /**
     * Argent déjà rendu, par paiement : [paiement_id => montant].
     *
     * @param  list<int>  $paiementIds
     * @return array<int, int>
     */
    public static function rendusParPaiement(array $paiementIds): array
    {
        if ($paiementIds === []) {
            return [];
        }

        return DemandeRemboursement::whereIn('paiement_id', $paiementIds)->where('statut', 'executee')
            ->groupBy('paiement_id')->selectRaw('paiement_id, SUM(montant) as total')->toBase()->get()
            ->mapWithKeys(fn (object $l) => [(int) $l->paiement_id => (int) $l->total])->all();
    }

    /** @return Builder<Paiement> */
    private static function requetePaiements(Inscription $inscription): Builder
    {
        return Paiement::valides()->where('inscription_id', $inscription->id)
            ->whereIn('frais_scolaire_id', FraisScolaire::where('annee_scolaire_id', $inscription->annee_scolaire_id)
                ->where('type', 'scolarite')->select('id'));
    }

    /** @return array<string, mixed> */
    public static function presenterPaiement(Paiement $p, int $rendu = 0): array
    {
        return [
            'id' => $p->id,
            'montant' => $p->montant,
            'rembourse' => $rendu,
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

    /**
     * Scolarité attendue et versée (moins l'argent déjà rendu) pour chaque inscription.
     *
     * @param  Collection<int, Inscription>  $inscrits
     * @return array<int, array{0: int, 1: int}> [attendu, versé] rangés par id d'inscription
     */
    public static function attenduEtVerse(?AnneeScolaire $annee, Collection $inscrits): array
    {
        $frais = $annee === null ? collect() : FraisScolaire::where('annee_scolaire_id', $annee->id)->where('type', 'scolarite')->get()->keyBy('niveau_id');
        $paiements = $frais->isEmpty() ? collect() : Paiement::valides()->whereIn('inscription_id', $inscrits->modelKeys())
            ->whereIn('frais_scolaire_id', $frais->modelKeys())->get(['id', 'inscription_id', 'montant']);
        $rendus = self::rendusParPaiement($paiements->pluck('id')->all());
        $payes = $paiements->groupBy('inscription_id')->map(fn ($l) => (int) $l->sum('montant') - (int) $l->sum(fn (Paiement $p) => $rendus[$p->id] ?? 0));

        return $inscrits->mapWithKeys(fn (Inscription $i) => [$i->id => [
            (int) ($frais->get($i->classe?->niveau_id)?->montant_total ?? 0), (int) ($payes[$i->id] ?? 0),
        ]])->all();
    }
}
