<?php

namespace App\Socle\Contacts;

use Closure;
use Illuminate\Contracts\Validation\ValidationRule;

/** Règle de formulaire : numéro camerounais valide (voir Telephone). */
final class RegleTelephone implements ValidationRule
{
    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        if ($value !== null && ! Telephone::estValide((string) $value)) {
            $fail('Numéro invalide : 9 chiffres commençant par 6 ou 2 (ex. 6 77 12 34 56).');
        }
    }
}
