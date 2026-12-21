<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/*
 * Lot 9e : documents administratifs et annonces de l'école.
 *
 *  - documents_delivres : chaque certificat, attestation ou liste de classe
 *    imprimé reçoit un numéro sans trou par année (CS-2026-0001), gardé pour
 *    l'historique. Exemple : « CS-2026-0003, Certificat de scolarité, Luc ABENA ».
 *    Le document lui-même n'est pas stocké : il est refait à l'écran.
 *  - annonces : un message publié vers un groupe (tous les parents, parents
 *    d'une classe, enseignants…). Chaque destinataire reçoit une notification.
 *    Une annonce n'est jamais effacée : elle est retirée avec un motif.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('documents_delivres', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->foreignId('annee_scolaire_id')->constrained('annees_scolaires')->restrictOnDelete();
            $table->string('numero', 20);
            $table->enum('type', ['certificat_scolarite', 'attestation_inscription', 'attestation_paiement', 'liste_classe']);
            $table->unsignedBigInteger('inscription_id')->nullable();
            $table->unsignedBigInteger('classe_id')->nullable();
            $table->string('cible', 150);
            $table->foreignId('cree_par')->constrained('utilisateurs')->restrictOnDelete();
            $table->timestamps();

            $table->unique(['etablissement_id', 'numero'], 'uq_documents_delivres_numero');
            $table->index(['etablissement_id', 'created_at'], 'idx_documents_delivres_date');
            $table->foreign(['etablissement_id', 'inscription_id'], 'fk_documents_inscription_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('inscriptions')->restrictOnDelete();
            $table->foreign(['etablissement_id', 'classe_id'], 'fk_documents_classe_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('classes')->restrictOnDelete();
        });

        Schema::create('annonces', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->string('titre', 80);
            $table->text('message');
            $table->enum('destinataires', ['parents', 'parents_reste', 'enseignants', 'personnel', 'parents_classe']);
            $table->unsignedBigInteger('classe_id')->nullable();
            $table->string('destinataires_libelle', 120);
            $table->unsignedInteger('nombre_destinataires')->default(0);
            $table->foreignId('cree_par')->constrained('utilisateurs')->restrictOnDelete();
            $table->timestamp('retiree_le')->nullable();
            $table->foreignId('retiree_par')->nullable()->constrained('utilisateurs')->nullOnDelete();
            $table->string('motif_retrait', 255)->nullable();
            $table->timestamps();

            $table->index(['etablissement_id', 'created_at'], 'idx_annonces_date');
            $table->foreign(['etablissement_id', 'classe_id'], 'fk_annonces_classe_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('classes')->restrictOnDelete();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('annonces');
        Schema::dropIfExists('documents_delivres');
    }
};
