<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Un compte par école (décision 066, qui valide la décision 024).
 *
 * Avant : un compte pour toute la plateforme, un e-mail ou un téléphone ne
 * pouvait exister qu'une fois. L'école B recevait donc un refus qui révélait
 * que la personne était déjà inscrite dans l'école A.
 *
 * Maintenant :
 *  - chaque compte appartient à UNE école (utilisateurs.etablissement_id) ;
 *    seul le Super Admin n'appartient à aucune école ;
 *  - le même e-mail ou téléphone peut servir dans plusieurs écoles (comptes
 *    séparés, codes séparés) ; il est unique DANS une école ;
 *  - un compte ne peut recevoir un accès, un rôle ou un droit que dans sa
 *    propre école (clés étrangères composites, vérifiées par MySQL).
 */
return new class extends Migration
{
    private const TABLES_LIEES = ['etablissement_utilisateurs', 'utilisateur_roles', 'utilisateur_permissions'];

    public function up(): void
    {
        // Vérifié AVANT toute modification : MySQL ne peut pas annuler un
        // ALTER TABLE, la table ne doit jamais rester à moitié transformée.
        $this->verifierQueChaqueCompteAUneSeuleEcole();

        DB::statement('ALTER TABLE utilisateurs
            ADD COLUMN etablissement_id BIGINT UNSIGNED NULL AFTER id,
            ADD CONSTRAINT fk_utilisateurs_etablissement FOREIGN KEY (etablissement_id) REFERENCES etablissements (id) ON DELETE RESTRICT');

        $this->rattacherLesComptesExistants();

        // MySQL accepte plusieurs NULL dans un index unique : la colonne générée
        // remplace NULL (Super Admin) par 0, pour que deux Super Admin n'aient
        // pas non plus le même e-mail ou téléphone.
        DB::statement('ALTER TABLE utilisateurs
            ADD COLUMN etablissement_cle BIGINT UNSIGNED GENERATED ALWAYS AS (IFNULL(etablissement_id, 0)) STORED AFTER etablissement_id,
            DROP INDEX uq_utilisateurs_email_actif,
            DROP INDEX uq_utilisateurs_telephone_actif,
            ADD UNIQUE KEY uq_utilisateurs_ecole_email_actif (etablissement_cle, email_actif),
            ADD UNIQUE KEY uq_utilisateurs_ecole_telephone_actif (etablissement_cle, telephone_actif),
            ADD UNIQUE KEY uq_utilisateurs_etab_id (etablissement_id, id),
            ADD CONSTRAINT chk_utilisateurs_ecole CHECK (
                (est_super_admin = 1 AND etablissement_id IS NULL)
                OR (est_super_admin = 0 AND etablissement_id IS NOT NULL))');

        foreach (self::TABLES_LIEES as $table) {
            DB::statement("ALTER TABLE {$table}
                ADD CONSTRAINT fk_{$table}_compte_meme_ecole FOREIGN KEY (etablissement_id, utilisateur_id)
                REFERENCES utilisateurs (etablissement_id, id) ON DELETE CASCADE");
        }
    }

    public function down(): void
    {
        foreach (self::TABLES_LIEES as $table) {
            DB::statement("ALTER TABLE {$table} DROP FOREIGN KEY fk_{$table}_compte_meme_ecole");
        }

        // Échoue (sans rien perdre) si deux écoles ont déjà un compte avec le
        // même e-mail ou téléphone : le retour en arrière n'a plus de sens.
        DB::statement('ALTER TABLE utilisateurs
            DROP CHECK chk_utilisateurs_ecole,
            DROP INDEX uq_utilisateurs_ecole_email_actif,
            DROP INDEX uq_utilisateurs_ecole_telephone_actif,
            ADD UNIQUE KEY uq_utilisateurs_email_actif (email_actif),
            ADD UNIQUE KEY uq_utilisateurs_telephone_actif (telephone_actif),
            DROP COLUMN etablissement_cle');

        DB::statement('ALTER TABLE utilisateurs
            DROP FOREIGN KEY fk_utilisateurs_etablissement,
            DROP INDEX uq_utilisateurs_etab_id,
            DROP COLUMN etablissement_id');
    }

    /**
     * Un compte existant (hors Super Admin) sans école, ou dans plusieurs
     * écoles, arrête la migration avec un message clair : il faut décider à la
     * main, rien n'est deviné.
     */
    private function verifierQueChaqueCompteAUneSeuleEcole(): void
    {
        $aRegler = DB::table('utilisateurs as u')
            ->leftJoin('etablissement_utilisateurs as eu', 'eu.utilisateur_id', '=', 'u.id')
            ->where('u.est_super_admin', false)
            ->groupBy('u.id')
            ->havingRaw('COUNT(DISTINCT eu.etablissement_id) <> 1')
            ->orderBy('u.id')
            ->pluck('u.id');

        if ($aRegler->isNotEmpty()) {
            throw new RuntimeException(sprintf(
                'Comptes sans école unique (aucune école ou plusieurs) : n° %s. Séparez-les en un compte par école avant de relancer la migration.',
                $aRegler->implode(', '),
            ));
        }
    }

    /** Chaque compte existant (hors Super Admin) prend l'école où il a un accès. */
    private function rattacherLesComptesExistants(): void
    {
        DB::statement('UPDATE utilisateurs u
            JOIN (SELECT utilisateur_id, MIN(etablissement_id) AS ecole
                  FROM etablissement_utilisateurs GROUP BY utilisateur_id) eu ON eu.utilisateur_id = u.id
            SET u.etablissement_id = eu.ecole
            WHERE u.est_super_admin = 0');
    }
};
