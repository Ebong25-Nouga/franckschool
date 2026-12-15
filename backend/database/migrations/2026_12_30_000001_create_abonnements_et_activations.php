<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Lot 7b — écoles et administrateurs (décisions 090 et 091, audit § 4.8).
 *
 * - abonnements : la période en cours d'une école (essai, puis payée au 7d) ;
 *   le prix y est figé. Un seul essai par école (colonne essai_unique).
 * - historique_abonnements : chaque changement (ouverture, suspension…), avec le motif.
 * - liens_activation : lien à usage unique, valable 72 h, pour que l'administrateur
 *   choisisse son mot de passe. Seule l'empreinte du jeton est gardée.
 * - utilisateurs.statut accepte « en_attente » (compte créé, pas encore activé).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('abonnements', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->foreignId('plan_id')->constrained('plans_abonnements')->restrictOnDelete();
            $table->string('statut', 30)->index();
            $table->unsignedTinyInteger('duree_mois')->nullable(); // NULL pendant l'essai
            $table->unsignedTinyInteger('mois_offerts')->default(0);
            $table->unsignedBigInteger('montant')->default(0); // prix figé ; 0 pour l'essai
            $table->date('date_debut');
            $table->date('date_fin');
            $table->boolean('est_essai')->default(false);
            // 1 pour un essai, NULL sinon : l'index unique interdit un 2e essai pour la même école.
            $table->unsignedTinyInteger('essai_unique')->nullable()->storedAs('IF(est_essai, 1, NULL)');
            $table->foreignId('abonnement_precedent_id')->nullable()->constrained('abonnements')->nullOnDelete();
            $table->boolean('renouvellement_auto')->default(false);
            $table->foreignId('cree_par')->nullable()->constrained('utilisateurs')->nullOnDelete();
            $table->timestamps();

            $table->unique(['etablissement_id', 'essai_unique'], 'uq_abonnements_un_essai');
            $table->index(['etablissement_id', 'date_fin']);
        });
        DB::statement("ALTER TABLE abonnements ADD CONSTRAINT chk_abonnements_statut CHECK (statut IN ('essai','en_attente_paiement','actif','grace','expire','suspendu','resilie'))");
        DB::statement('ALTER TABLE abonnements ADD CONSTRAINT chk_abonnements_dates CHECK (date_fin >= date_debut)');
        DB::statement('ALTER TABLE abonnements ADD CONSTRAINT chk_abonnements_mois_offerts CHECK (mois_offerts <= 3)');

        Schema::create('historique_abonnements', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->foreignId('abonnement_id')->nullable()->constrained('abonnements')->nullOnDelete();
            $table->foreignId('ancien_plan_id')->nullable()->constrained('plans_abonnements')->nullOnDelete();
            $table->foreignId('nouveau_plan_id')->nullable()->constrained('plans_abonnements')->nullOnDelete();
            $table->string('ancien_statut', 30)->nullable();
            $table->string('nouveau_statut', 30);
            $table->string('motif', 255)->nullable();
            $table->foreignId('effectue_par')->nullable()->constrained('utilisateurs')->nullOnDelete();
            $table->timestamp('created_at')->useCurrent();

            $table->index(['etablissement_id', 'created_at']);
        });

        Schema::create('liens_activation', function (Blueprint $table) {
            $table->id();
            $table->foreignId('utilisateur_id')->constrained('utilisateurs')->cascadeOnDelete();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->char('jeton_hash', 64)->unique(); // sha256 du jeton, jamais le jeton lui-même
            $table->timestamp('expire_le');
            $table->timestamp('utilise_le')->nullable();
            $table->timestamp('annule_le')->nullable();
            $table->foreignId('cree_par')->nullable()->constrained('utilisateurs')->nullOnDelete();
            $table->timestamps();

            $table->index(['utilisateur_id', 'utilise_le', 'annule_le']);
        });

        DB::statement('ALTER TABLE utilisateurs DROP CHECK chk_utilisateurs_statut');
        DB::statement("ALTER TABLE utilisateurs ADD CONSTRAINT chk_utilisateurs_statut CHECK (statut IN ('actif', 'desactive', 'en_attente'))");
    }

    public function down(): void
    {
        DB::table('utilisateurs')->where('statut', 'en_attente')->update(['statut' => 'desactive']);
        DB::statement('ALTER TABLE utilisateurs DROP CHECK chk_utilisateurs_statut');
        DB::statement("ALTER TABLE utilisateurs ADD CONSTRAINT chk_utilisateurs_statut CHECK (statut IN ('actif', 'desactive'))");

        Schema::dropIfExists('liens_activation');
        Schema::dropIfExists('historique_abonnements');
        Schema::dropIfExists('abonnements');
    }
};
