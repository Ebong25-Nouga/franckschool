<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Comptes de connexion (audit BD § 4.1 « utilisateurs », § 4.9 et § 4.12 « sessions »).
 * Un utilisateur n'appartient à aucune école en particulier : son lien avec une ou
 * plusieurs écoles passe par etablissement_utilisateurs.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('utilisateurs', function (Blueprint $table) {
            $table->id();
            $table->string('nom', 100);
            $table->string('prenom', 100);
            $table->string('email', 150)->nullable()->unique();
            $table->string('telephone', 20)->nullable()->unique();
            $table->string('password');
            $table->boolean('est_super_admin')->default(false);
            $table->string('statut', 20)->default('actif')->index();
            $table->string('photo_chemin')->nullable();
            $table->timestamp('derniere_connexion_at')->nullable();
            $table->timestamp('email_verified_at')->nullable();
            $table->rememberToken();
            $table->timestamp('mot_de_passe_change_le')->nullable();
            $table->text('two_factor_secret')->nullable();
            $table->text('two_factor_recovery_codes')->nullable();
            $table->timestamp('two_factor_confirmed_at')->nullable();
            $table->string('two_factor_application', 40)->nullable();
            $table->string('telephone_secours', 20)->nullable();
            $table->timestamp('bloque_jusqu_au')->nullable();
            $table->timestamps();
            $table->softDeletes();
        });

        // Au moins un moyen de connexion : e-mail ou téléphone.
        DB::statement('ALTER TABLE utilisateurs ADD CONSTRAINT chk_utilisateurs_identifiant CHECK (email IS NOT NULL OR telephone IS NOT NULL)');
        DB::statement("ALTER TABLE utilisateurs ADD CONSTRAINT chk_utilisateurs_statut CHECK (statut IN ('actif', 'desactive'))");

        Schema::create('password_reset_tokens', function (Blueprint $table) {
            $table->string('email')->primary();
            $table->string('token');
            $table->timestamp('created_at')->nullable();
        });

        Schema::create('sessions', function (Blueprint $table) {
            $table->string('id')->primary();
            $table->foreignId('user_id')->nullable()->index()->constrained('utilisateurs')->cascadeOnDelete();
            $table->string('ip_address', 45)->nullable();
            $table->text('user_agent')->nullable();
            $table->longText('payload');
            $table->integer('last_activity')->index();
            $table->string('appareil', 80)->nullable();
            $table->string('lieu', 80)->nullable();
            $table->dateTime('debut_le')->nullable();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('sessions');
        Schema::dropIfExists('password_reset_tokens');
        Schema::dropIfExists('utilisateurs');
    }
};
