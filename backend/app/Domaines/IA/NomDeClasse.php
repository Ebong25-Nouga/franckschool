<?php

namespace App\Domaines\IA;

use App\Domaines\Structure\Modeles\Classe;
use Illuminate\Support\Collection;
use Illuminate\Support\Str;

/** Retrouve une classe écrite à la main : « 4ème A », « 4e A » et « 4 e a » sont la même. */
final class NomDeClasse
{
    /** @param  Collection<int, Classe>  $classes */
    public static function trouver(Collection $classes, string $ecrit): ?Classe
    {
        $trouvees = $classes->filter(fn (Classe $c) => self::cle($c->nom) === self::cle($ecrit));

        // Deux classes possibles ou aucune : on ne choisit pas à la place de la secrétaire.
        return $trouvees->count() === 1 ? $trouvees->first() : null;
    }

    private static function cle(string $nom): string
    {
        $cle = preg_replace('/[^a-z0-9]/', '', Str::lower(Str::ascii($nom))) ?? '';

        return preg_replace('/^(\d)(?:ieme|eme|ere|er|e)/', '$1', $cle) ?? $cle;
    }
}
