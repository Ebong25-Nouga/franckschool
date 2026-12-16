<?php

namespace App\Domaines\Plateforme;

use App\Domaines\Plateforme\Modeles\ConfigurationPlateforme;
use InvalidArgumentException;

/**
 * Prix selon la durée (décision 090, remplace 045). Mêmes règles pour toutes
 * les formules :
 *  - 3 mois : −10 % ; 6 mois : −15 % ;
 *  - 12 mois : 2 mois offerts, puis −20 % sur le reste.
 * Exemple : Établissement à 40 000 FCFA → 12 mois = 40 000 × 10 × 0,80 = 320 000 FCFA.
 * Toutes les valeurs sont des réglages modifiables par le Super Admin.
 */
final class Tarifs
{
    public const DUREES = [1, 3, 6, 12];

    public const RUBRIQUE = 'formules';

    /** Réglages de départ : clé courte => [valeur, type, description]. */
    public const PAR_DEFAUT = [
        'reduction_3_mois' => [10, 'nombre', 'Réduction pour 3 mois payés en une fois (%)'],
        'reduction_6_mois' => [15, 'nombre', 'Réduction pour 6 mois payés en une fois (%)'],
        'reduction_12_mois' => [20, 'nombre', 'Réduction pour 12 mois, appliquée après les mois offerts (%)'],
        'mois_offerts_12_mois' => [2, 'nombre', 'Mois non payés sur 12 mois'],
        'duree_essai_jours' => [30, 'nombre', 'Essai gratuit à l\'inscription, une fois par école (jours)'],
        // Décision 094 : les rappels et les jours en plus dépendent de la durée payée.
        'rappels_avant_echeance_jours' => [[15, 7, 1], 'liste', 'Rappels avant la fin, abonnement de 12 mois (jours)'],
        'rappels_autres_durees_jours' => [[7, 1], 'liste', 'Rappels avant la fin, autres durées et essai (jours)'],
        'delai_grace_jours' => [15, 'nombre', 'Jours en plus après la fin, abonnement de 12 mois'],
        'delai_grace_6_mois_jours' => [5, 'nombre', 'Jours en plus après la fin, abonnement de 6 mois'],
    ];

    public static function cle(string $nomCourt): string
    {
        return self::RUBRIQUE.'.'.$nomCourt;
    }

    /**
     * Les réglages en vigueur (valeur de départ si la ligne manque).
     *
     * @return array<string, mixed>
     */
    public static function reglages(): array
    {
        $enBase = ConfigurationPlateforme::where('rubrique', self::RUBRIQUE)->pluck('valeur', 'cle');

        $reglages = [];
        foreach (self::PAR_DEFAUT as $nom => [$defaut]) {
            $reglages[$nom] = $enBase[self::cle($nom)] ?? $defaut;
        }

        return $reglages;
    }

    /**
     * Total payé en une fois, en FCFA, arrondi au franc.
     *
     * @param  array<string, mixed>  $reglages
     */
    public static function prix(int $mensuel, int $mois, array $reglages): int
    {
        if (! in_array($mois, self::DUREES, true)) {
            throw new InvalidArgumentException("Durée impossible : {$mois} mois.");
        }

        $taux = match ($mois) {
            3 => (int) $reglages['reduction_3_mois'],
            6 => (int) $reglages['reduction_6_mois'],
            12 => (int) $reglages['reduction_12_mois'],
            default => 0,
        };
        $moisPayes = $mois === 12 ? $mois - (int) $reglages['mois_offerts_12_mois'] : $mois;

        // Calcul en entiers (pas de virgule) : arrondi au franc le plus proche.
        return intdiv($mensuel * $moisPayes * (100 - $taux) + 50, 100);
    }
}
