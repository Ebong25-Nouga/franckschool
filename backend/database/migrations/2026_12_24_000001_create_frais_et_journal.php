<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/*
 * Étape 5a — frais de scolarité, tranches et journal (audit § 4.5 et § 4.8,
 * décision 084).
 *
 *  - frais_scolaires : le total de l'année pour un NIVEAU (« 4e : 150 000 FCFA »).
 *    Écart à l'audit : niveau_id au lieu de classe_id, car l'école fixe ses
 *    prix par niveau (toutes les 4e paient la même chose).
 *  - echeances_paiement : les tranches (repères avec une date, pas une
 *    obligation). Leur somme = le total : vérifié par FixerFrais, dans la
 *    même transaction.
 *  - journal_activites : qui a fait quoi, quand, avant → après. Ajout seul :
 *    le modèle refuse toute modification ou suppression (une par une ou en
 *    groupe). En production, le compte MySQL de l'application n'aura que
 *    SELECT et INSERT sur cette table (pas de déclencheur : l'hébergement
 *    ne permet pas d'en créer).
 *  - Les montants sont des francs CFA entiers (BIGINT, jamais de virgule).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('frais_scolaires', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->unsignedBigInteger('annee_scolaire_id');
            $table->foreignId('niveau_id')->constrained('niveaux')->restrictOnDelete();
            $table->string('type', 20)->default('scolarite');
            $table->string('libelle', 100);
            $table->unsignedBigInteger('montant_total');
            $table->foreignId('modifie_par')->nullable()->constrained('utilisateurs')->nullOnDelete();
            $table->timestamps();

            $table->foreign(['etablissement_id', 'annee_scolaire_id'], 'fk_frais_annee_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('annees_scolaires')->restrictOnDelete();
            $table->unique(['etablissement_id', 'annee_scolaire_id', 'niveau_id', 'type'], 'uq_frais_annee_niveau_type');
            $table->unique(['etablissement_id', 'id'], 'uq_frais_etab_id');
        });

        DB::statement("ALTER TABLE frais_scolaires
            ADD CONSTRAINT chk_frais_type CHECK (type IN ('inscription', 'scolarite', 'examen', 'dossier', 'ape', 'autre')),
            ADD CONSTRAINT chk_frais_montant CHECK (montant_total > 0)");

        Schema::create('echeances_paiement', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('etablissement_id');
            $table->unsignedBigInteger('frais_scolaire_id');
            $table->unsignedTinyInteger('numero_tranche');
            $table->string('libelle', 60);
            $table->unsignedBigInteger('montant');
            $table->date('date_limite');
            $table->timestamps();

            $table->foreign(['etablissement_id', 'frais_scolaire_id'], 'fk_echeances_frais_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('frais_scolaires')->cascadeOnDelete();
            $table->unique(['frais_scolaire_id', 'numero_tranche'], 'uq_echeances_frais_numero');
        });

        DB::statement('ALTER TABLE echeances_paiement
            ADD CONSTRAINT chk_echeances_montant CHECK (montant > 0),
            ADD CONSTRAINT chk_echeances_numero CHECK (numero_tranche BETWEEN 1 AND 12)');

        Schema::create('journal_activites', function (Blueprint $table) {
            $table->id();
            // NULL : action de la plateforme (Super Admin), hors de toute école.
            $table->foreignId('etablissement_id')->nullable()->constrained('etablissements')->restrictOnDelete();
            $table->foreignId('utilisateur_id')->nullable()->constrained('utilisateurs')->nullOnDelete();
            $table->string('action', 30);
            $table->string('module', 40);
            $table->string('sujet_type', 60);
            $table->unsignedBigInteger('sujet_id')->nullable();
            $table->string('description', 255);
            $table->json('proprietes')->nullable();
            $table->string('adresse_ip', 45)->nullable();
            $table->string('navigateur', 255)->nullable();
            $table->timestamp('created_at')->useCurrent();

            $table->index(['etablissement_id', 'created_at'], 'idx_journal_ecole_date');
            $table->index(['etablissement_id', 'sujet_type', 'sujet_id'], 'idx_journal_sujet');
            $table->index('created_at', 'idx_journal_date');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('journal_activites');
        Schema::dropIfExists('echeances_paiement');
        Schema::dropIfExists('frais_scolaires');
    }
};
