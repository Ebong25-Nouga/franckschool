<?php

namespace App\Domaines\Etablissement;

use App\Domaines\Etablissement\Modeles\Etablissement;
use Illuminate\Support\Str;
use InvalidArgumentException;

/**
 * Le mot du lien de chaque école : « etoiles » dans franckschool.cm/etoiles
 * (décision 022, B23, décision 065).
 *
 * - Proposé automatiquement à partir du sigle (ou du nom) : « Les Étoiles » → etoiles.
 * - Modifiable par le Super Admin avant la création de l'école.
 * - Unique, même parmi les écoles supprimées, et fixe après la création :
 *   les liens déjà partagés dans WhatsApp doivent continuer de marcher.
 */
final class NomCourt
{
    public const LONGUEUR_MIN = 2;

    public const LONGUEUR_MAX = 40;

    /** Minuscules, chiffres et tirets simples entre des mots (ex. etoiles-yaounde). */
    public const MOTIF = '/^[a-z0-9]+(?:-[a-z0-9]+)*$/';

    /** Même règle, pour le paramètre {ecole} des routes. */
    public const MOTIF_ROUTE = '[a-z0-9]+(?:-[a-z0-9]+)*';

    /**
     * Mots déjà utilisés par des pages du site ou du serveur
     * (franckschool.cm/connexion, /plateforme…) : jamais attribués à une école.
     */
    public const RESERVES = [
        'activer', 'admin', 'administration', 'adresse', 'aide', 'api', 'compte', 'connexion', 'connexion-centrale', 'contact',
        'demo', 'direction', 'enseignant', 'etablissement', 'franckschool', 'inscription', 'inscription-en-ligne', 'mot-de-passe-oublie',
        'parent', 'plateforme', 'public', 'reinitialiser', 'sanctum', 'secretariat', 'storage',
        'super-admin', 'tarifs', 'up', 'verification-connexion', 'webhooks', 'www',
    ];

    /** Petits mots retirés : « Les Étoiles » → etoiles. */
    private const MOTS_VIDES = ['l', 'le', 'la', 'les', 'd', 'de', 'des', 'du', 'et', 'the', 'of', 'and'];

    private const ESSAIS_MAX = 99;

    /** Propose un nom court libre pour une nouvelle école. */
    public static function proposer(string $nom, ?string $sigle = null, ?string $ville = null): string
    {
        $base = self::nettoyer($sigle ?: $nom) ?: self::nettoyer($nom) ?: 'ecole';
        $avecVille = $ville ? self::couper($base.'-'.self::nettoyer($ville)) : null;

        $candidats = array_filter([$base, $avecVille]);
        for ($n = 2; $n <= self::ESSAIS_MAX; $n++) {
            $candidats[] = self::couper($base, strlen("-{$n}")).'-'.$n;
        }

        foreach ($candidats as $candidat) {
            if (self::estValide($candidat) && ! self::estPris($candidat)) {
                return $candidat;
            }
        }

        throw new InvalidArgumentException("Impossible de proposer un lien libre pour « {$nom} ». Saisissez-le à la main.");
    }

    /** Refuse un nom court saisi à la main s'il est mal formé ou réservé. */
    public static function verifier(string $nomCourt): void
    {
        if (! self::estValide($nomCourt)) {
            throw new InvalidArgumentException(sprintf(
                'Lien d\'école invalide : « %s ». Utilisez de %d à %d lettres minuscules sans accent, chiffres ou tirets (ex. etoiles), et pas un mot réservé.',
                $nomCourt, self::LONGUEUR_MIN, self::LONGUEUR_MAX,
            ));
        }
    }

    public static function estValide(string $nomCourt): bool
    {
        $longueur = strlen($nomCourt);

        return $longueur >= self::LONGUEUR_MIN
            && $longueur <= self::LONGUEUR_MAX
            && preg_match(self::MOTIF, $nomCourt) === 1
            && ! in_array($nomCourt, self::RESERVES, true)
            // L'adresse secrète de l'administration centrale n'est jamais donnée à une école (lot 9a).
            && $nomCourt !== config('connexion.adresse_admin');
    }

    /** « Collège Bilingue Les Étoiles » → college-bilingue-etoiles. */
    public static function nettoyer(string $texte): string
    {
        $mots = preg_split('/[^a-z0-9]+/', strtolower(Str::ascii($texte)), -1, PREG_SPLIT_NO_EMPTY) ?: [];
        $mots = array_values(array_diff($mots, self::MOTS_VIDES));

        return self::couper(implode('-', $mots));
    }

    /** Pris par une école existante, même supprimée (son lien a pu être partagé). */
    private static function estPris(string $nomCourt): bool
    {
        return Etablissement::withTrashed()->where('slug', $nomCourt)->exists();
    }

    /** Coupe à la longueur maximale (moins $place), sans laisser de tiret au bout. */
    private static function couper(string $nomCourt, int $place = 0): string
    {
        return rtrim(substr($nomCourt, 0, self::LONGUEUR_MAX - $place), '-');
    }
}
