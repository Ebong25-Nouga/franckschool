<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/*
 * Lot 3 — vie scolaire (audit § 4.6 et § 4.16, décisions 038, 058 et 060).
 *
 *  - appels : un appel par cours de l'emploi du temps et par jour, fait par
 *    l'enseignant du cours (uq_appels_cours_date).
 *  - appel_signalements : seulement les absents et les retards ; les présents
 *    sont les inscrits de la classe moins les signalés.
 *  - absences_retards : ce que la secrétaire suit et justifie ; une ligne par
 *    signalement d'appel, ou saisie par la secrétaire elle-même.
 *  - justifications_absences : envoyées par un parent, acceptées ou refusées
 *    par la secrétaire ; une seule en attente par absence (garanti par la base).
 *
 * Toutes les liaisons passent par des clés composites (etablissement_id, id) :
 * une ligne ne peut jamais pointer vers une autre école.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('appels', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->unsignedBigInteger('emploi_temps_id');
            $table->date('date_cours');
            $table->unsignedBigInteger('professeur_id');
            $table->unsignedSmallInteger('effectif');
            $table->dateTime('valide_le');
            $table->dateTime('corrige_le')->nullable();
            $table->timestamps();

            $table->foreign(['etablissement_id', 'emploi_temps_id'], 'fk_appels_cours_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('emplois_temps')->restrictOnDelete();
            $table->foreign(['etablissement_id', 'professeur_id'], 'fk_appels_professeur_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('professeurs')->restrictOnDelete();
            $table->unique(['etablissement_id', 'emploi_temps_id', 'date_cours'], 'uq_appels_cours_date');
            $table->unique(['etablissement_id', 'id'], 'uq_appels_etab_id');
            $table->index(['etablissement_id', 'date_cours'], 'idx_appels_date');
        });

        Schema::create('appel_signalements', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->unsignedBigInteger('appel_id');
            $table->unsignedBigInteger('inscription_id');
            $table->string('statut', 10);
            $table->unsignedSmallInteger('minutes_retard')->nullable();
            $table->timestamps();

            $table->foreign(['etablissement_id', 'appel_id'], 'fk_signalements_appel_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('appels')->restrictOnDelete();
            $table->foreign(['etablissement_id', 'inscription_id'], 'fk_signalements_inscription_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('inscriptions')->restrictOnDelete();
            $table->unique(['appel_id', 'inscription_id'], 'uq_signalements_appel_eleve');
            $table->unique(['etablissement_id', 'id'], 'uq_signalements_etab_id');
        });

        DB::statement("ALTER TABLE appel_signalements
            ADD CONSTRAINT chk_signalements_statut CHECK (
                (statut = 'absent' AND minutes_retard IS NULL)
                OR (statut = 'retard' AND minutes_retard BETWEEN 1 AND 240))");

        Schema::create('absences_retards', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->unsignedBigInteger('inscription_id');
            $table->string('type', 10);
            $table->date('date_absence');
            $table->time('heure_debut')->nullable();
            $table->time('heure_fin')->nullable();
            $table->unsignedSmallInteger('duree_minutes')->nullable();
            $table->unsignedBigInteger('matiere_id')->nullable();
            $table->unsignedBigInteger('emploi_temps_id')->nullable();
            $table->text('motif')->nullable();
            $table->string('statut', 20)->default('non_justifiee');
            $table->foreignId('signale_par')->nullable()->constrained('utilisateurs')->nullOnDelete();
            $table->foreignId('traite_par')->nullable()->constrained('utilisateurs')->nullOnDelete();
            $table->unsignedBigInteger('appel_signalement_id')->nullable();
            $table->string('motif_retrait', 255)->nullable();
            $table->timestamps();
            $table->softDeletes();

            $table->foreign(['etablissement_id', 'inscription_id'], 'fk_absences_inscription_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('inscriptions')->restrictOnDelete();
            $table->foreign(['etablissement_id', 'matiere_id'], 'fk_absences_matiere_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('matieres')->restrictOnDelete();
            $table->foreign(['etablissement_id', 'emploi_temps_id'], 'fk_absences_cours_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('emplois_temps')->restrictOnDelete();
            $table->foreign(['etablissement_id', 'appel_signalement_id'], 'fk_absences_signalement_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('appel_signalements')->restrictOnDelete();
            $table->unique('appel_signalement_id', 'uq_absences_signalement');
            $table->unique(['etablissement_id', 'id'], 'uq_absences_etab_id');
            $table->index(['etablissement_id', 'date_absence'], 'idx_absences_date');
            $table->index(['etablissement_id', 'statut'], 'idx_absences_statut');
            $table->index(['inscription_id', 'date_absence'], 'idx_absences_eleve_date');
        });

        DB::statement("ALTER TABLE absences_retards
            ADD CONSTRAINT chk_absences_type CHECK (type IN ('absence', 'retard')),
            ADD CONSTRAINT chk_absences_statut CHECK (statut IN ('non_justifiee', 'en_attente', 'justifiee')),
            ADD CONSTRAINT chk_absences_heures CHECK (heure_fin IS NULL OR heure_debut IS NULL OR heure_fin > heure_debut),
            ADD CONSTRAINT chk_absences_duree CHECK (duree_minutes IS NULL OR duree_minutes BETWEEN 1 AND 840)");

        Schema::create('justifications_absences', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->unsignedBigInteger('absence_id');
            $table->unsignedBigInteger('tuteur_id');
            $table->string('motif', 30);
            $table->text('message')->nullable();
            $table->string('piece_jointe_chemin', 255)->nullable();
            $table->string('piece_jointe_nom', 150)->nullable();
            $table->unsignedInteger('piece_jointe_taille')->nullable();
            $table->string('statut', 10)->default('en_attente');
            $table->foreignId('traitee_par')->nullable()->constrained('utilisateurs')->nullOnDelete();
            $table->dateTime('traitee_le')->nullable();
            $table->string('motif_refus', 255)->nullable();
            $table->timestamps();
            // Une seule justification en attente par absence : la colonne ne vaut
            // l'absence que tant que la demande attend, et elle est unique.
            $table->unsignedBigInteger('en_attente_pour')->nullable()
                ->storedAs("IF(statut = 'en_attente', absence_id, NULL)");

            $table->foreign(['etablissement_id', 'absence_id'], 'fk_justifications_absence_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('absences_retards')->restrictOnDelete();
            $table->foreign(['etablissement_id', 'tuteur_id'], 'fk_justifications_tuteur_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('tuteurs')->restrictOnDelete();
            $table->unique('en_attente_pour', 'uq_justifications_une_en_attente');
            $table->index(['etablissement_id', 'statut', 'created_at'], 'idx_justifications_a_verifier');
            $table->index('absence_id', 'idx_justifications_absence');
        });

        DB::statement("ALTER TABLE justifications_absences
            ADD CONSTRAINT chk_justifications_motif CHECK (motif IN ('maladie', 'rendez_vous_medical', 'raison_familiale', 'transport', 'autre')),
            ADD CONSTRAINT chk_justifications_statut CHECK (statut IN ('en_attente', 'acceptee', 'refusee')),
            ADD CONSTRAINT chk_justifications_message CHECK (motif <> 'autre' OR (message IS NOT NULL AND message <> '')),
            ADD CONSTRAINT chk_justifications_refus CHECK (statut <> 'refusee' OR (motif_refus IS NOT NULL AND motif_refus <> ''))");
    }

    public function down(): void
    {
        Schema::dropIfExists('justifications_absences');
        Schema::dropIfExists('absences_retards');
        Schema::dropIfExists('appel_signalements');
        Schema::dropIfExists('appels');
    }
};
