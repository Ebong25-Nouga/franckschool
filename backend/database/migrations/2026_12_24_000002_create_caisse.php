<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/*
 * Étape 5b — encaisser un paiement et donner un reçu (audit § 4.5, décision 085).
 *
 * Exemple : la secrétaire reçoit 40 000 FCFA en espèces pour NGONO Marie.
 *  - transactions : le mouvement d'argent (numéro, mode, montant, qui, quand).
 *    Une clé de double clic (cle_idempotence) : le même envoi ne compte qu'une fois.
 *    reference_externe (MTN, Orange, Nelsius au lot 8) unique par mode.
 *  - paiements : à quel élève (inscription) et quels frais va l'argent.
 *  - paiement_echeances : comment le paiement a été réparti sur les tranches
 *    au moment du paiement (la plus ancienne d'abord). Écart à l'audit : on
 *    garde le numéro et le nom de la tranche, pas un lien vers
 *    echeances_paiement, car l'administration peut changer les tranches
 *    ensuite ; le reçu, lui, ne change jamais.
 *  - recus : numéro qui se suit sans trou, par école et par année.
 *  - compteurs : la ligne est verrouillée pendant l'encaissement, donc deux
 *    secrétaires en même temps reçoivent 0001 et 0002, jamais deux fois 0001.
 *  - Pas de suppression : un paiement erroné sera annulé (étape 5c).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('modes_paiement', function (Blueprint $table) {
            $table->id();
            $table->string('code', 20)->unique();
            $table->string('libelle', 60);
            $table->string('nature', 20);
            $table->boolean('reference_obligatoire')->default(false);
            $table->boolean('actif')->default(true);
            $table->timestamps();
        });
        DB::statement("ALTER TABLE modes_paiement ADD CONSTRAINT chk_modes_nature CHECK (nature IN ('especes', 'mobile_money', 'banque', 'autre'))");

        $maintenant = now();
        DB::table('modes_paiement')->insert(array_map(fn (array $m) => $m + ['actif' => true, 'created_at' => $maintenant, 'updated_at' => $maintenant], [
            ['code' => 'especes', 'libelle' => 'Espèces', 'nature' => 'especes', 'reference_obligatoire' => false],
            ['code' => 'mtn_momo', 'libelle' => 'MTN Mobile Money', 'nature' => 'mobile_money', 'reference_obligatoire' => true],
            ['code' => 'orange_money', 'libelle' => 'Orange Money', 'nature' => 'mobile_money', 'reference_obligatoire' => true],
            ['code' => 'banque', 'libelle' => 'Virement ou chèque', 'nature' => 'banque', 'reference_obligatoire' => true],
            ['code' => 'autre', 'libelle' => 'Autre', 'nature' => 'autre', 'reference_obligatoire' => false],
        ]));

        Schema::create('compteurs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->string('cle', 30);
            $table->unsignedBigInteger('annee_scolaire_id');
            $table->unsignedInteger('valeur')->default(0);
            $table->timestamps();

            $table->foreign(['etablissement_id', 'annee_scolaire_id'], 'fk_compteurs_annee_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('annees_scolaires')->restrictOnDelete();
            $table->unique(['etablissement_id', 'cle', 'annee_scolaire_id'], 'uq_compteurs_ecole_cle_annee');
        });

        Schema::create('transactions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->unsignedBigInteger('annee_scolaire_id');
            $table->string('numero', 30);
            $table->string('type', 20);
            $table->string('sens', 10);
            $table->unsignedBigInteger('montant');
            $table->foreignId('mode_paiement_id')->constrained('modes_paiement')->restrictOnDelete();
            $table->string('reference_externe', 100)->nullable();
            $table->string('statut', 20)->default('validee');
            $table->string('cle_idempotence', 64)->nullable();
            $table->unsignedBigInteger('transaction_origine_id')->nullable();
            $table->foreignId('effectue_par')->nullable()->constrained('utilisateurs')->nullOnDelete();
            $table->timestamps();

            $table->foreign(['etablissement_id', 'annee_scolaire_id'], 'fk_transactions_annee_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('annees_scolaires')->restrictOnDelete();
            $table->unique(['etablissement_id', 'numero'], 'uq_transactions_numero');
            $table->unique(['etablissement_id', 'mode_paiement_id', 'reference_externe'], 'uq_transactions_reference');
            $table->unique(['etablissement_id', 'cle_idempotence'], 'uq_transactions_idempotence');
            $table->unique(['etablissement_id', 'id'], 'uq_transactions_etab_id');
            $table->index(['etablissement_id', 'created_at'], 'idx_transactions_ecole_date');
        });
        DB::statement("ALTER TABLE transactions
            ADD CONSTRAINT chk_transactions_type CHECK (type IN ('recette', 'depense', 'remboursement', 'ajustement', 'annulation')),
            ADD CONSTRAINT chk_transactions_sens CHECK (sens IN ('entree', 'sortie')),
            ADD CONSTRAINT chk_transactions_statut CHECK (statut IN ('en_attente', 'validee', 'annulee', 'echouee')),
            ADD CONSTRAINT chk_transactions_montant CHECK (montant > 0)");

        Schema::create('paiements', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('etablissement_id');
            $table->unsignedBigInteger('transaction_id')->unique();
            $table->unsignedBigInteger('inscription_id');
            $table->unsignedBigInteger('frais_scolaire_id');
            $table->unsignedBigInteger('montant');
            $table->string('payeur_nom', 120);
            $table->string('payeur_telephone', 20)->nullable();
            $table->timestamps();

            $table->foreign(['etablissement_id', 'transaction_id'], 'fk_paiements_transaction_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('transactions')->restrictOnDelete();
            $table->foreign(['etablissement_id', 'inscription_id'], 'fk_paiements_inscription_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('inscriptions')->restrictOnDelete();
            $table->foreign(['etablissement_id', 'frais_scolaire_id'], 'fk_paiements_frais_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('frais_scolaires')->restrictOnDelete();
            $table->unique(['etablissement_id', 'id'], 'uq_paiements_etab_id');
            $table->index(['inscription_id', 'frais_scolaire_id'], 'idx_paiements_inscription_frais');
        });
        DB::statement('ALTER TABLE paiements ADD CONSTRAINT chk_paiements_montant CHECK (montant > 0)');

        Schema::create('paiement_echeances', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('etablissement_id');
            $table->unsignedBigInteger('paiement_id');
            $table->unsignedTinyInteger('numero_tranche');
            $table->string('libelle', 60);
            $table->unsignedBigInteger('montant_affecte');

            $table->foreign(['etablissement_id', 'paiement_id'], 'fk_paiement_echeances_paiement_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('paiements')->restrictOnDelete();
            $table->unique(['paiement_id', 'numero_tranche'], 'uq_paiement_echeances_tranche');
        });
        DB::statement('ALTER TABLE paiement_echeances ADD CONSTRAINT chk_paiement_echeances_montant CHECK (montant_affecte > 0)');

        Schema::create('recus', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('etablissement_id');
            $table->unsignedBigInteger('paiement_id')->unique();
            $table->string('numero', 30);
            $table->string('statut', 20)->default('valide');
            $table->unsignedSmallInteger('nombre_reimpressions')->default(0);
            // Écart à l'audit : pas de fichier gardé (le PDF est refait depuis la
            // base, donc sans empreinte à vérifier) ; on note la 1re impression.
            $table->timestamp('imprime_le')->nullable();
            $table->timestamps();

            $table->foreign(['etablissement_id', 'paiement_id'], 'fk_recus_paiement_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('paiements')->restrictOnDelete();
            $table->unique(['etablissement_id', 'numero'], 'uq_recus_numero');
        });
        DB::statement("ALTER TABLE recus ADD CONSTRAINT chk_recus_statut CHECK (statut IN ('valide', 'annule'))");
    }

    public function down(): void
    {
        Schema::dropIfExists('recus');
        Schema::dropIfExists('paiement_echeances');
        Schema::dropIfExists('paiements');
        Schema::dropIfExists('transactions');
        Schema::dropIfExists('compteurs');
        Schema::dropIfExists('modes_paiement');
    }
};
