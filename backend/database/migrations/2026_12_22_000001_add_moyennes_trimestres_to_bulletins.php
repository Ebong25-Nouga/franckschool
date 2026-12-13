<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/*
 * Lot 4c, étape 4 : le bulletin du 3e trimestre garde les trois moyennes de
 * l'année (T1, T2, T3), telles qu'elles étaient à la préparation.
 * Exemple : [12.5, 13, 14] ; null pour un trimestre sans bulletin publié.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('bulletins', function (Blueprint $table) {
            $table->json('moyennes_trimestres')->nullable()->after('rang_annuel');
        });
    }

    public function down(): void
    {
        Schema::table('bulletins', function (Blueprint $table) {
            $table->dropColumn('moyennes_trimestres');
        });
    }
};
