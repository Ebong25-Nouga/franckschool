<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/*
 * Étape 2a — élèves, parents et tuteurs (audit § 4.3, décisions 022 à 025,
 * 066 et 070).
 *
 *  - tuteurs : un parent ou tuteur de l'école, reconnu par son téléphone
 *    (un même numéro = une seule fiche dans l'école, corbeille exclue).
 *  - eleves : matricule unique dans l'école (jamais réutilisé, même après
 *    suppression), informations médicales chiffrées par l'application.
 *  - eleve_tuteurs : qui est le parent de qui ; un seul tuteur principal
 *    par élève.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('tuteurs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->unsignedBigInteger('utilisateur_id')->nullable();
            $table->string('nom', 100);
            $table->string('prenom', 100)->nullable();
            $table->string('telephone', 20);
            $table->string('telephone_secondaire', 20)->nullable();
            $table->string('email', 150)->nullable();
            $table->string('profession', 100)->nullable();
            $table->string('adresse', 255)->nullable();
            $table->timestamps();
            $table->softDeletes();

            // Le compte de l'espace parent doit être de la même école (décision 066).
            $table->foreign(['etablissement_id', 'utilisateur_id'], 'fk_tuteurs_compte_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('utilisateurs')->restrictOnDelete();
            $table->unique(['etablissement_id', 'utilisateur_id'], 'uq_tuteurs_compte');
            $table->unique(['etablissement_id', 'id'], 'uq_tuteurs_etab_id');
        });

        // Un numéro = un seul tuteur dans l'école (la corbeille ne bloque pas).
        DB::statement('ALTER TABLE tuteurs
            ADD COLUMN telephone_actif VARCHAR(20) GENERATED ALWAYS AS (IF(deleted_at IS NULL, telephone, NULL)) STORED AFTER telephone,
            ADD UNIQUE KEY uq_tuteurs_ecole_telephone_actif (etablissement_id, telephone_actif)');

        Schema::create('eleves', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->unsignedBigInteger('utilisateur_id')->nullable();
            $table->string('matricule', 30);
            $table->string('nom', 100);
            $table->string('prenom', 100);
            $table->char('sexe', 1);
            $table->date('date_naissance');
            $table->string('lieu_naissance', 100)->nullable();
            $table->string('nationalite', 60)->nullable();
            $table->string('photo_chemin', 255)->nullable();
            $table->string('adresse', 255)->nullable();
            $table->text('informations_medicales')->nullable();
            $table->string('statut', 20)->default('actif');
            $table->timestamps();
            $table->softDeletes();

            $table->foreign(['etablissement_id', 'utilisateur_id'], 'fk_eleves_compte_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('utilisateurs')->restrictOnDelete();
            $table->unique(['etablissement_id', 'matricule'], 'uq_eleves_matricule');
            $table->unique(['etablissement_id', 'utilisateur_id'], 'uq_eleves_compte');
            $table->unique(['etablissement_id', 'id'], 'uq_eleves_etab_id');
            $table->index(['etablissement_id', 'nom', 'prenom'], 'idx_eleves_nom');
        });

        DB::statement("ALTER TABLE eleves
            ADD CONSTRAINT chk_eleves_sexe CHECK (sexe IN ('M', 'F')),
            ADD CONSTRAINT chk_eleves_statut CHECK (statut IN ('actif', 'ancien', 'transfere', 'exclu'))");

        Schema::create('eleve_tuteurs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->unsignedBigInteger('eleve_id');
            $table->unsignedBigInteger('tuteur_id');
            $table->string('lien', 20);
            $table->boolean('est_principal')->default(false);
            $table->boolean('acces_espace_parent')->default(true);
            $table->timestamps();

            $table->foreign(['etablissement_id', 'eleve_id'], 'fk_eleve_tuteurs_eleve_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('eleves')->restrictOnDelete();
            $table->foreign(['etablissement_id', 'tuteur_id'], 'fk_eleve_tuteurs_tuteur_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('tuteurs')->restrictOnDelete();
            $table->unique(['eleve_id', 'tuteur_id'], 'uq_eleve_tuteurs_lien');
            $table->index(['tuteur_id'], 'idx_eleve_tuteurs_tuteur');
        });

        // Un seul tuteur principal par élève : la colonne vaut eleve_id pour le principal, sinon NULL.
        DB::statement("ALTER TABLE eleve_tuteurs
            ADD COLUMN principal_de BIGINT UNSIGNED GENERATED ALWAYS AS (IF(est_principal, eleve_id, NULL)) STORED AFTER est_principal,
            ADD UNIQUE KEY uq_eleve_tuteurs_un_principal (principal_de),
            ADD CONSTRAINT chk_eleve_tuteurs_lien CHECK (lien IN ('pere', 'mere', 'tuteur', 'tutrice', 'oncle', 'tante', 'grand_parent', 'frere_soeur', 'autre'))");
    }

    public function down(): void
    {
        Schema::dropIfExists('eleve_tuteurs');
        Schema::dropIfExists('eleves');
        Schema::dropIfExists('tuteurs');
    }
};
