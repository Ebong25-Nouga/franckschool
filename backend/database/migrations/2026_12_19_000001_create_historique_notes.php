<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/*
 * Lot 4b — historique des notes (audit § 3.5, constat C5, décision 080).
 *
 * Toute note créée, changée ou effacée APRÈS la première soumission du relevé
 * laisse une ligne : « NGONO Marie · Devoir 1 · 8 → 12 · M. KAMGA · 02/10 ».
 * La ligne vise l'évaluation et l'élève (pas la note) : une note effacée
 * garde sa trace. Table en ajout seul : jamais modifiée ni supprimée (le
 * modèle HistoriqueNote le refuse ; une évaluation déjà soumise ne peut plus
 * être supprimée, et la clé restrictOnDelete le garantit aussi).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('historique_notes', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->unsignedBigInteger('evaluation_id');
            $table->unsignedBigInteger('inscription_id');
            $table->decimal('ancienne_valeur', 5, 2)->nullable();
            $table->decimal('nouvelle_valeur', 5, 2)->nullable();
            $table->string('ancien_statut', 10)->nullable();
            $table->string('nouveau_statut', 10)->nullable();
            $table->string('motif', 500)->nullable();
            $table->foreignId('modifie_par')->nullable()->constrained('utilisateurs')->nullOnDelete();
            $table->timestamp('created_at')->useCurrent();

            $table->foreign(['etablissement_id', 'evaluation_id'], 'fk_historique_evaluation_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('evaluations')->restrictOnDelete();
            $table->foreign(['etablissement_id', 'inscription_id'], 'fk_historique_inscription_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('inscriptions')->restrictOnDelete();
            $table->index(['evaluation_id', 'inscription_id'], 'idx_historique_evaluation_eleve');
        });

        // NULL = pas de note (avant la création, ou après l'effacement).
        DB::statement("ALTER TABLE historique_notes
            ADD CONSTRAINT chk_historique_statuts CHECK (
                (ancien_statut IS NULL OR ancien_statut IN ('saisie', 'absent', 'dispense'))
                AND (nouveau_statut IS NULL OR nouveau_statut IN ('saisie', 'absent', 'dispense'))
                AND NOT (ancien_statut IS NULL AND nouveau_statut IS NULL))");
    }

    public function down(): void
    {
        Schema::dropIfExists('historique_notes');
    }
};
