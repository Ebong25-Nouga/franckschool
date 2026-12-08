<?php

namespace Database\Seeders;

use App\Domaines\Acces\Actions\AjouterMembre;
use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Etablissement\Actions\CreerEtablissement;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Socle\Ecole\EcoleCourante;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;
use RuntimeException;

/**
 * Données d'essai : la même école et les mêmes comptes que la démo React
 * (frontend/src/auth.tsx). Mot de passe de tous les comptes : « motdepasse ».
 *
 * Ces comptes, dont un Super Admin, ont un mot de passe connu : ils ne sont créés
 * que sur un poste de travail (local) ou pendant les tests (testing). Partout
 * ailleurs (staging, production, ou tout autre nom), ils sont refusés, même si
 * ce seeder est lancé directement avec « db:seed --class=DemoSeeder ».
 */
class DemoSeeder extends Seeder
{
    /** Seuls environnements où les comptes de démonstration peuvent exister. */
    public const ENVIRONNEMENTS_AUTORISES = ['local', 'testing'];

    public static function estAutorise(): bool
    {
        return app()->environment(self::ENVIRONNEMENTS_AUTORISES);
    }

    public function run(EcoleCourante $ecole, CreerEtablissement $creer, AjouterMembre $ajouter): void
    {
        if (! self::estAutorise()) {
            throw new RuntimeException(sprintf(
                'Données de démonstration refusées dans l\'environnement « %s » : autorisées seulement en %s.',
                app()->environment(),
                implode(' et ', self::ENVIRONNEMENTS_AUTORISES),
            ));
        }

        $super = Utilisateur::whereNull('etablissement_id')->where('email', 'super@franckschool.cm')->first()
            ?? Utilisateur::make(['nom' => 'Ebong', 'prenom' => 'Franck', 'email' => 'super@franckschool.cm', 'password' => 'motdepasse', 'statut' => 'actif'])
                ->forceFill(['est_super_admin' => true]);
        $super->save();

        $etoiles = Etablissement::where('code', 'CBE-YDE')->first() ?? $creer->executer([
            'code' => 'CBE-YDE',
            // Même lien que la démo React : franckschool.cm/etoiles
            'slug' => 'etoiles',
            'nom' => 'Collège Bilingue Les Étoiles',
            'sigle' => 'Les Étoiles',
            'type' => 'secondaire_general',
            'sous_systeme' => 'bilingue',
            'ville' => 'Yaoundé',
            'region' => 'Centre',
            'couleur_principale' => '#1C32A5',
        ]);

        $comptes = [
            ['Manga', 'Jean-Pierre', 'admin@etoiles.cm', 'administrateur'],
            ['Ekotto', 'Nadine', 'secretaire@etoiles.cm', 'secretaire'],
            ['ESSOMBA', 'Paul', 'prof@etoiles.cm', 'professeur'],
            ['FOTSO', 'Alain', 'prof.fotso@etoiles.cm', 'professeur'],
            ['Mbarga', 'Odile', 'parent@etoiles.cm', 'parent'],
        ];

        $ecole->dans($etoiles->id, function () use ($comptes, $ajouter, $super, $etoiles) {
            foreach ($comptes as [$nom, $prenom, $email, $type]) {
                $ajouter->executer($this->compte($nom, $prenom, $email), $type, $super);
            }

            // Comme dans la démo : tous les droits de secrétaire sauf « Supprimer ».
            $nadine = Utilisateur::where('etablissement_id', $etoiles->id)->where('email', 'secretaire@etoiles.cm')->firstOrFail();
            $droits = DB::table('permissions')
                ->whereIn('code', collect(PermissionsSeeder::SECRETAIRE)->flatMap(fn ($d) => array_keys($d))->reject(fn ($c) => $c === 'supprimer'))
                ->pluck('id');

            // Seuls les droits qui manquent sont ajoutés (relancer le seeder ne crée pas
            // de doublon), en une seule insertion normale : une erreur remonte.
            $dejaDonnes = DB::table('utilisateur_permissions')
                ->where('etablissement_id', $etoiles->id)
                ->where('utilisateur_id', $nadine->id)
                ->pluck('permission_id');

            $maintenant = now();
            $manquants = $droits->diff($dejaDonnes)->map(fn (int $permissionId) => [
                'etablissement_id' => $etoiles->id,
                'utilisateur_id' => $nadine->id,
                'permission_id' => $permissionId,
                'attribue_par' => $super->id,
                'created_at' => $maintenant,
                'updated_at' => $maintenant,
            ]);

            if ($manquants->isNotEmpty()) {
                DB::table('utilisateur_permissions')->insert($manquants->values()->all());
            }
        });
    }

    private function compte(string $nom, string $prenom, string $email): Utilisateur
    {
        // Un compte par école (décision 066) : on cherche dans l'école courante seulement.
        return Utilisateur::firstOrCreate(['etablissement_id' => app(EcoleCourante::class)->id(), 'email' => $email], [
            'nom' => $nom,
            'prenom' => $prenom,
            'password' => 'motdepasse',
            'statut' => 'actif',
        ]);
    }
}
