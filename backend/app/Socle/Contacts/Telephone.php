<?php

namespace App\Socle\Contacts;

use InvalidArgumentException;

/**
 * Numéros de téléphone camerounais, toujours enregistrés sous la même forme :
 * « +237 » suivi des 9 chiffres (ex. +237673824683).
 *
 * Ainsi « 673824683 », « 6 73 82 46 83 », « 673-82-46-83 », « +237 673824683 »
 * et « 00237673824683 » sont reconnus comme le même numéro (et l'index unique
 * de la base refuse le doublon).
 *
 * Numéro accepté : 9 chiffres commençant par 6 (portable) ou 2 (fixe).
 */
final class Telephone
{
    public const INDICATIF = '+237';

    private const NUMERO_NATIONAL = '/^[26]\d{8}$/';

    /** Forme enregistrée, ou null si rien n'a été saisi. */
    public static function normaliser(?string $saisie): ?string
    {
        if ($saisie === null || trim($saisie) === '') {
            return null;
        }

        // Séparateurs courants : espaces (y compris insécables), points, tirets, parenthèses.
        $chiffres = preg_replace('/[\s.\-()\x{00A0}\x{202F}]+/u', '', $saisie) ?? '';

        $national = match (true) {
            str_starts_with($chiffres, '+237') => substr($chiffres, 4),
            str_starts_with($chiffres, '00237') => substr($chiffres, 5),
            strlen($chiffres) === 12 && str_starts_with($chiffres, '237') => substr($chiffres, 3),
            default => $chiffres,
        };

        if (preg_match(self::NUMERO_NATIONAL, $national) !== 1) {
            throw new InvalidArgumentException(
                "Numéro de téléphone invalide : « {$saisie} ». Attendu : 9 chiffres commençant par 6 ou 2 (ex. 6 73 82 46 83)."
            );
        }

        return self::INDICATIF.$national;
    }

    public static function estValide(?string $saisie): bool
    {
        try {
            return self::normaliser($saisie) !== null;
        } catch (InvalidArgumentException) {
            return false;
        }
    }
}
