<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/*
 * Étape 1d — emplois du temps (audit § 4.2 « emplois_temps », décisions 036,
 * 037, 058, 066 et 069). Un cours = une matière d'une classe, un jour, une
 * heure de début et de fin. L'enseignant n'est pas recopié : c'est celui qui
 * assure la matière (professeur_matieres), ainsi un remplacement met tout
 * l'emploi du temps à jour. La salle est celle de la classe (décision 066).
 * Les chevauchements se vérifient dans l'application (MySQL ne sait pas
 * interdire deux plages horaires qui se croisent).
 */
return new class extends Migration
{
    public function up(): void
    {
        // Permet de garantir, en base, que la matière d'un cours est bien une
        // matière de sa classe.
        Schema::table('matieres', function (Blueprint $table) {
            $table->unique(['etablissement_id', 'classe_id', 'id'], 'uq_matieres_etab_classe_id');
        });

        Schema::create('emplois_temps', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->unsignedBigInteger('classe_id');
            $table->unsignedBigInteger('matiere_id');
            $table->unsignedTinyInteger('jour_semaine');
            $table->time('heure_debut');
            $table->time('heure_fin');
            $table->dateTime('modifie_le')->nullable();
            $table->string('changement', 255)->nullable();
            $table->timestamps();
            $table->softDeletes();

            $table->foreign(['etablissement_id', 'classe_id'], 'fk_emplois_classe_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('classes')->restrictOnDelete();
            $table->foreign(['etablissement_id', 'classe_id', 'matiere_id'], 'fk_emplois_matiere_de_la_classe')
                ->references(['etablissement_id', 'classe_id', 'id'])->on('matieres')->restrictOnDelete();
            $table->index(['etablissement_id', 'classe_id', 'jour_semaine'], 'idx_emplois_classe_jour');
            $table->unique(['etablissement_id', 'id'], 'uq_emplois_etab_id');
        });

        DB::statement("ALTER TABLE emplois_temps
            ADD CONSTRAINT chk_emplois_jour CHECK (jour_semaine BETWEEN 1 AND 6),
            ADD CONSTRAINT chk_emplois_heures CHECK (heure_fin > heure_debut AND heure_debut >= '06:00:00' AND heure_fin <= '20:00:00')");
    }

    public function down(): void
    {
        Schema::dropIfExists('emplois_temps');

        // MySQL a pris ce nouvel index pour la clé fk_matieres_classe_meme_ecole
        // (et retiré l'index automatique) : on remet celui d'origine d'abord.
        if (! Schema::hasIndex('matieres', 'fk_matieres_classe_meme_ecole')) {
            Schema::table('matieres', function (Blueprint $table) {
                $table->index(['etablissement_id', 'classe_id'], 'fk_matieres_classe_meme_ecole');
            });
        }
        Schema::table('matieres', function (Blueprint $table) {
            $table->dropUnique('uq_matieres_etab_classe_id');
        });
    }
};
