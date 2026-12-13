<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/*
 * Lot 4c — bulletins du trimestre (audit § 3.5 et § 4.4, décisions 033 et 082).
 *
 *  - bulletins : un bulletin par élève (inscription) et par trimestre, versionné.
 *    « brouillon » à la préparation (l'appréciation peut encore changer),
 *    « publie » à la publication (chiffres figés), « remplace » quand une
 *    nouvelle version est publiée. Au plus un brouillon et un publié à la fois.
 *  - bulletin_lignes : copie figée de chaque matière (notes des deux séquences,
 *    moyenne, rang, chiffres de la classe). Un bulletin publié ne change jamais.
 *
 * Liaisons par clés composites (etablissement_id, id) : jamais d'une école à l'autre.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('bulletins', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->unsignedBigInteger('inscription_id');
            $table->unsignedBigInteger('periode_id');
            $table->unsignedBigInteger('classe_id');
            $table->unsignedSmallInteger('version');
            $table->string('statut', 20)->default('brouillon');
            $table->decimal('moyenne_generale', 5, 2);
            $table->unsignedSmallInteger('rang');
            $table->boolean('ex_aequo')->default(false);
            $table->unsignedSmallInteger('effectif_classe');
            $table->decimal('moyenne_classe', 5, 2);
            $table->decimal('moyenne_premier', 5, 2);
            $table->decimal('moyenne_dernier', 5, 2);
            $table->decimal('taux_reussite', 5, 2);
            $table->decimal('total_coefficients', 6, 2);
            $table->decimal('moyenne_annuelle', 5, 2)->nullable();
            $table->unsignedSmallInteger('rang_annuel')->nullable();
            $table->unsignedBigInteger('modele_bulletin_id')->nullable();
            $table->string('appreciation', 255);
            $table->foreignId('appreciation_par')->nullable()->constrained('utilisateurs')->nullOnDelete();
            $table->string('decision', 30)->nullable();
            $table->string('fichier_chemin', 255)->nullable();
            $table->char('empreinte_sha256', 64)->nullable();
            $table->char('empreinte_calcul', 64);
            $table->foreignId('genere_par')->nullable()->constrained('utilisateurs')->nullOnDelete();
            $table->foreignId('publie_par')->nullable()->constrained('utilisateurs')->nullOnDelete();
            $table->dateTime('publie_at')->nullable();
            $table->unsignedBigInteger('remplace_par_id')->nullable();
            $table->timestamps();

            $table->foreign(['etablissement_id', 'inscription_id'], 'fk_bulletins_inscription_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('inscriptions')->restrictOnDelete();
            $table->foreign(['etablissement_id', 'periode_id'], 'fk_bulletins_periode_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('periodes_scolaires')->restrictOnDelete();
            $table->foreign(['etablissement_id', 'classe_id'], 'fk_bulletins_classe_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('classes')->restrictOnDelete();
            $table->foreign(['etablissement_id', 'modele_bulletin_id'], 'fk_bulletins_modele_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('modeles_bulletin')->restrictOnDelete();

            $table->unique(['inscription_id', 'periode_id', 'version'], 'uq_bulletins_version');
            $table->unique(['etablissement_id', 'id'], 'uq_bulletins_etab_id');
            $table->index(['etablissement_id', 'classe_id', 'periode_id', 'statut'], 'idx_bulletins_classe_periode');
        });

        DB::statement("ALTER TABLE bulletins
            ADD COLUMN marqueur_brouillon TINYINT GENERATED ALWAYS AS (IF(statut = 'brouillon', 1, NULL)) STORED,
            ADD COLUMN marqueur_publie TINYINT GENERATED ALWAYS AS (IF(statut = 'publie', 1, NULL)) STORED,
            ADD UNIQUE KEY uq_bulletins_un_brouillon (inscription_id, periode_id, marqueur_brouillon),
            ADD UNIQUE KEY uq_bulletins_un_publie (inscription_id, periode_id, marqueur_publie),
            ADD CONSTRAINT fk_bulletins_remplace_par FOREIGN KEY (etablissement_id, remplace_par_id)
                REFERENCES bulletins (etablissement_id, id) ON DELETE RESTRICT,
            ADD CONSTRAINT chk_bulletins_statut CHECK (statut IN ('brouillon', 'publie', 'remplace', 'annule')),
            ADD CONSTRAINT chk_bulletins_publie CHECK ((statut IN ('publie', 'remplace')) = (publie_at IS NOT NULL)),
            ADD CONSTRAINT chk_bulletins_moyennes CHECK (moyenne_generale BETWEEN 0 AND 20 AND moyenne_classe BETWEEN 0 AND 20),
            ADD CONSTRAINT chk_bulletins_rang CHECK (rang >= 1 AND rang <= effectif_classe)");

        Schema::create('bulletin_lignes', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->unsignedBigInteger('bulletin_id');
            $table->unsignedBigInteger('matiere_id');
            $table->string('matiere_nom', 100);
            $table->string('professeur_nom', 150)->nullable();
            $table->unsignedTinyInteger('groupe')->nullable();
            $table->unsignedSmallInteger('ordre');
            $table->decimal('coefficient', 4, 2);
            $table->json('notes_sequences');
            $table->decimal('moyenne', 5, 2);
            $table->decimal('total_pondere', 7, 2);
            $table->unsignedSmallInteger('rang_matiere');
            $table->decimal('moyenne_classe', 5, 2);
            $table->decimal('note_min', 5, 2);
            $table->decimal('note_max', 5, 2);
            $table->timestamps();

            // Un brouillon effacé (nouvelle préparation) emporte ses lignes.
            $table->foreign(['etablissement_id', 'bulletin_id'], 'fk_bulletin_lignes_bulletin_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('bulletins')->cascadeOnDelete();
            $table->foreign(['etablissement_id', 'matiere_id'], 'fk_bulletin_lignes_matiere_meme_ecole')
                ->references(['etablissement_id', 'id'])->on('matieres')->restrictOnDelete();
            $table->unique(['bulletin_id', 'matiere_id'], 'uq_bulletin_lignes_matiere');
        });

        DB::statement('ALTER TABLE bulletin_lignes
            ADD CONSTRAINT chk_bulletin_lignes_moyenne CHECK (moyenne BETWEEN 0 AND 20 AND note_min <= note_max)');
    }

    public function down(): void
    {
        Schema::dropIfExists('bulletin_lignes');
        Schema::dropIfExists('bulletins');
    }
};
