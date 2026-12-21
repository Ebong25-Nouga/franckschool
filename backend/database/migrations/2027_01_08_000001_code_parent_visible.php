<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Décision 106 : le code de 6 chiffres d'un parent est donné par le secrétariat et ne
 * change plus de lui-même. Il reste haché dans « password » (pour la connexion) et une
 * copie CHIFFRÉE (clé APP_KEY) permet au secrétariat de le revoir (« Voir le code »).
 * Les anciens comptes n'ont pas de copie : « Nouveau code » en crée une.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('utilisateurs', function (Blueprint $table) {
            $table->text('code_parent_chiffre')->nullable()->after('password');
        });
    }

    public function down(): void
    {
        Schema::table('utilisateurs', function (Blueprint $table) {
            $table->dropColumn('code_parent_chiffre');
        });
    }
};
