<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/*
 * Lot 9a (décision 101) : connexion de l'administration centrale.
 *
 *  - journal_connexions : chaque essai de connexion (réussi ou non), pour toutes
 *    les personnes. L'e-mail tapé est gardé même s'il ne correspond à aucun compte.
 *  - validations_connexion : après le bon mot de passe du Super Admin, un e-mail
 *    « Est-ce bien vous ? » (lien de 10 minutes, une seule fois). On garde
 *    seulement l'empreinte du lien, jamais le lien lui-même.
 *    en_attente → validee (bon nombre) → utilisee (l'écran qui attendait entre),
 *    ou refusee (« Ce n'est pas moi » ou mauvais nombre), annulee, expiree.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('journal_connexions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('utilisateur_id')->nullable()->constrained('utilisateurs')->nullOnDelete();
            $table->foreignId('etablissement_id')->nullable()->constrained('etablissements')->nullOnDelete();
            $table->string('email', 190)->nullable();
            $table->string('ip', 45);
            $table->string('appareil', 255)->nullable();
            $table->string('resultat', 30); // reussie, echouee, validation_envoyee, validation_refusee
            $table->timestamp('created_at')->useCurrent();

            $table->index(['utilisateur_id', 'created_at']);
            $table->index(['ip', 'created_at']);
        });

        Schema::create('validations_connexion', function (Blueprint $table) {
            $table->id();
            $table->foreignId('utilisateur_id')->constrained('utilisateurs')->cascadeOnDelete();
            $table->char('jeton', 64)->unique(); // sha256 du lien envoyé par e-mail
            $table->unsignedTinyInteger('nombre');
            $table->json('choix');
            $table->string('ip', 45);
            $table->string('appareil', 255)->nullable();
            $table->string('statut', 20)->default('en_attente');
            $table->timestamp('expire_le');
            $table->timestamps();

            $table->index(['utilisateur_id', 'statut']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('validations_connexion');
        Schema::dropIfExists('journal_connexions');
    }
};
