<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/*
 * Lot 1b — liste des niveaux et des séries de la plateforme (décision 067).
 * Commune à toutes les écoles, modifiée seulement par le Super Admin.
 * Une école ne voit que les niveaux de sa section (francophone, anglophone,
 * les deux si bilingue) et de son enseignement (primaire, secondaire…).
 * Remplie par NiveauxEtSeriesSeeder (niveaux camerounais habituels).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('niveaux', function (Blueprint $table) {
            $table->id();
            $table->string('sous_systeme', 20);
            $table->string('enseignement', 30);
            $table->string('libelle', 30);
            $table->string('cycle', 10)->nullable();
            $table->unsignedSmallInteger('ordre');
            $table->boolean('actif')->default(true);
            $table->timestamps();

            $table->unique(['sous_systeme', 'enseignement', 'libelle'], 'uq_niveaux_libelle');
            $table->index(['sous_systeme', 'enseignement', 'ordre'], 'ix_niveaux_ordre');
        });

        Schema::create('series', function (Blueprint $table) {
            $table->id();
            $table->string('sous_systeme', 20);
            $table->string('enseignement', 30);
            $table->string('libelle', 30);
            $table->boolean('actif')->default(true);
            $table->timestamps();

            $table->unique(['sous_systeme', 'enseignement', 'libelle'], 'uq_series_libelle');
        });

        foreach (['niveaux', 'series'] as $table) {
            DB::statement("ALTER TABLE {$table}
                ADD CONSTRAINT chk_{$table}_sous_systeme CHECK (sous_systeme IN ('francophone', 'anglophone')),
                ADD CONSTRAINT chk_{$table}_enseignement CHECK (enseignement IN ('maternelle', 'primaire', 'secondaire_general', 'secondaire_technique'))");
        }

        DB::statement("ALTER TABLE niveaux ADD CONSTRAINT chk_niveaux_cycle CHECK (cycle IS NULL OR cycle IN ('premier', 'second'))");
    }

    public function down(): void
    {
        Schema::dropIfExists('series');
        Schema::dropIfExists('niveaux');
    }
};
