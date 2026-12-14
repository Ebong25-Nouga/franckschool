<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Montants figés au moment de l'encaissement (décision 085) : le prix de
 * l'année et le reste juste après ce paiement. Le reçu réimprimé plus tard
 * montre toujours ces chiffres, même si l'école change le prix ensuite.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('paiements', function (Blueprint $table) {
            $table->unsignedInteger('total_du')->nullable()->after('montant');
            $table->unsignedInteger('reste_apres')->nullable()->after('total_du');
        });
    }

    public function down(): void
    {
        Schema::table('paiements', function (Blueprint $table) {
            $table->dropColumn(['total_du', 'reste_apres']);
        });
    }
};
