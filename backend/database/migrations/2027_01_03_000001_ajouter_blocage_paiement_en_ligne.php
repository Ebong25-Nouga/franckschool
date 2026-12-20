<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/*
 * Décision 099 : le propriétaire de Franck School peut mettre en pause le paiement
 * en ligne d'une école (ou de toutes) le jour où il travaille dessus.
 * Les clés de l'école restent enregistrées ; vide = pas de pause.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('parametres_etablissements', function (Blueprint $table) {
            $table->dateTime('nelsius_bloque_a')->nullable()->after('nelsius_secret_webhook');
        });
    }

    public function down(): void
    {
        Schema::table('parametres_etablissements', function (Blueprint $table) {
            $table->dropColumn('nelsius_bloque_a');
        });
    }
};
