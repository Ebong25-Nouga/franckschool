<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Lot 10 (décision 097) : la langue choisie par chaque personne (« fr » ou « en »),
 * gardée dans son compte. Elle sert aussi aux e-mails et notifications qu'elle reçoit.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('utilisateurs', function (Blueprint $table) {
            $table->char('langue', 2)->default('fr')->after('statut');
        });
    }

    public function down(): void
    {
        Schema::table('utilisateurs', function (Blueprint $table) {
            $table->dropColumn('langue');
        });
    }
};
