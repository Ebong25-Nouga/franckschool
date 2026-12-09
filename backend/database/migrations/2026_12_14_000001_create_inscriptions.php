<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/*
 * Étape 2b — inscriptions et réinscriptions (audit § 4.3, constat C4,
 * décisions 066, 070 et 071).
 *
 *  - Une inscription par élève et par année : garanti par la base
 *    (uq_inscriptions_eleve_annee), même si deux secrétaires cliquent en
 *    même temps.
 *  - La classe est forcément de l'année de l'inscription : clé composite
 *    (etablissement_id, annee_scolaire_id, classe_id) vers classes.
 *  - On ne supprime pas une inscription : elle change de statut (départ,
 *    fin d'année, étape 2c).
 */
return new class extends Migration
{
    public function up(): void
    {
        // Cible de la clé composite « classe de cette année ». MySQL peut s'en
        // servir à la place de l'index de fk_classes_annee_meme_ecole.
        Schema::table('classes', function (Blueprint $table) {
            $table->unique(['etablissement_id', 'annee_scolaire_id', 'id'], 'uq_classes_etab_annee_id');
        });

        Schema::create('inscriptions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->unsignedBigInteger('eleve_id');
            $table->unsignedBigInteger('annee_scolaire_id');
            $table->unsignedBigInteger('classe_id');
            $table->string('statut_eleve', 20);
            $table->string('statut', 20)->default('active');
            $table->date('date_inscription');
            $table->date('date_sortie')->nullable();
            $table->text('motif_sortie')->nullable();
            $table->string('decision_fin_annee', 20)->nullable();
            $table->foreignId('inscrit_par')->nullable()->constrained('utilisateurs')->nullOnDelete();
            $table->timestamps();

            $table->foreign(['etablissement_id', 'eleve_id'], 'fk_inscriptions_eleve_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('eleves')->restrictOnDelete();
            $table->foreign(['etablissement_id', 'annee_scolaire_id', 'classe_id'], 'fk_inscriptions_classe_de_l_annee')
                ->references(['etablissement_id', 'annee_scolaire_id', 'id'])->on('classes')->restrictOnDelete();
            $table->unique(['eleve_id', 'annee_scolaire_id'], 'uq_inscriptions_eleve_annee');
            $table->unique(['etablissement_id', 'id'], 'uq_inscriptions_etab_id');
            $table->index(['classe_id', 'statut'], 'idx_inscriptions_classe_statut');
        });

        DB::statement("ALTER TABLE inscriptions
            ADD CONSTRAINT chk_inscriptions_statut_eleve CHECK (statut_eleve IN ('nouveau', 'ancien', 'redoublant')),
            ADD CONSTRAINT chk_inscriptions_statut CHECK (statut IN ('en_attente', 'active', 'transferee', 'abandon', 'exclue', 'terminee')),
            ADD CONSTRAINT chk_inscriptions_decision CHECK (decision_fin_annee IS NULL OR decision_fin_annee IN ('admis', 'redouble', 'exclu')),
            ADD CONSTRAINT chk_inscriptions_dates CHECK (date_sortie IS NULL OR date_sortie >= date_inscription)");
    }

    public function down(): void
    {
        Schema::dropIfExists('inscriptions');

        // Si MySQL a pris l'index unique pour la clé de l'année, il faut en
        // recréer un avant de le retirer.
        if (! Schema::hasIndex('classes', 'fk_classes_annee_meme_ecole')) {
            Schema::table('classes', function (Blueprint $table) {
                $table->index(['etablissement_id', 'annee_scolaire_id'], 'fk_classes_annee_meme_ecole');
            });
        }

        Schema::table('classes', function (Blueprint $table) {
            $table->dropUnique('uq_classes_etab_annee_id');
        });
    }
};
