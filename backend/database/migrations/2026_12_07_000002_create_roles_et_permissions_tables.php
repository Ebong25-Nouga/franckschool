<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Rôles et permissions (audit BD § 3.2 et § 4.1).
 * Droits effectifs d'un utilisateur dans une école = permissions de ses rôles
 * dans cette école + permissions qui lui sont données directement.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('permissions', function (Blueprint $table) {
            $table->id();
            $table->string('code', 100)->unique();
            $table->string('module', 50)->index();
            $table->string('libelle', 150);
            $table->string('portee', 20);
            $table->timestamps();
        });

        DB::statement("ALTER TABLE permissions ADD CONSTRAINT chk_permissions_portee CHECK (portee IN ('plateforme', 'etablissement'))");

        // etablissement_id NULL = rôle modèle de la plateforme, copié dans chaque nouvelle école.
        Schema::create('roles', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->nullable()->constrained('etablissements')->restrictOnDelete();
            $table->string('code', 50);
            $table->string('nom', 100);
            $table->text('description')->nullable();
            $table->boolean('est_systeme')->default(false);
            $table->timestamps();

            // Cible des clés étrangères composites : un rôle ne peut être attribué
            // que dans sa propre école (audit § 3.1).
            $table->unique(['etablissement_id', 'id'], 'uq_roles_etab_id');
        });

        // MySQL accepte plusieurs NULL dans un index unique : la colonne générée
        // remplace NULL par 0 pour que le code d'un rôle modèle soit lui aussi unique.
        DB::statement('ALTER TABLE roles ADD COLUMN etablissement_cle BIGINT UNSIGNED GENERATED ALWAYS AS (IFNULL(etablissement_id, 0)) STORED AFTER etablissement_id');
        DB::statement('ALTER TABLE roles ADD UNIQUE KEY uq_roles_etab_code (etablissement_cle, code)');

        Schema::create('role_permissions', function (Blueprint $table) {
            $table->foreignId('role_id')->constrained('roles')->cascadeOnDelete();
            $table->foreignId('permission_id')->constrained('permissions')->cascadeOnDelete();
            $table->primary(['role_id', 'permission_id']);
        });

        Schema::create('utilisateur_roles', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->foreignId('utilisateur_id')->constrained('utilisateurs')->cascadeOnDelete();
            $table->unsignedBigInteger('role_id');
            $table->foreignId('attribue_par')->nullable()->constrained('utilisateurs')->nullOnDelete();
            $table->timestamps();

            $table->unique(['etablissement_id', 'utilisateur_id', 'role_id'], 'uq_util_roles');
            $table->foreign(['etablissement_id', 'role_id'], 'fk_util_roles_role_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('roles')->cascadeOnDelete();
        });

        Schema::create('utilisateur_permissions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->foreignId('utilisateur_id')->constrained('utilisateurs')->cascadeOnDelete();
            $table->foreignId('permission_id')->constrained('permissions')->cascadeOnDelete();
            $table->foreignId('attribue_par')->nullable()->constrained('utilisateurs')->nullOnDelete();
            $table->timestamps();

            $table->unique(['etablissement_id', 'utilisateur_id', 'permission_id'], 'uq_util_permissions');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('utilisateur_permissions');
        Schema::dropIfExists('utilisateur_roles');
        Schema::dropIfExists('role_permissions');
        Schema::dropIfExists('roles');
        Schema::dropIfExists('permissions');
    }
};
