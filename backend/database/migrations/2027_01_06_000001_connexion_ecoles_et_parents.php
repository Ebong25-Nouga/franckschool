<?php

use App\Domaines\Etablissement\NomCourt;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/*
 * Lot 9b à 9d (décisions 102 à 104) : connexion des écoles, du personnel et des parents.
 *
 *  - Lien des écoles avec un petit code : « etoiles » devient « etoiles-k7m ».
 *    Les écoles déjà créées reçoivent leur code ici (l'ancien lien ne marche plus).
 *  - utilisateurs.code_provisoire_expire_le : code à 6 chiffres donné au parent par le
 *    secrétariat, valable 7 jours ; tant qu'il est là, le parent doit choisir son code.
 *  - codes_connexion : code de 6 chiffres envoyé par e-mail au personnel après des
 *    essais ratés (10 minutes, 5 essais). Seule l'empreinte est gardée.
 *  - utilisateurs.statut « suspendu » : le Super Admin suspend un administrateur d'école
 *    (il est déconnecté partout ; rien n'est supprimé, la réactivation le rouvre).
 *  - reinitialisations_mot_de_passe : lien « mot de passe oublié » (60 minutes, une fois).
 *    Seule l'empreinte (sha256) du lien est gardée.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('utilisateurs', function (Blueprint $table) {
            $table->timestamp('code_provisoire_expire_le')->nullable()->after('mot_de_passe_change_le');
        });

        DB::statement('ALTER TABLE utilisateurs DROP CHECK chk_utilisateurs_statut');
        DB::statement("ALTER TABLE utilisateurs ADD CONSTRAINT chk_utilisateurs_statut CHECK (statut IN ('actif', 'desactive', 'en_attente', 'suspendu'))");

        Schema::create('codes_connexion', function (Blueprint $table) {
            $table->id();
            $table->foreignId('utilisateur_id')->constrained('utilisateurs')->cascadeOnDelete();
            $table->string('code_hash');
            $table->unsignedTinyInteger('essais')->default(0);
            $table->string('ip', 45);
            $table->timestamp('expire_le');
            $table->timestamp('utilise_le')->nullable();
            $table->timestamp('annule_le')->nullable();
            $table->timestamps();

            $table->index(['utilisateur_id', 'created_at']);
        });

        Schema::create('reinitialisations_mot_de_passe', function (Blueprint $table) {
            $table->id();
            $table->foreignId('utilisateur_id')->constrained('utilisateurs')->cascadeOnDelete();
            $table->char('jeton', 64)->unique();
            $table->string('ip', 45);
            $table->timestamp('expire_le');
            $table->timestamp('utilise_le')->nullable();
            $table->timestamp('annule_le')->nullable();
            $table->timestamps();

            $table->index(['utilisateur_id', 'created_at']);
        });

        foreach (DB::table('etablissements')->orderBy('id')->get(['id', 'slug']) as $ecole) {
            DB::table('etablissements')->where('id', $ecole->id)->update(['slug' => NomCourt::avecCodeLibre($ecole->slug)]);
        }
    }

    public function down(): void
    {
        Schema::dropIfExists('reinitialisations_mot_de_passe');
        Schema::dropIfExists('codes_connexion');
        DB::table('utilisateurs')->where('statut', 'suspendu')->update(['statut' => 'desactive']);
        DB::statement('ALTER TABLE utilisateurs DROP CHECK chk_utilisateurs_statut');
        DB::statement("ALTER TABLE utilisateurs ADD CONSTRAINT chk_utilisateurs_statut CHECK (statut IN ('actif', 'desactive', 'en_attente'))");
        Schema::table('utilisateurs', function (Blueprint $table) {
            $table->dropColumn('code_provisoire_expire_le');
        });
    }
};
