<?php

namespace App\Socle\BaseDeDonnees;

use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;

/**
 * Insère une ligne seulement si elle n'existe pas déjà, sans jamais cacher une erreur.
 *
 * Remplace insertOrIgnore (« INSERT IGNORE »), qui transforme en simples avertissements
 * non seulement les doublons, mais aussi les clés étrangères et contraintes CHECK
 * violées : la ligne disparaissait alors sans erreur (audit technique, constat R3).
 *
 * Ici, seul le doublon attendu est toléré : la ligne identifiée par $cle existe déjà.
 * Toute autre erreur (clé étrangère, CHECK, autre index unique) remonte telle quelle.
 */
class InsertionIdempotente
{
    /**
     * @param  array<string, mixed>  $cle  Colonnes de l'index unique qui identifie la ligne.
     * @param  array<string, mixed>  $valeurs  Autres colonnes, utilisées seulement à la création.
     * @return bool true si la ligne a été créée, false si elle existait déjà (inchangée).
     */
    public static function inserer(string $table, array $cle, array $valeurs = []): bool
    {
        if (DB::table($table)->where($cle)->exists()) {
            return false;
        }

        try {
            DB::table($table)->insert($cle + $valeurs);

            return true;
        } catch (UniqueConstraintViolationException $erreur) {
            // Une autre demande a pu créer la même ligne entre la vérification et
            // l'insertion. La lecture verrouillante voit la ligne déjà enregistrée par
            // l'autre transaction, ce que ne garantit pas une lecture simple en MySQL.
            if (DB::table($table)->where($cle)->sharedLock()->exists()) {
                return false;
            }

            // Doublon sur un autre index unique que celui attendu : c'est une vraie erreur.
            throw $erreur;
        }
    }
}
