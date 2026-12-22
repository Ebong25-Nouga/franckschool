<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/*
 * Assistant IA (décision 112).
 *
 *  - ia_acces : une ligne par école, réglée par le Super Admin
 *    (« Collège Les Étoiles : oui, 15 demandes par jour »).
 *  - ia_demandes : une ligne par demande, pour compter. Jamais le texte de la
 *    question, ni un nom, ni la photo : seulement qui, quand et quel genre.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('ia_acces', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->unique('uq_ia_acces_ecole')->constrained('etablissements')->restrictOnDelete();
            $table->boolean('actif')->default(false);
            $table->unsignedSmallInteger('quota')->default(15);
            $table->enum('periode', ['jour', 'semaine'])->default('jour');
            $table->foreignId('modifie_par')->nullable()->constrained('utilisateurs')->nullOnDelete();
            $table->timestamps();
        });

        Schema::create('ia_demandes', function (Blueprint $table) {
            $table->id();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->foreignId('utilisateur_id')->constrained('utilisateurs')->restrictOnDelete();
            $table->enum('genre', ['question', 'fiche']);
            $table->enum('statut', ['en_cours', 'reussie', 'echouee'])->default('en_cours');
            $table->string('modele', 60);
            $table->unsignedInteger('jetons_entree')->default(0);
            $table->unsignedInteger('jetons_sortie')->default(0);
            // Fiche papier : quand la secrétaire a relu et validé, et combien d'élèves.
            $table->timestamp('validee_le')->nullable();
            $table->unsignedSmallInteger('eleves_enregistres')->nullable();
            $table->timestamps();

            $table->index(['etablissement_id', 'created_at'], 'idx_ia_demandes_date');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('ia_demandes');
        Schema::dropIfExists('ia_acces');
    }
};
