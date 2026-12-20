<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/*
 * Lot 8b (décision 100) : les écoles paient Franck School en ligne, sur le compte
 * Nelsius du propriétaire. Ses clés ne sont pas ici : elles sont chiffrées dans
 * configurations_plateforme (rubrique « nelsius »).
 *
 *  - paiements_abonnements accepte le mode « en_ligne » : un renouvellement payé
 *    par l'école. en_attente → confirme (tout de suite, après vérification chez
 *    Nelsius) ou echoue.
 *  - demandes_inscription : une nouvelle école s'inscrit depuis le site public et
 *    paie. paiement_en_cours → a_verifier (payée) → validee (l'école est ouverte)
 *    ou a_rembourser → rembourse. echoue si le paiement n'aboutit pas.
 */
return new class extends Migration
{
    public function up(): void
    {
        DB::statement('ALTER TABLE paiements_abonnements DROP CHECK chk_paiements_abonnements_mode');
        DB::statement("ALTER TABLE paiements_abonnements ADD CONSTRAINT chk_paiements_abonnements_mode CHECK (mode IN ('especes','mtn_momo','orange_money','virement','en_ligne'))");

        Schema::create('demandes_inscription', function (Blueprint $table) {
            $table->id();
            $table->string('reference', 40)->unique(); // FS-INS-…, envoyée à Nelsius
            $table->string('statut', 20)->default('paiement_en_cours');
            $table->string('nom_ecole', 150);
            $table->string('type', 30);
            $table->string('sous_systeme', 20);
            $table->string('ville', 100);
            $table->string('region', 50);
            $table->string('contact_prenom', 100);
            $table->string('contact_nom', 100);
            $table->string('contact_role', 60);
            $table->string('email', 150);
            $table->string('telephone', 30);
            $table->unsignedInteger('nombre_eleves');
            $table->foreignId('plan_id')->constrained('plans_abonnements')->restrictOnDelete();
            $table->unsignedTinyInteger('duree_mois');
            $table->unsignedBigInteger('montant');
            $table->timestamp('paye_le')->nullable();
            $table->foreignId('etablissement_id')->nullable()->constrained('etablissements')->restrictOnDelete();
            $table->foreignId('paiement_abonnement_id')->nullable()->constrained('paiements_abonnements')->restrictOnDelete();
            $table->foreignId('traite_par')->nullable()->constrained('utilisateurs')->restrictOnDelete();
            $table->timestamp('traite_le')->nullable();
            $table->string('motif_traitement', 255)->nullable();
            $table->foreignId('rembourse_par')->nullable()->constrained('utilisateurs')->restrictOnDelete();
            $table->timestamp('rembourse_le')->nullable();
            $table->string('reference_remboursement', 80)->nullable();
            $table->timestamps();

            $table->index(['statut', 'created_at']);
        });
        DB::statement("ALTER TABLE demandes_inscription ADD CONSTRAINT chk_demandes_inscription_statut CHECK (statut IN ('paiement_en_cours','echoue','a_verifier','validee','a_rembourser','rembourse'))");
        DB::statement('ALTER TABLE demandes_inscription ADD CONSTRAINT chk_demandes_inscription_duree CHECK (duree_mois IN (1, 3, 6, 12))');
        DB::statement('ALTER TABLE demandes_inscription ADD CONSTRAINT chk_demandes_inscription_montant CHECK (montant > 0)');
        // Validée ou refusée : qui, quand et pourquoi sont toujours remplis.
        DB::statement("ALTER TABLE demandes_inscription ADD CONSTRAINT chk_demandes_inscription_traite CHECK (statut IN ('paiement_en_cours','echoue','a_verifier') OR (traite_par IS NOT NULL AND traite_le IS NOT NULL AND motif_traitement IS NOT NULL))");
        DB::statement("ALTER TABLE demandes_inscription ADD CONSTRAINT chk_demandes_inscription_validee CHECK (statut <> 'validee' OR etablissement_id IS NOT NULL)");
    }

    public function down(): void
    {
        Schema::dropIfExists('demandes_inscription');
        if (DB::table('paiements_abonnements')->where('mode', 'en_ligne')->exists()) {
            throw new RuntimeException('Des paiements en ligne existent : retour arrière impossible sans les perdre.');
        }
        DB::statement('ALTER TABLE paiements_abonnements DROP CHECK chk_paiements_abonnements_mode');
        DB::statement("ALTER TABLE paiements_abonnements ADD CONSTRAINT chk_paiements_abonnements_mode CHECK (mode IN ('especes','mtn_momo','orange_money','virement'))");
    }
};
