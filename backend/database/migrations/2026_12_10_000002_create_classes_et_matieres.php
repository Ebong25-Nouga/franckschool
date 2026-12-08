<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/*
 * Lot 1b — classes d'une année et matières de chaque classe (audit § 4.2,
 * décisions 006, 066 et 067). Le professeur principal arrive avec les
 * enseignants (étape 1c), les élèves et l'effectif au lot 2.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('classes', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->unsignedBigInteger('annee_scolaire_id');
            $table->foreignId('niveau_id')->constrained('niveaux')->restrictOnDelete();
            $table->foreignId('serie_id')->nullable()->constrained('series')->restrictOnDelete();
            $table->string('nom', 50);
            $table->string('salle', 50)->nullable();
            $table->unsignedSmallInteger('capacite');
            $table->timestamps();
            $table->softDeletes();

            $table->foreign(['etablissement_id', 'annee_scolaire_id'], 'fk_classes_annee_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('annees_scolaires')->restrictOnDelete();
            $table->unique(['etablissement_id', 'id'], 'uq_classes_etab_id');
        });

        // Une classe mise à la corbeille libère son nom (comme les comptes, v1.12).
        DB::statement("ALTER TABLE classes
            ADD COLUMN nom_actif VARCHAR(50) GENERATED ALWAYS AS (IF(deleted_at IS NULL, nom, NULL)) STORED AFTER nom,
            ADD UNIQUE KEY uq_classes_annee_nom_actif (etablissement_id, annee_scolaire_id, nom_actif),
            ADD CONSTRAINT chk_classes_capacite CHECK (capacite BETWEEN 1 AND 120),
            ADD CONSTRAINT chk_classes_nom CHECK (TRIM(nom) <> '')");

        Schema::create('matieres', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->unsignedBigInteger('classe_id');
            $table->string('code', 20);
            $table->string('nom', 100);
            $table->decimal('coefficient', 4, 2);
            $table->unsignedTinyInteger('groupe')->nullable();
            $table->unsignedSmallInteger('ordre_affichage')->default(0);
            $table->timestamps();
            $table->softDeletes();

            $table->foreign(['etablissement_id', 'classe_id'], 'fk_matieres_classe_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('classes')->restrictOnDelete();
            $table->unique(['etablissement_id', 'id'], 'uq_matieres_etab_id');
        });

        DB::statement("ALTER TABLE matieres
            ADD COLUMN code_actif VARCHAR(20) GENERATED ALWAYS AS (IF(deleted_at IS NULL, code, NULL)) STORED AFTER code,
            ADD UNIQUE KEY uq_matieres_classe_code_actif (classe_id, code_actif),
            ADD CONSTRAINT chk_matieres_coefficient CHECK (coefficient > 0 AND coefficient <= 10),
            ADD CONSTRAINT chk_matieres_groupe CHECK (groupe IS NULL OR groupe BETWEEN 1 AND 3),
            ADD CONSTRAINT chk_matieres_code CHECK (code REGEXP '^[A-Z]{2,6}$')");
    }

    public function down(): void
    {
        Schema::dropIfExists('matieres');
        Schema::dropIfExists('classes');
    }
};
