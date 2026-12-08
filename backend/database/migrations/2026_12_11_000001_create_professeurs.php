<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/*
 * Étape 1c — enseignants (audit § 4.2, décisions 016 et 066).
 *
 *  - professeurs : la fiche d'enseignant d'un compte de l'école (civilité,
 *    contrat, heures par semaine) ; un compte = une fiche au plus.
 *  - professeur_matieres : qui assure quelle matière d'une classe, avec des
 *    dates ; une matière a au plus UN enseignant en cours (date_fin vide),
 *    l'historique des remplacements est gardé.
 *  - classes.professeur_principal_id : un professeur principal par classe,
 *    et une seule classe principale par enseignant et par année.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('professeurs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->unsignedBigInteger('utilisateur_id');
            $table->string('civilite', 5);
            $table->string('matricule', 30)->nullable();
            $table->string('specialite', 100)->nullable();
            $table->string('type_contrat', 20);
            $table->unsignedTinyInteger('heures_par_semaine');
            $table->date('date_embauche')->nullable();
            $table->string('statut', 20)->default('actif');
            $table->timestamps();

            // Le compte doit être de la même école (clé composite, décision 066).
            $table->foreign(['etablissement_id', 'utilisateur_id'], 'fk_professeurs_compte_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('utilisateurs')->restrictOnDelete();
            $table->unique(['etablissement_id', 'utilisateur_id'], 'uq_professeurs_compte');
            $table->unique(['etablissement_id', 'matricule'], 'uq_professeurs_matricule');
            $table->unique(['etablissement_id', 'id'], 'uq_professeurs_etab_id');
        });

        DB::statement("ALTER TABLE professeurs
            ADD CONSTRAINT chk_professeurs_civilite CHECK (civilite IN ('M.', 'Mme', 'Mlle')),
            ADD CONSTRAINT chk_professeurs_contrat CHECK (type_contrat IN ('permanent', 'vacataire')),
            ADD CONSTRAINT chk_professeurs_heures CHECK (heures_par_semaine BETWEEN 1 AND 40),
            ADD CONSTRAINT chk_professeurs_statut CHECK (statut IN ('actif', 'inactif'))");

        Schema::create('professeur_matieres', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->unsignedBigInteger('professeur_id');
            $table->unsignedBigInteger('matiere_id');
            $table->date('date_debut');
            $table->date('date_fin')->nullable();
            $table->foreignId('attribue_par')->nullable()->constrained('utilisateurs')->nullOnDelete();
            $table->timestamps();

            $table->foreign(['etablissement_id', 'professeur_id'], 'fk_prof_matieres_prof_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('professeurs')->restrictOnDelete();
            $table->foreign(['etablissement_id', 'matiere_id'], 'fk_prof_matieres_matiere_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('matieres')->restrictOnDelete();
            $table->index(['professeur_id', 'date_fin'], 'idx_prof_matieres_prof');
        });

        // Une matière n'a qu'un enseignant en cours : la colonne générée vaut
        // matiere_id tant que l'affectation n'est pas terminée, sinon NULL.
        DB::statement('ALTER TABLE professeur_matieres
            ADD COLUMN matiere_en_cours BIGINT UNSIGNED GENERATED ALWAYS AS (IF(date_fin IS NULL, matiere_id, NULL)) STORED AFTER matiere_id,
            ADD UNIQUE KEY uq_prof_matieres_une_en_cours (matiere_en_cours),
            ADD CONSTRAINT chk_prof_matieres_dates CHECK (date_fin IS NULL OR date_fin >= date_debut)');

        DB::statement('ALTER TABLE classes
            ADD COLUMN professeur_principal_id BIGINT UNSIGNED NULL AFTER capacite,
            ADD CONSTRAINT fk_classes_pp_meme_ecole FOREIGN KEY (etablissement_id, professeur_principal_id)
                REFERENCES professeurs (etablissement_id, id) ON DELETE RESTRICT');

        // Une seule classe principale par enseignant et par année (corbeille exclue).
        DB::statement('ALTER TABLE classes
            ADD COLUMN pp_actif BIGINT UNSIGNED GENERATED ALWAYS AS (IF(deleted_at IS NULL, professeur_principal_id, NULL)) STORED AFTER professeur_principal_id,
            ADD UNIQUE KEY uq_classes_annee_pp_actif (etablissement_id, annee_scolaire_id, pp_actif)');
    }

    public function down(): void
    {
        DB::statement('ALTER TABLE classes
            DROP INDEX uq_classes_annee_pp_actif,
            DROP COLUMN pp_actif,
            DROP FOREIGN KEY fk_classes_pp_meme_ecole');
        DB::statement('ALTER TABLE classes DROP INDEX fk_classes_pp_meme_ecole, DROP COLUMN professeur_principal_id');

        Schema::dropIfExists('professeur_matieres');
        Schema::dropIfExists('professeurs');
    }
};
