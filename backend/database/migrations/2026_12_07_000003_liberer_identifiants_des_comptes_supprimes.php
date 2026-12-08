<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Un compte supprimé (corbeille, deleted_at rempli) libère son e-mail et son
 * téléphone : la même personne peut revenir plus tard avec un nouveau compte.
 * Le compte supprimé reste en base, intact, pour que ses notes et ses
 * opérations restent lisibles dans les bulletins et l'historique.
 *
 * Comment : l'unicité ne porte plus sur email / telephone, mais sur deux
 * colonnes calculées par MySQL, égales à l'e-mail / au téléphone tant que le
 * compte n'est pas supprimé, et NULL ensuite (MySQL accepte plusieurs NULL
 * dans un index unique). Aucune donnée n'est modifiée.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::statement('ALTER TABLE utilisateurs
            ADD COLUMN email_actif VARCHAR(150) GENERATED ALWAYS AS (IF(deleted_at IS NULL, email, NULL)) STORED AFTER email,
            ADD COLUMN telephone_actif VARCHAR(20) GENERATED ALWAYS AS (IF(deleted_at IS NULL, telephone, NULL)) STORED AFTER telephone,
            ADD UNIQUE KEY uq_utilisateurs_email_actif (email_actif),
            ADD UNIQUE KEY uq_utilisateurs_telephone_actif (telephone_actif)');

        DB::statement('ALTER TABLE utilisateurs
            DROP INDEX utilisateurs_email_unique,
            DROP INDEX utilisateurs_telephone_unique,
            ADD INDEX idx_utilisateurs_email (email),
            ADD INDEX idx_utilisateurs_telephone (telephone)');
    }

    /**
     * Retour en arrière : échoue (sans rien perdre) si deux comptes, dont un
     * supprimé, partagent déjà le même e-mail ou téléphone.
     */
    public function down(): void
    {
        DB::statement('ALTER TABLE utilisateurs
            DROP INDEX idx_utilisateurs_email,
            DROP INDEX idx_utilisateurs_telephone,
            ADD UNIQUE KEY utilisateurs_email_unique (email),
            ADD UNIQUE KEY utilisateurs_telephone_unique (telephone)');

        DB::statement('ALTER TABLE utilisateurs
            DROP INDEX uq_utilisateurs_email_actif,
            DROP INDEX uq_utilisateurs_telephone_actif,
            DROP COLUMN email_actif,
            DROP COLUMN telephone_actif');
    }
};
