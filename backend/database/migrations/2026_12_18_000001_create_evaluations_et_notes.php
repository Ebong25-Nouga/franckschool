<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/*
 * Lot 4a — évaluations et notes (audit § 3.5 et § 4.4, décision 061).
 *
 *  - evaluations : « Devoir 1 · Mathématiques 4e A · séquence 1 · sur 20 ».
 *    Le statut (brouillon, soumise, validee, rejetee, verrouillee) porte le
 *    circuit du relevé ; au lot 4a, l'enseignant ne travaille qu'en brouillon.
 *  - notes : une par élève et par évaluation ; « absent » ou « dispense »
 *    n'ont pas de valeur. La limite « valeur ≤ note_sur » est vérifiée par
 *    Laravel (deux tables) ; la base garantit le reste.
 *
 * Liaisons par clés composites (etablissement_id, id) : jamais d'une école à l'autre.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('evaluations', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->unsignedBigInteger('matiere_id');
            $table->unsignedBigInteger('periode_id');
            $table->string('type', 20);
            $table->string('libelle', 100);
            $table->date('date_evaluation');
            $table->decimal('note_sur', 5, 2)->default(20);
            $table->decimal('poids', 4, 2)->default(1);
            $table->string('statut', 20)->default('brouillon');
            $table->foreignId('cree_par')->nullable()->constrained('utilisateurs')->nullOnDelete();
            $table->foreignId('soumise_par')->nullable()->constrained('utilisateurs')->nullOnDelete();
            $table->foreignId('validee_par')->nullable()->constrained('utilisateurs')->nullOnDelete();
            $table->dateTime('soumise_at')->nullable();
            $table->dateTime('validee_at')->nullable();
            $table->text('motif_rejet')->nullable();
            $table->timestamps();

            $table->foreign(['etablissement_id', 'matiere_id'], 'fk_evaluations_matiere_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('matieres')->restrictOnDelete();
            $table->foreign(['etablissement_id', 'periode_id'], 'fk_evaluations_periode_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('periodes_scolaires')->restrictOnDelete();
            $table->unique(['matiere_id', 'periode_id', 'libelle'], 'uq_evaluations_libelle');
            $table->unique(['etablissement_id', 'id'], 'uq_evaluations_etab_id');
            $table->index(['etablissement_id', 'periode_id', 'statut'], 'idx_evaluations_periode_statut');
        });

        DB::statement("ALTER TABLE evaluations
            ADD CONSTRAINT chk_evaluations_type CHECK (type IN ('interrogation', 'devoir', 'composition', 'examen', 'autre')),
            ADD CONSTRAINT chk_evaluations_statut CHECK (statut IN ('brouillon', 'soumise', 'validee', 'rejetee', 'verrouillee')),
            ADD CONSTRAINT chk_evaluations_note_sur CHECK (note_sur > 0 AND note_sur <= 100),
            ADD CONSTRAINT chk_evaluations_poids CHECK (poids > 0 AND poids <= 10)");

        Schema::create('notes', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->unsignedBigInteger('evaluation_id');
            $table->unsignedBigInteger('inscription_id');
            $table->decimal('valeur', 5, 2)->nullable();
            $table->string('statut', 10)->default('saisie');
            $table->string('appreciation', 255)->nullable();
            $table->foreignId('saisie_par')->nullable()->constrained('utilisateurs')->nullOnDelete();
            $table->foreignId('modifie_par')->nullable()->constrained('utilisateurs')->nullOnDelete();
            $table->timestamps();

            // Une évaluation en brouillon supprimée emporte ses notes (brouillon).
            $table->foreign(['etablissement_id', 'evaluation_id'], 'fk_notes_evaluation_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('evaluations')->cascadeOnDelete();
            $table->foreign(['etablissement_id', 'inscription_id'], 'fk_notes_inscription_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('inscriptions')->restrictOnDelete();
            $table->unique(['evaluation_id', 'inscription_id'], 'uq_notes_evaluation_eleve');
            $table->unique(['etablissement_id', 'id'], 'uq_notes_etab_id');
            $table->index('inscription_id', 'idx_notes_inscription');
        });

        DB::statement("ALTER TABLE notes
            ADD CONSTRAINT chk_notes_statut CHECK (
                (statut = 'saisie' AND valeur IS NOT NULL AND valeur >= 0)
                OR (statut IN ('absent', 'dispense') AND valeur IS NULL))");
    }

    public function down(): void
    {
        Schema::dropIfExists('notes');
        Schema::dropIfExists('evaluations');
    }
};
