<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Envoi des notes en plusieurs fois (décision 083, partie 4).
 *
 *  - envoyee_at / envoyee_par : la note est envoyée à la secrétaire ; elle est
 *    alors bloquée pour l'enseignant (sauf relevé renvoyé « à corriger ») ;
 *  - zero_automatique : 0 mis par le serveur à la date de fin de saisie,
 *    pour un élève resté sans note.
 *
 * Les notes des relevés déjà soumis sont marquées envoyées à la date de la soumission.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('notes', function (Blueprint $table) {
            $table->timestamp('envoyee_at')->nullable()->after('appreciation');
            $table->foreignId('envoyee_par')->nullable()->after('envoyee_at')->constrained('utilisateurs')->nullOnDelete();
            $table->boolean('zero_automatique')->default(false)->after('envoyee_par');
        });

        DB::table('notes')
            ->join('evaluations', 'evaluations.id', '=', 'notes.evaluation_id')
            ->whereNotNull('evaluations.soumise_at')
            ->whereNull('notes.envoyee_at')
            ->update([
                'notes.envoyee_at' => DB::raw('evaluations.soumise_at'),
                'notes.envoyee_par' => DB::raw('evaluations.soumise_par'),
            ]);
    }

    public function down(): void
    {
        Schema::table('notes', function (Blueprint $table) {
            $table->dropConstrainedForeignId('envoyee_par');
            $table->dropColumn(['envoyee_at', 'zero_automatique']);
        });
    }
};
