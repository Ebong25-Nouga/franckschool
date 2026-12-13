<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Point N6 (décision 083) : une note est toujours un nombre, 0 compris.
 * « absent » et « dispense » disparaissent ; un élève absent compose plus tard.
 *
 * Rien n'est effacé : s'il reste d'anciennes notes « absent » ou « dispense »,
 * la migration s'arrête et demande de les corriger d'abord.
 * L'historique (historique_notes) garde ses anciennes lignes telles quelles.
 */
return new class extends Migration
{
    public function up(): void
    {
        $restantes = DB::table('notes')->where('statut', '<>', 'saisie')->count();

        if ($restantes > 0) {
            throw new RuntimeException("{$restantes} note(s) sont encore en « absent » ou « dispense » : remplacez-les par un nombre (0 compris) avant cette mise à jour. Rien n'a été effacé.");
        }

        DB::statement('ALTER TABLE notes DROP CHECK chk_notes_statut');
        DB::statement("ALTER TABLE notes
            ADD CONSTRAINT chk_notes_statut CHECK (statut = 'saisie' AND valeur IS NOT NULL AND valeur >= 0)");
    }

    public function down(): void
    {
        DB::statement('ALTER TABLE notes DROP CHECK chk_notes_statut');
        DB::statement("ALTER TABLE notes
            ADD CONSTRAINT chk_notes_statut CHECK (
                (statut = 'saisie' AND valeur IS NOT NULL AND valeur >= 0)
                OR (statut IN ('absent', 'dispense') AND valeur IS NULL))");
    }
};
