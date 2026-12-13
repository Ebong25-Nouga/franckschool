<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/*
 * Bulletins des écoles (décision 081).
 *
 * Le Super Admin importe le bulletin d'UNE école (PDF, PNG ou JPG). Le
 * serveur lit les étiquettes (Nom, Classe, Matières, Moyenne, Rang…) et note
 * où écrire les données de chaque élève (colonne zones). Après « Valider »,
 * la secrétaire de cette école seulement reçoit ce bulletin.
 *
 * Exemple : Les Étoiles, version 1 importée le 20/12 → a_valider → valide.
 * Version 2 validée plus tard → la version 1 passe à « remplace » (gardée).
 * Une seule version « valide » par école, garantie par la base.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('modeles_bulletin', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->unsignedSmallInteger('version');
            $table->string('fichier_chemin', 255);
            $table->string('fichier_nom', 255);
            $table->string('fichier_type', 10);
            $table->unsignedInteger('fichier_taille');
            $table->string('fond_chemin', 255);
            $table->string('rendu_chemin', 255)->nullable();
            $table->unsignedSmallInteger('largeur');
            $table->unsignedSmallInteger('hauteur');
            $table->json('zones');
            $table->string('statut', 20);
            $table->foreignId('importe_par')->nullable()->constrained('utilisateurs')->nullOnDelete();
            $table->foreignId('valide_par')->nullable()->constrained('utilisateurs')->nullOnDelete();
            $table->timestamp('valide_at')->nullable();
            $table->timestamps();

            $table->unique(['etablissement_id', 'version'], 'uq_modele_bulletin_version');
            $table->unique(['etablissement_id', 'id'], 'uq_modeles_bulletin_etab_id');
        });

        DB::statement("ALTER TABLE modeles_bulletin
            ADD CONSTRAINT chk_modele_bulletin_statut CHECK (statut IN ('a_valider', 'lecture_incomplete', 'valide', 'remplace')),
            ADD CONSTRAINT chk_modele_bulletin_type CHECK (fichier_type IN ('pdf', 'png', 'jpg')),
            ADD CONSTRAINT chk_modele_bulletin_validation CHECK ((statut IN ('valide', 'remplace')) = (valide_at IS NOT NULL))");

        // Une seule version « valide » par école.
        DB::statement("ALTER TABLE modeles_bulletin
            ADD COLUMN marqueur_valide TINYINT GENERATED ALWAYS AS (IF(statut = 'valide', 1, NULL)) STORED,
            ADD UNIQUE KEY uq_modele_bulletin_valide (etablissement_id, marqueur_valide)");
    }

    public function down(): void
    {
        Schema::dropIfExists('modeles_bulletin');
    }
};
