<?php

namespace App\Domaines\Acces;

use Closure;
use Illuminate\Validation\Rules\Password;

/**
 * Règles des mots de passe (décision 101, lots 9b à 9d) :
 *  - personnel d'une école : 8 caractères au moins, avec lettres, chiffres et un caractère spécial ;
 *  - Super Admin : 12 caractères au moins, mêmes exigences ;
 *  - parents : un code de 6 chiffres, les codes trop simples sont refusés (123456, 000000…).
 */
final class ReglesMotDePasse
{
    public const MESSAGES = [
        'mot_de_passe.confirmed' => 'Les deux mots de passe ne sont pas identiques.',
        'mot_de_passe.min' => 'Le mot de passe doit avoir au moins :min caractères.',
        'mot_de_passe.letters' => 'Le mot de passe doit contenir au moins une lettre.',
        'mot_de_passe.numbers' => 'Le mot de passe doit contenir au moins un chiffre.',
        'mot_de_passe.symbols' => 'Le mot de passe doit contenir au moins un caractère spécial (ex. ! ? @ #).',
    ];

    /** Codes trop connus, en plus des chiffres tous pareils et des suites. */
    private const CODES_INTERDITS = ['121212', '112233', '123123', '696969', '101010', '111222', '159753', '147258', '258369'];

    /** @return list<mixed> */
    public static function personnel(): array
    {
        return [Password::min(8)->letters()->numbers()->symbols()];
    }

    /** @return list<mixed> */
    public static function superAdmin(): array
    {
        return [Password::min(12)->letters()->numbers()->symbols()];
    }

    /** @return list<mixed> */
    public static function parent(): array
    {
        return ['regex:/^\d{6}$/', function (string $attribut, mixed $valeur, Closure $refuser) {
            if (is_string($valeur) && self::codeTropSimple($valeur)) {
                $refuser('Ce code est trop facile à deviner. Évitez 123456, 000000 et les codes de ce genre.');
            }
        }];
    }

    /**
     * Règles selon l'espace ouvert à la connexion (super, admin, secretaire, prof, parent).
     *
     * @return list<mixed>
     */
    public static function pourEspace(?string $espace): array
    {
        return match ($espace) {
            'super' => self::superAdmin(),
            'parent' => self::parent(),
            default => self::personnel(),
        };
    }

    public static function codeTropSimple(string $code): bool
    {
        if (preg_match('/^\d{6}$/', $code) !== 1 || in_array($code, self::CODES_INTERDITS, true)) {
            return true;
        }

        $ecarts = [];
        for ($i = 1; $i < 6; $i++) {
            $ecarts[] = (int) $code[$i] - (int) $code[$i - 1];
        }

        // Tous pareils (000000), suite qui monte (123456) ou qui descend (654321).
        return count(array_unique($ecarts)) === 1 && in_array($ecarts[0], [-1, 0, 1], true);
    }

    /** Code provisoire tiré au hasard (générateur sûr), jamais trop simple. */
    public static function codeAuHasard(): string
    {
        do {
            $code = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);
        } while (self::codeTropSimple($code));

        return $code;
    }
}
