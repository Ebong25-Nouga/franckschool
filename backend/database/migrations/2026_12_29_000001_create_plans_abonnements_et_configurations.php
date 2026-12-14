<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Lot 7a — formules de la plateforme et réglages communs (décisions 040 et 090).
 * Ce que chaque école paie à Franck School : pas de filtre d'école, seul le
 * Super Admin modifie. Les valeurs de départ sont posées par FormulesSeeder.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('plans_abonnements', function (Blueprint $table) {
            $table->id();
            $table->string('code', 30)->unique();
            $table->string('nom', 80)->unique();
            $table->unsignedBigInteger('prix_mensuel')->nullable(); // NULL = sur devis
            $table->unsignedBigInteger('base_interne_devis')->nullable(); // vue du seul Super Admin
            $table->unsignedInteger('personnes_min');
            $table->unsignedInteger('personnes_max')->nullable(); // NULL = sans limite
            $table->json('modules');
            $table->boolean('actif')->default(true);
            $table->unsignedTinyInteger('ordre')->default(0);
            $table->timestamps();
        });
        DB::statement('ALTER TABLE plans_abonnements ADD CONSTRAINT chk_plans_prix CHECK (prix_mensuel IS NOT NULL OR base_interne_devis IS NOT NULL)');
        DB::statement('ALTER TABLE plans_abonnements ADD CONSTRAINT chk_plans_tranche CHECK (personnes_max IS NULL OR personnes_max >= personnes_min)');

        Schema::create('configurations_plateforme', function (Blueprint $table) {
            $table->id();
            $table->string('cle', 80)->unique();
            $table->json('valeur');
            $table->string('rubrique', 30)->index();
            $table->string('type', 12);
            $table->boolean('sensible')->default(false);
            $table->string('description', 255)->nullable();
            $table->foreignId('modifie_par')->nullable()->constrained('utilisateurs')->nullOnDelete();
            $table->timestamps();
        });
        DB::statement("ALTER TABLE configurations_plateforme ADD CONSTRAINT chk_config_type CHECK (type IN ('texte','nombre','booleen','liste','image'))");
    }

    public function down(): void
    {
        Schema::dropIfExists('configurations_plateforme');
        Schema::dropIfExists('plans_abonnements');
    }
};
