<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/*
 * Lot 8a (décision 098) : les parents paient la scolarité en ligne avec Nelsius.
 *
 * - parametres_etablissements : la clé secrète et le secret du webhook Nelsius
 *   de l'école, chiffrés (cast « encrypted » du modèle). Sans clé : paiement en ligne fermé.
 * - modes_paiement : le mode « en_ligne », utilisé seulement par le serveur
 *   (jamais proposé au guichet).
 * - paiements_en_ligne : un essai de paiement d'un parent. Tant qu'il est
 *   « en_attente » et que expire_a n'est pas passé, son montant est RÉSERVÉ :
 *   l'autre parent ne peut payer que le reste (ex. reste 10 000, papa 6 000 en
 *   cours → maman 4 000 au plus). Rien n'est jamais effacé.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('parametres_etablissements', function (Blueprint $table) {
            $table->text('nelsius_cle_secrete')->nullable();
            $table->text('nelsius_secret_webhook')->nullable();
        });

        $maintenant = now();
        DB::table('modes_paiement')->insert([
            'code' => 'en_ligne', 'libelle' => 'Paiement en ligne', 'nature' => 'mobile_money',
            'reference_obligatoire' => true, 'actif' => true, 'created_at' => $maintenant, 'updated_at' => $maintenant,
        ]);

        Schema::create('paiements_en_ligne', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->unsignedBigInteger('inscription_id');
            $table->foreignId('utilisateur_id')->constrained('utilisateurs')->restrictOnDelete();
            $table->string('reference', 40)->unique();
            $table->unsignedBigInteger('montant');
            $table->string('statut', 20)->default('en_attente');
            $table->dateTime('expire_a');
            $table->string('code_transaction', 100)->nullable();
            $table->string('operateur', 40)->nullable();
            $table->unsignedBigInteger('paiement_id')->nullable();
            $table->unsignedBigInteger('montant_en_trop')->default(0);
            $table->dateTime('termine_a')->nullable();
            $table->timestamps();

            $table->foreign(['etablissement_id', 'inscription_id'], 'fk_paiements_en_ligne_inscription_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('inscriptions')->restrictOnDelete();
            $table->foreign(['etablissement_id', 'paiement_id'], 'fk_paiements_en_ligne_paiement_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('paiements')->restrictOnDelete();
            $table->unique('paiement_id', 'uq_paiements_en_ligne_paiement');
            $table->index(['inscription_id', 'statut', 'expire_a'], 'idx_paiements_en_ligne_reservation');
        });
        DB::statement("ALTER TABLE paiements_en_ligne
            ADD CONSTRAINT chk_paiements_en_ligne_statut CHECK (statut IN ('en_attente', 'reussi', 'echoue', 'expire')),
            ADD CONSTRAINT chk_paiements_en_ligne_montant CHECK (montant > 0)");
    }

    public function down(): void
    {
        Schema::dropIfExists('paiements_en_ligne');
        DB::table('modes_paiement')->where('code', 'en_ligne')->delete();
        Schema::table('parametres_etablissements', function (Blueprint $table) {
            $table->dropColumn(['nelsius_cle_secrete', 'nelsius_secret_webhook']);
        });
    }
};
