<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Décision 083, partie 2 : les dates de saisie des notes.
 *
 * L'administration choisit, trimestre par trimestre :
 *  - « sequence »  : des dates pour chaque séquence (ex. Séquence 1 du 20/10 au 20/11) ;
 *  - « trimestre » : une seule période pour tout le trimestre (ex. du 01/09 au 15/12).
 * Le choix est noté sur la ligne du trimestre (saisie_par) ; les dates sont sur
 * le trimestre ou sur chaque séquence. Pas de dates : la saisie suit seulement
 * le statut de la séquence, comme avant.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('periodes_scolaires', function (Blueprint $table) {
            $table->string('saisie_par', 10)->nullable()->after('statut');
            $table->date('saisie_debut')->nullable()->after('saisie_par');
            $table->date('saisie_fin')->nullable()->after('saisie_debut');
        });

        DB::statement("ALTER TABLE periodes_scolaires
            ADD CONSTRAINT chk_periodes_saisie_par CHECK (saisie_par IS NULL OR (type = 'trimestre' AND saisie_par IN ('sequence', 'trimestre'))),
            ADD CONSTRAINT chk_periodes_saisie_dates CHECK (
                (saisie_debut IS NULL AND saisie_fin IS NULL)
                OR (saisie_debut IS NOT NULL AND saisie_fin IS NOT NULL AND saisie_debut <= saisie_fin))");
    }

    public function down(): void
    {
        DB::statement('ALTER TABLE periodes_scolaires DROP CHECK chk_periodes_saisie_par, DROP CHECK chk_periodes_saisie_dates');

        Schema::table('periodes_scolaires', function (Blueprint $table) {
            $table->dropColumn(['saisie_par', 'saisie_debut', 'saisie_fin']);
        });
    }
};
