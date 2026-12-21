<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Lot 10e (décision 109) : le bulletin officiel publié suit la langue du
 * lecteur. On garde un fichier figé PAR LANGUE, chacun avec sa propre
 * empreinte. Les colonnes d'origine (`fichier_chemin`, `empreinte_sha256`)
 * restent la version française ; on ajoute la version anglaise.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('bulletins', function (Blueprint $table) {
            $table->string('fichier_chemin_en', 255)->nullable()->after('empreinte_sha256');
            $table->char('empreinte_sha256_en', 64)->nullable()->after('fichier_chemin_en');
        });
    }

    public function down(): void
    {
        Schema::table('bulletins', function (Blueprint $table) {
            $table->dropColumn(['fichier_chemin_en', 'empreinte_sha256_en']);
        });
    }
};
