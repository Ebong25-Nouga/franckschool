<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Lot 1, étape 1a : paramètres de l'école, années scolaires, trimestres et
 * séquences (audit BD § 3.3, § 4.1 « parametres_etablissements », § 4.2).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('parametres_etablissements', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->unique()->constrained('etablissements')->restrictOnDelete();
            $table->decimal('note_maximale', 5, 2)->default(20);
            $table->decimal('seuil_reussite', 5, 2)->default(10);
            $table->string('prefixe_matricule', 10)->nullable();
            $table->string('prefixe_recu', 10)->nullable();
            $table->string('devise', 150)->nullable();
            $table->string('autorisation_ouverture', 150)->nullable();
            $table->string('signature_chemin')->nullable();
            $table->string('cachet_chemin')->nullable();
            $table->json('bareme_appreciations')->nullable();
            $table->json('options')->nullable();
            $table->timestamps();
        });

        DB::statement('ALTER TABLE parametres_etablissements
            ADD CONSTRAINT chk_parametres_notes CHECK (note_maximale > 0 AND seuil_reussite >= 0 AND seuil_reussite <= note_maximale)');

        Schema::create('annees_scolaires', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->string('libelle', 20);
            $table->date('date_debut');
            $table->date('date_fin');
            $table->string('statut', 20)->default('preparation');
            $table->timestamps();

            $table->unique(['etablissement_id', 'libelle'], 'uq_annees_etab_libelle');
            // Cible des clés composites : une période, une classe… reste dans l'année de son école.
            $table->unique(['etablissement_id', 'id'], 'uq_annees_etab_id');
        });

        // Au plus une année active et une année en préparation par école (audit § 3.3).
        DB::statement("ALTER TABLE annees_scolaires
            ADD COLUMN marqueur_active TINYINT GENERATED ALWAYS AS (IF(statut = 'active', 1, NULL)) STORED,
            ADD COLUMN marqueur_preparation TINYINT GENERATED ALWAYS AS (IF(statut = 'preparation', 1, NULL)) STORED,
            ADD UNIQUE KEY uq_annee_active (etablissement_id, marqueur_active),
            ADD UNIQUE KEY uq_annee_preparation (etablissement_id, marqueur_preparation),
            ADD CONSTRAINT chk_annees_statut CHECK (statut IN ('preparation', 'active', 'cloturee', 'archivee')),
            ADD CONSTRAINT chk_annees_dates CHECK (date_debut < date_fin),
            ADD CONSTRAINT chk_annees_libelle CHECK (libelle REGEXP '^[0-9]{4}-[0-9]{4}$')");

        Schema::create('periodes_scolaires', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('etablissement_id');
            $table->unsignedBigInteger('annee_scolaire_id');
            $table->unsignedBigInteger('parent_id')->nullable();
            $table->string('type', 20);
            $table->unsignedTinyInteger('numero');
            $table->string('libelle', 50);
            $table->date('date_debut');
            $table->date('date_fin');
            $table->string('statut', 20)->default('ouverte');
            $table->timestamps();

            $table->foreign('etablissement_id')->references('id')->on('etablissements')->restrictOnDelete();
            $table->foreign(['etablissement_id', 'annee_scolaire_id'], 'fk_periodes_annee_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('annees_scolaires')->cascadeOnDelete();
            $table->unique(['annee_scolaire_id', 'type', 'numero'], 'uq_periodes_annee_type_numero');
            $table->unique(['annee_scolaire_id', 'id'], 'uq_periodes_annee_id');
            $table->unique(['etablissement_id', 'id'], 'uq_periodes_etab_id');
        });

        // Une séquence est rattachée à un trimestre de la MÊME année.
        DB::statement("ALTER TABLE periodes_scolaires
            ADD CONSTRAINT fk_periodes_parent_meme_annee FOREIGN KEY (annee_scolaire_id, parent_id)
                REFERENCES periodes_scolaires (annee_scolaire_id, id),
            ADD CONSTRAINT chk_periodes_type CHECK (type IN ('trimestre', 'semestre', 'sequence')),
            ADD CONSTRAINT chk_periodes_numero CHECK (numero BETWEEN 1 AND 6),
            ADD CONSTRAINT chk_periodes_statut CHECK (statut IN ('ouverte', 'saisie_close', 'cloturee')),
            ADD CONSTRAINT chk_periodes_dates CHECK (date_debut <= date_fin)");

        // Les écoles déjà créées reçoivent leurs paramètres par défaut.
        DB::statement('INSERT INTO parametres_etablissements (etablissement_id, created_at, updated_at)
            SELECT id, NOW(), NOW() FROM etablissements');
    }

    public function down(): void
    {
        Schema::dropIfExists('periodes_scolaires');
        Schema::dropIfExists('annees_scolaires');
        Schema::dropIfExists('parametres_etablissements');
    }
};
