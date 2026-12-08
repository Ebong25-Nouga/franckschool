<?php

namespace App\Socle\Contacts;

use Illuminate\Contracts\Database\Eloquent\CastsAttributes;
use Illuminate\Database\Eloquent\Model;

/**
 * À mettre sur chaque colonne téléphone d'un modèle : le numéro saisi est
 * enregistré sous la forme +237XXXXXXXXX (voir Telephone). Un numéro invalide
 * provoque une erreur au lieu d'être enregistré tel quel.
 *
 * @implements CastsAttributes<string|null, string|null>
 */
final class CastTelephone implements CastsAttributes
{
    public function get(Model $model, string $key, mixed $value, array $attributes): ?string
    {
        return $value;
    }

    public function set(Model $model, string $key, mixed $value, array $attributes): ?string
    {
        return Telephone::normaliser($value === null ? null : (string) $value);
    }
}
