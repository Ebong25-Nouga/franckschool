<?php

namespace App\Domaines\Structure;

use App\Domaines\Structure\Modeles\PeriodeScolaire;
use Illuminate\Validation\ValidationException;

/**
 * Règles des dates d'une année (décisions 003 et 033) : 6 séquences, dans
 * l'ordre, sans chevauchement ; chaque séquence commence avant de finir ;
 * l'année « 2026-2027 » commence en 2026 et finit en 2027.
 * Une erreur est renvoyée champ par champ, en français.
 */
final class CalendrierDesSequences
{
    /**
     * @param  list<array{debut: string, fin: string}>  $sequences  dates « AAAA-MM-JJ », séquence 1 à 6
     *
     * @throws ValidationException
     */
    public static function verifier(string $libelle, array $sequences): void
    {
        self::verifierLibelle($libelle);

        if (count($sequences) !== PeriodeScolaire::NOMBRE_DE_SEQUENCES) {
            throw ValidationException::withMessages(['sequences' => __('Il faut les dates des 6 séquences.')]);
        }

        $erreurs = [];
        $finPrecedente = null;

        foreach (array_values($sequences) as $i => $sequence) {
            $numero = $i + 1;

            if ($sequence['fin'] < $sequence['debut']) {
                $erreurs["sequences.{$i}.fin"] = "La séquence {$numero} finit avant de commencer.";
            } elseif ($finPrecedente !== null && $sequence['debut'] <= $finPrecedente) {
                $erreurs["sequences.{$i}.debut"] = "La séquence {$numero} commence avant la fin de la séquence ".($numero - 1).'.';
            }

            $finPrecedente = $sequence['fin'];
        }

        [$anneeDebut, $anneeFin] = explode('-', $libelle);

        if (substr($sequences[0]['debut'], 0, 4) !== $anneeDebut) {
            $erreurs['sequences.0.debut'] ??= "L'année {$libelle} doit commencer en {$anneeDebut}.";
        }

        if (substr($sequences[5]['fin'], 0, 4) !== $anneeFin) {
            $erreurs['sequences.5.fin'] ??= "L'année {$libelle} doit finir en {$anneeFin}.";
        }

        if ($erreurs !== []) {
            throw ValidationException::withMessages($erreurs);
        }
    }

    private static function verifierLibelle(string $libelle): void
    {
        $valide = preg_match('/^(\d{4})-(\d{4})$/', $libelle, $morceaux) === 1
            && (int) $morceaux[2] === (int) $morceaux[1] + 1;

        if (! $valide) {
            throw ValidationException::withMessages(['libelle' => __('L\'année s\'écrit ainsi : 2026-2027 (deux années qui se suivent).')]);
        }
    }
}
