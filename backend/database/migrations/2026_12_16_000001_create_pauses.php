<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/*
 * Pauses de l'école (décision 073) : la même pour toutes les classes d'un
 * établissement, réglée par la secrétaire dans l'espace Emplois du temps.
 * Exemple : lundi 10:15 – 10:30 « Récréation ». Aucun cours ne peut y être
 * placé. Les deux pauses d'un même jour ne se chevauchent pas (vérifié par
 * l'application, sous verrou de l'école).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('pauses', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->unsignedTinyInteger('jour_semaine');
            $table->time('heure_debut');
            $table->time('heure_fin');
            $table->string('libelle', 50)->default('Pause');
            $table->timestamps();

            $table->unique(['etablissement_id', 'jour_semaine', 'heure_debut'], 'uq_pauses_ecole_jour_debut');
        });

        DB::statement("ALTER TABLE pauses
            ADD CONSTRAINT chk_pauses_jour CHECK (jour_semaine BETWEEN 1 AND 6),
            ADD CONSTRAINT chk_pauses_heures CHECK (heure_fin > heure_debut AND heure_debut >= '06:00:00' AND heure_fin <= '20:00:00')");
    }

    public function down(): void
    {
        Schema::dropIfExists('pauses');
    }
};
