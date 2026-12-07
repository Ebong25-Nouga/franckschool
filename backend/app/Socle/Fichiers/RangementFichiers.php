<?php

namespace App\Socle\Fichiers;

use Illuminate\Support\Str;
use InvalidArgumentException;

/**
 * Rangement des fichiers privés : etablissements/{id}/{categorie}/{nom au hasard}.{ext}
 *
 * Chaque école a son dossier ; le nom est imprévisible ; le vrai nom du
 * fichier est gardé en base (colonne nom_original), jamais dans le chemin.
 */
final class RangementFichiers
{
    /** Disque privé : storage/app/private, hors du dossier public, sans adresse directe. */
    public const DISQUE_PRIVE = 'local';

    /** Dossier d'une école sur le disque privé. */
    public static function dossierEcole(int $etablissementId): string
    {
        return "etablissements/{$etablissementId}/";
    }

    /** Chemin neuf pour un fichier d'une école, par exemple etablissements/3/bulletins/9b1d….pdf */
    public static function nouveauChemin(int $etablissementId, string $categorie, string $extension): string
    {
        if (preg_match('/^[a-z][a-z_]{1,39}$/', $categorie) !== 1) {
            throw new InvalidArgumentException("Catégorie de fichier invalide : « {$categorie} ».");
        }

        if (preg_match('/^[a-z0-9]{1,5}$/', $extension) !== 1) {
            throw new InvalidArgumentException("Extension de fichier invalide : « {$extension} ».");
        }

        return self::dossierEcole($etablissementId)."{$categorie}/".Str::uuid().".{$extension}";
    }

    /**
     * Le chemin est-il bien rangé dans le dossier de cette école, sans détour
     * possible (../, chemin absolu, antislash, caractère nul) ?
     */
    public static function estDansLeDossierDe(string $chemin, int $etablissementId): bool
    {
        if ($chemin === '' || str_contains($chemin, "\0") || str_contains($chemin, '\\') || str_starts_with($chemin, '/')) {
            return false;
        }

        foreach (explode('/', $chemin) as $morceau) {
            if ($morceau === '' || $morceau === '.' || $morceau === '..') {
                return false;
            }
        }

        return str_starts_with($chemin, self::dossierEcole($etablissementId));
    }
}
