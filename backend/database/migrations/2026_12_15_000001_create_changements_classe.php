<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/*
 * Étape 2c — changements de classe, départs, décisions de fin d'année et
 * suppression d'une fiche d'élève (audit § 3.4, constat C4, décision 072).
 *
 *  - changements_classe : l'historique de chaque changement de classe ;
 *    inscriptions.classe_id reste la classe actuelle. Les deux classes et
 *    l'inscription sont forcément de la même année (clés composites).
 *  - inscriptions.sortie_par : qui a enregistré le départ.
 *  - eleves : le motif de la suppression et qui l'a faite (la fiche part à
 *    la corbeille, rien n'est détruit).
 */
return new class extends Migration
{
    public function up(): void
    {
        // Cible de la clé composite « inscription de cette année ».
        Schema::table('inscriptions', function (Blueprint $table) {
            $table->unique(['etablissement_id', 'annee_scolaire_id', 'id'], 'uq_inscriptions_etab_annee_id');
            // Qui a enregistré le départ (transfert, abandon, exclusion).
            $table->foreignId('sortie_par')->nullable()->after('motif_sortie')->constrained('utilisateurs')->nullOnDelete();
        });

        Schema::create('changements_classe', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->unsignedBigInteger('annee_scolaire_id');
            $table->unsignedBigInteger('inscription_id');
            $table->unsignedBigInteger('ancienne_classe_id');
            $table->unsignedBigInteger('nouvelle_classe_id');
            $table->date('date_effet');
            $table->text('motif');
            $table->foreignId('effectue_par')->nullable()->constrained('utilisateurs')->nullOnDelete();
            $table->timestamps();

            $table->foreign(['etablissement_id', 'annee_scolaire_id', 'inscription_id'], 'fk_changements_inscription_de_l_annee')
                ->references(['etablissement_id', 'annee_scolaire_id', 'id'])->on('inscriptions')->restrictOnDelete();
            $table->foreign(['etablissement_id', 'annee_scolaire_id', 'ancienne_classe_id'], 'fk_changements_ancienne_classe')
                ->references(['etablissement_id', 'annee_scolaire_id', 'id'])->on('classes')->restrictOnDelete();
            $table->foreign(['etablissement_id', 'annee_scolaire_id', 'nouvelle_classe_id'], 'fk_changements_nouvelle_classe')
                ->references(['etablissement_id', 'annee_scolaire_id', 'id'])->on('classes')->restrictOnDelete();
            $table->index(['inscription_id', 'date_effet'], 'idx_changements_inscription_date');
        });

        DB::statement('ALTER TABLE changements_classe
            ADD CONSTRAINT chk_changements_deux_classes CHECK (ancienne_classe_id <> nouvelle_classe_id)');

        Schema::table('eleves', function (Blueprint $table) {
            $table->text('motif_suppression')->nullable()->after('statut');
            $table->foreignId('supprime_par')->nullable()->after('motif_suppression')->constrained('utilisateurs')->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('eleves', function (Blueprint $table) {
            $table->dropConstrainedForeignId('supprime_par');
            $table->dropColumn('motif_suppression');
        });

        Schema::dropIfExists('changements_classe');

        Schema::table('inscriptions', function (Blueprint $table) {
            $table->dropConstrainedForeignId('sortie_par');
            $table->dropUnique('uq_inscriptions_etab_annee_id');
        });
    }
};
