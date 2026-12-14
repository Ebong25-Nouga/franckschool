<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/*
 * Dépenses de l'école (audit § 4.5, décision 086).
 *
 * Exemple : 35 000 FCFA en espèces à « Bureautique Services » pour réparer la
 * photocopieuse, catégorie « Entretien », facture en photo.
 *  - categories_depenses : la liste de l'école (Fournitures, Entretien…),
 *    remplie avec la liste de départ la première fois qu'on la lit.
 *  - depenses : le détail, rattaché à une ligne de transactions (type
 *    « depense », sens « sortie »), comme un paiement l'est pour une recette.
 *    La facture est obligatoire : rangée dans le dossier privé de l'école,
 *    son vrai nom gardé à part (jamais dans le chemin).
 *  - Une dépense ne s'efface jamais. Une erreur → annulation avec un motif :
 *    une écriture inverse (type « annulation », sens « entree ») est créée,
 *    la dépense reste visible, barrée.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('categories_depenses', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->string('code', 40);
            $table->string('nom', 60);
            $table->boolean('actif')->default(true);
            $table->unsignedSmallInteger('ordre')->default(0);
            $table->timestamps();

            $table->unique(['etablissement_id', 'code'], 'uq_categories_depenses_code');
            $table->unique(['etablissement_id', 'id'], 'uq_categories_depenses_etab_id');
        });

        Schema::create('depenses', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('etablissement_id');
            $table->unsignedBigInteger('transaction_id')->unique();
            $table->unsignedBigInteger('categorie_depense_id');
            $table->string('libelle', 150);
            $table->string('beneficiaire', 120);
            $table->string('justificatif_chemin', 255);
            $table->string('justificatif_nom', 150);
            $table->unsignedInteger('justificatif_taille');
            $table->timestamp('annulee_le')->nullable();
            $table->foreignId('annulee_par')->nullable()->constrained('utilisateurs')->nullOnDelete();
            $table->string('motif_annulation', 255)->nullable();
            $table->unsignedBigInteger('transaction_annulation_id')->nullable()->unique();
            $table->timestamps();

            $table->foreign(['etablissement_id', 'transaction_id'], 'fk_depenses_transaction_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('transactions')->restrictOnDelete();
            $table->foreign(['etablissement_id', 'transaction_annulation_id'], 'fk_depenses_annulation_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('transactions')->restrictOnDelete();
            $table->foreign(['etablissement_id', 'categorie_depense_id'], 'fk_depenses_categorie_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('categories_depenses')->restrictOnDelete();
            $table->unique(['etablissement_id', 'id'], 'uq_depenses_etab_id');
            $table->index(['etablissement_id', 'created_at'], 'idx_depenses_ecole_date');
        });
        // Annulée : les trois informations ensemble (quand, motif, écriture inverse), ou aucune.
        DB::statement('ALTER TABLE depenses ADD CONSTRAINT chk_depenses_annulation CHECK (
            (annulee_le IS NULL AND motif_annulation IS NULL AND transaction_annulation_id IS NULL)
            OR (annulee_le IS NOT NULL AND motif_annulation IS NOT NULL AND transaction_annulation_id IS NOT NULL))');
    }

    public function down(): void
    {
        Schema::dropIfExists('depenses');
        Schema::dropIfExists('categories_depenses');
    }
};
