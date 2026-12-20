<?php

namespace App\Domaines\Etablissement;

use App\Domaines\Etablissement\Modeles\Etablissement;
use Illuminate\Support\Str;
use InvalidArgumentException;

/**
 * Le mot du lien de chaque école : « etoiles-k7m » dans franckschool.cm/etoiles-k7m
 * (décision 022, B23, décision 065, lot 9b décision 102).
 *
 * - Proposé automatiquement : sigle (ou nom) + un petit code au hasard
 *   (« Les Étoiles » → etoiles-k7m), pour qu'on ne devine pas le lien d'une école.
 * - Modifiable par le Super Admin (à la création, puis plus tard : l'ancien lien
 *   ne marche plus, il faut donner le nouveau aux familles).
 * - Unique, même parmi les écoles supprimées.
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
        'activer', 'admin', 'administration', 'adresse', 'aide', 'api', 'compte', 'connexion', 'connexion-centrale', 'connexion-parent', 'contact',
        'demo', 'direction', 'enseignant', 'etablissement', 'franckschool', 'inscription', 'inscription-en-ligne', 'mot-de-passe-oublie',
        'parent', 'plateforme', 'public', 'reinitialiser', 'sanctum', 'secretariat', 'storage',
        'super-admin', 'tarifs', 'up', 'verification-connexion', 'webhooks', 'www',
    ];

    /** Petits mots retirés : « Les Étoiles » → etoiles. */
    private const MOTS_VIDES = ['l', 'le', 'la', 'les', 'd', 'de', 'des', 'du', 'et', 'the', 'of', 'and'];

    private const ESSAIS_MAX = 50;

    /** Lettres et chiffres du petit code, sans ceux qu'on confond (l, 1, o, 0, i). */
    private const ALPHABET_CODE = 'abcdefghjkmnpqrstuvwxyz23456789';

    public const LONGUEUR_CODE = 3;

    /** Propose un nom court libre pour une nouvelle école : « etoiles-k7m ». */
    public static function proposer(string $nom, ?string $sigle = null, ?string $ville = null): string
    {
        $base = self::nettoyer($sigle ?: $nom) ?: self::nettoyer($nom) ?: 'ecole';

        return self::avecCodeLibre($base);
    }

    /** « etoiles » → « etoiles-k7m », un code tiré au hasard jusqu'à trouver un lien libre. */
    public static function avecCodeLibre(string $base): string
    {
        $base = self::couper($base, self::LONGUEUR_CODE + 1) ?: 'ecole';

        for ($n = 0; $n < self::ESSAIS_MAX; $n++) {
            $candidat = $base.'-'.self::code();
            if (self::estValide($candidat) && ! self::estPris($candidat)) {
                return $candidat;
            }
        }

        throw new InvalidArgumentException("Impossible de proposer un lien libre pour « {$base} ». Saisissez-le à la main.");
    }

    /** Trois signes au hasard (générateur sûr) : « k7m ». */
    public static function code(): string
    {
        $code = '';
        for ($i = 0; $i < self::LONGUEUR_CODE; $i++) {
            $code .= self::ALPHABET_CODE[random_int(0, strlen(self::ALPHABET_CODE) - 1)];
        }

        return $code;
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
    public static function estPris(string $nomCourt): bool
    {
        return Etablissement::withTrashed()->where('slug', $nomCourt)->exists();
    }

    /** Coupe à la longueur maximale (moins $place), sans laisser de tiret au bout. */
    private static function couper(string $nomCourt, int $place = 0): string
    {
        return rtrim(substr($nomCourt, 0, self::LONGUEUR_MAX - $place), '-');
    }
}
