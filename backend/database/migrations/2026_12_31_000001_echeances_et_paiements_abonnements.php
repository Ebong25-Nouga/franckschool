<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/*
 * Lot 7c et 7d (décisions 094 et 095).
 *
 * 7c — échéances :
 *  - etablissements.statut accepte « expire » : abonnement terminé, tout le
 *    monde est bloqué, rien n'est supprimé (comme une suspension).
 *  - abonnements.dernier_rappel_jours : le dernier rappel envoyé (15, 7 ou 1
 *    jour avant la fin). Un rappel ne part jamais deux fois, même si la tâche
 *    de nuit tourne deux fois ; un rappel manqué (serveur arrêté) part le
 *    lendemain.
 *
 * 7d — paiements des écoles, saisis par le Super Admin :
 *  - paiements_abonnements : a_verifier → confirme (prolonge l'abonnement)
 *    ou → rejete / a_rembourser → rembourse. « en_attente » et « echoue »
 *    serviront au paiement en ligne (lot 8).
 *  - Le montant attendu est recalculé par le serveur (Tarifs::prix), jamais
 *    repris de l'écran. Une même référence (MTN, Orange, virement) ne peut
 *    être enregistrée qu'une fois.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::statement('ALTER TABLE etablissements DROP CHECK chk_etablissements_statut');
        DB::statement("ALTER TABLE etablissements ADD CONSTRAINT chk_etablissements_statut CHECK (statut IN ('actif', 'suspendu', 'expire', 'archive'))");

        Schema::table('abonnements', function (Blueprint $table) {
            $table->unsignedTinyInteger('dernier_rappel_jours')->nullable()->after('renouvellement_auto');
        });

        Schema::create('paiements_abonnements', function (Blueprint $table) {
            $table->id();
            $table->string('numero', 20)->nullable()->unique(); // PAY-2026-00012, donné juste après l'ajout
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->foreignId('abonnement_id')->nullable()->constrained('abonnements')->nullOnDelete(); // période créée à la validation
            $table->foreignId('plan_id')->constrained('plans_abonnements')->restrictOnDelete();
            $table->unsignedTinyInteger('duree_mois');
            $table->unsignedBigInteger('montant_attendu');
            $table->unsignedBigInteger('montant');
            $table->string('mode', 20);
            $table->string('reference_externe', 80)->nullable();
            $table->date('date_paiement');
            $table->string('statut', 20)->default('a_verifier');
            $table->string('justificatif', 255)->nullable(); // chemin sur le disque privé
            $table->string('note', 255)->nullable();
            $table->string('source', 20)->default('manuel');
            $table->foreignId('saisi_par')->nullable()->constrained('utilisateurs')->restrictOnDelete();
            $table->foreignId('traite_par')->nullable()->constrained('utilisateurs')->restrictOnDelete();
            $table->timestamp('traite_le')->nullable();
            $table->string('motif_traitement', 255)->nullable();
            $table->foreignId('rembourse_par')->nullable()->constrained('utilisateurs')->restrictOnDelete();
            $table->timestamp('rembourse_le')->nullable();
            $table->string('reference_remboursement', 80)->nullable();
            $table->timestamps();

            $table->unique(['mode', 'reference_externe'], 'uq_paiements_abonnements_reference');
            $table->index(['statut', 'date_paiement']);
            $table->index(['etablissement_id', 'date_paiement']);
        });
        DB::statement("ALTER TABLE paiements_abonnements ADD CONSTRAINT chk_paiements_abonnements_statut CHECK (statut IN ('en_attente','a_verifier','confirme','rejete','a_rembourser','rembourse','echoue'))");
        DB::statement("ALTER TABLE paiements_abonnements ADD CONSTRAINT chk_paiements_abonnements_mode CHECK (mode IN ('especes','mtn_momo','orange_money','virement'))");
        DB::statement('ALTER TABLE paiements_abonnements ADD CONSTRAINT chk_paiements_abonnements_duree CHECK (duree_mois IN (1, 3, 6, 12))');
        DB::statement('ALTER TABLE paiements_abonnements ADD CONSTRAINT chk_paiements_abonnements_montant CHECK (montant > 0)');
        // Validé, refusé ou à rembourser : qui, quand et pourquoi sont toujours remplis.
        DB::statement("ALTER TABLE paiements_abonnements ADD CONSTRAINT chk_paiements_abonnements_traite CHECK (statut IN ('en_attente','a_verifier','echoue') OR (traite_par IS NOT NULL AND traite_le IS NOT NULL AND motif_traitement IS NOT NULL))");
        DB::statement("ALTER TABLE paiements_abonnements ADD CONSTRAINT chk_paiements_abonnements_rembourse CHECK (statut <> 'rembourse' OR (rembourse_par IS NOT NULL AND rembourse_le IS NOT NULL))");
    }

    public function down(): void
    {
        Schema::dropIfExists('paiements_abonnements');
        Schema::table('abonnements', fn (Blueprint $table) => $table->dropColumn('dernier_rappel_jours'));
        DB::table('etablissements')->where('statut', 'expire')->update(['statut' => 'suspendu']);
        DB::statement('ALTER TABLE etablissements DROP CHECK chk_etablissements_statut');
        DB::statement("ALTER TABLE etablissements ADD CONSTRAINT chk_etablissements_statut CHECK (statut IN ('actif', 'suspendu', 'archive'))");
    }
};
