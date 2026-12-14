<?php

namespace App\Domaines\Caisse;

use App\Domaines\Caisse\Modeles\FraisScolaire;
use App\Socle\Temps\HeureLocale;

/**
 * L'argent va d'abord à la tranche la plus ancienne (décision 084).
 *
 * Exemple : tranches 25 000 / 50 000 / 50 000 / 25 000, déjà payé 60 000.
 *  - situation : Inscription payée, Tranche 1 : 35 000 sur 50 000, le reste à payer.
 *  - nouveau paiement de 40 000 : 15 000 finissent la Tranche 1, 25 000 vont sur la Tranche 2.
 *
 * Tout est calculé depuis le total payé : quand l'administration change les
 * tranches, la situation suit d'elle-même, sans toucher aux paiements.
 */
final class RepartitionPaiements
{
    /**
     * @return array{total: int, paye: int, reste: int, tranches: list<array<string, mixed>>, prochaine: array<string, mixed>|null}
     */
    public static function situation(FraisScolaire $frais, int $paye): array
    {
        $restant = $paye;
        $aujourdhui = HeureLocale::aujourdhui();
        $tranches = [];

        foreach ($frais->tranches() as $t) {
            $part = min($restant, $t['montant']);
            $restant -= $part;
            $reste = $t['montant'] - $part;
            $tranches[] = [...$t, 'paye' => $part, 'reste' => $reste, 'statut' => match (true) {
                $reste === 0 => 'payee',
                $t['date_limite'] < $aujourdhui => 'en_retard',
                $part > 0 => 'partielle',
                default => 'a_payer',
            }];
        }

        $prochaine = collect($tranches)->first(fn (array $t) => $t['reste'] > 0);

        return [
            'total' => $frais->montant_total,
            'paye' => $paye,
            'reste' => max(0, $frais->montant_total - $paye),
            'tranches' => $tranches,
            'prochaine' => $prochaine,
        ];
    }

    /**
     * Part d'un nouveau paiement sur chaque tranche.
     *
     * @return list<array{numero_tranche: int, libelle: string, montant_affecte: int}>
     */
    public static function repartir(FraisScolaire $frais, int $dejaPaye, int $montant): array
    {
        $parts = [];
        $avant = $dejaPaye;
        $aPlacer = $montant;

        foreach ($frais->tranches() as $t) {
            $dejaSurLaTranche = min($avant, $t['montant']);
            $avant -= $dejaSurLaTranche;
            $part = min($aPlacer, $t['montant'] - $dejaSurLaTranche);

            if ($part > 0) {
                $parts[] = ['numero_tranche' => $t['numero'], 'libelle' => $t['libelle'], 'montant_affecte' => $part];
                $aPlacer -= $part;
            }
        }

        return $parts;
    }
}
