<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/*
 * Fin du lot 5 : remboursements (décision 087) et clôture de caisse (décision 088).
 *
 * demandes_remboursement — exemple : NGONO Marie quitte l'école, on lui rend
 * 20 000 FCFA sur un paiement de 60 000 FCFA.
 *   en_attente → approuvee ou refusee (administration) → executee (caisse).
 *   À l'exécution, une transaction « remboursement / sortie » est créée.
 *   Jamais effacée.
 *
 * clotures_caisse — exemple : le soir, la secrétaire compte les billets :
 *   fond 50 000 + entrées espèces 120 000 − sorties espèces 15 000
 *   = attendu 155 000 ; compté 154 000 → écart −1 000, avec une explication.
 *   Chaque clôture couvre les transactions depuis la précédente
 *   (bornes en numéros de transaction : rien n'est oublié ni compté deux fois).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('demandes_remboursement', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('etablissement_id');
            $table->unsignedBigInteger('paiement_id');
            $table->unsignedBigInteger('inscription_id');
            $table->unsignedInteger('montant');
            $table->string('motif', 255);
            $table->string('statut', 12)->default('en_attente');
            $table->foreignId('demandee_par')->constrained('utilisateurs')->restrictOnDelete();
            $table->foreignId('decidee_par')->nullable()->constrained('utilisateurs')->restrictOnDelete();
            $table->timestamp('decidee_le')->nullable();
            $table->string('commentaire_decision', 255)->nullable();
            $table->foreignId('executee_par')->nullable()->constrained('utilisateurs')->restrictOnDelete();
            $table->timestamp('executee_le')->nullable();
            $table->unsignedBigInteger('transaction_id')->nullable()->unique();
            $table->timestamps();

            $table->foreign(['etablissement_id', 'paiement_id'], 'fk_remboursements_paiement_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('paiements')->restrictOnDelete();
            $table->foreign(['etablissement_id', 'inscription_id'], 'fk_remboursements_inscription_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('inscriptions')->restrictOnDelete();
            $table->foreign(['etablissement_id', 'transaction_id'], 'fk_remboursements_transaction_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('transactions')->restrictOnDelete();
            $table->unique(['etablissement_id', 'id'], 'uq_remboursements_etab_id');
            $table->index(['etablissement_id', 'statut'], 'idx_remboursements_statut');
            $table->index(['etablissement_id', 'paiement_id'], 'idx_remboursements_paiement');
        });
        DB::statement("ALTER TABLE demandes_remboursement ADD CONSTRAINT chk_remboursements_statut CHECK (statut IN ('en_attente', 'approuvee', 'refusee', 'executee'))");
        DB::statement('ALTER TABLE demandes_remboursement ADD CONSTRAINT chk_remboursements_montant CHECK (montant > 0)');
        // Décidée (approuvée, refusée ou exécutée) : qui et quand. Exécutée : qui, quand et la transaction.
        DB::statement("ALTER TABLE demandes_remboursement ADD CONSTRAINT chk_remboursements_decision CHECK (
            (statut = 'en_attente' AND decidee_par IS NULL AND decidee_le IS NULL)
            OR (statut <> 'en_attente' AND decidee_par IS NOT NULL AND decidee_le IS NOT NULL))");
        DB::statement("ALTER TABLE demandes_remboursement ADD CONSTRAINT chk_remboursements_execution CHECK (
            (statut <> 'executee' AND executee_par IS NULL AND executee_le IS NULL AND transaction_id IS NULL)
            OR (statut = 'executee' AND executee_par IS NOT NULL AND executee_le IS NOT NULL AND transaction_id IS NOT NULL))");

        Schema::create('clotures_caisse', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            // Transactions comptées : id > depuis et id <= jusqu_a (0 = aucune).
            $table->unsignedBigInteger('depuis_transaction_id')->default(0);
            $table->unsignedBigInteger('jusqu_a_transaction_id')->default(0);
            $table->unsignedInteger('nombre_operations')->default(0);
            $table->unsignedBigInteger('fond_caisse');
            $table->unsignedBigInteger('entrees_especes');
            $table->unsignedBigInteger('sorties_especes');
            $table->bigInteger('attendu_especes');
            $table->unsignedBigInteger('compte_especes');
            $table->bigInteger('ecart');
            $table->bigInteger('net_electronique');
            $table->json('billetage');
            $table->string('explication', 500)->nullable();
            $table->foreignId('cloturee_par')->constrained('utilisateurs')->restrictOnDelete();
            $table->foreignId('controle_par')->nullable()->constrained('utilisateurs')->restrictOnDelete();
            $table->timestamp('controle_le')->nullable();
            $table->string('commentaire_controle', 500)->nullable();
            $table->timestamps();

            $table->unique(['etablissement_id', 'id'], 'uq_clotures_etab_id');
            $table->index(['etablissement_id', 'created_at'], 'idx_clotures_ecole_date');
        });
        DB::statement('ALTER TABLE clotures_caisse ADD CONSTRAINT chk_clotures_bornes CHECK (jusqu_a_transaction_id >= depuis_transaction_id)');
        DB::statement('ALTER TABLE clotures_caisse ADD CONSTRAINT chk_clotures_attendu CHECK (attendu_especes = CAST(fond_caisse AS SIGNED) + CAST(entrees_especes AS SIGNED) - CAST(sorties_especes AS SIGNED))');
        DB::statement('ALTER TABLE clotures_caisse ADD CONSTRAINT chk_clotures_ecart CHECK (ecart = CAST(compte_especes AS SIGNED) - attendu_especes)');
        // Un écart doit toujours être expliqué.
        DB::statement('ALTER TABLE clotures_caisse ADD CONSTRAINT chk_clotures_explication CHECK (ecart = 0 OR explication IS NOT NULL)');
        DB::statement('ALTER TABLE clotures_caisse ADD CONSTRAINT chk_clotures_controle CHECK (
            (controle_par IS NULL AND controle_le IS NULL AND commentaire_controle IS NULL)
            OR (controle_par IS NOT NULL AND controle_le IS NOT NULL AND commentaire_controle IS NOT NULL))');
    }

    public function down(): void
    {
        Schema::dropIfExists('clotures_caisse');
        Schema::dropIfExists('demandes_remboursement');
    }
};
