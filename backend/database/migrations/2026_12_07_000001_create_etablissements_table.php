<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Les écoles clientes (audit BD § 4.1 « etablissements » et « etablissement_utilisateurs »).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('etablissements', function (Blueprint $table) {
            $table->id();
            $table->string('code', 20)->unique();
            $table->string('nom', 150);
            $table->string('sigle', 30)->nullable();
            $table->string('type', 30);
            $table->string('sous_systeme', 20);
            $table->string('adresse')->nullable();
            $table->string('ville', 100)->nullable();
            $table->string('region', 100)->nullable();
            $table->string('telephone', 20)->nullable();
            $table->string('email', 150)->nullable();
            $table->string('logo_chemin')->nullable();
            $table->char('couleur_principale', 7)->default('#1E3A8A');
            $table->string('statut', 20)->default('actif')->index();
            $table->timestamps();
            $table->softDeletes();
        });

        DB::statement("ALTER TABLE etablissements ADD CONSTRAINT chk_etablissements_type CHECK (type IN ('maternelle', 'primaire', 'secondaire_general', 'secondaire_technique', 'complexe'))");
        DB::statement("ALTER TABLE etablissements ADD CONSTRAINT chk_etablissements_sous_systeme CHECK (sous_systeme IN ('francophone', 'anglophone', 'bilingue'))");
        DB::statement("ALTER TABLE etablissements ADD CONSTRAINT chk_etablissements_statut CHECK (statut IN ('actif', 'suspendu', 'archive'))");

        // Une personne peut travailler dans plusieurs écoles, et être à la fois
        // professeur et parent dans la même école.
        Schema::create('etablissement_utilisateurs', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->foreignId('utilisateur_id')->constrained('utilisateurs')->restrictOnDelete();
            $table->string('type_compte', 20);
            $table->string('statut', 20)->default('actif');
            $table->date('date_debut')->nullable();
            $table->date('date_fin')->nullable();
            $table->foreignId('cree_par')->nullable()->constrained('utilisateurs')->nullOnDelete();
            $table->timestamps();

            $table->unique(['etablissement_id', 'utilisateur_id', 'type_compte'], 'uq_etab_util_type');
            $table->index(['utilisateur_id', 'statut']);
        });

        DB::statement("ALTER TABLE etablissement_utilisateurs ADD CONSTRAINT chk_etab_util_type CHECK (type_compte IN ('administrateur', 'secretaire', 'professeur', 'parent'))");
        DB::statement("ALTER TABLE etablissement_utilisateurs ADD CONSTRAINT chk_etab_util_statut CHECK (statut IN ('actif', 'desactive'))");
    }

    public function down(): void
    {
        Schema::dropIfExists('etablissement_utilisateurs');
        Schema::dropIfExists('etablissements');
    }
};
