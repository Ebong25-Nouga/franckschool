<?php

namespace Database\Seeders;

use App\Domaines\Acces\Actions\AjouterMembre;
use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Etablissement\Actions\CreerEtablissement;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Socle\Ecole\EcoleCourante;
use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;

/**
 * Données d'essai : la même école et les mêmes comptes que la démo React
 * (frontend/src/auth.tsx). Mot de passe de tous les comptes : « motdepasse ».
 * Jamais lancé en production.
 */
class DemoSeeder extends Seeder
{
    public function run(EcoleCourante $ecole, CreerEtablissement $creer, AjouterMembre $ajouter): void
    {
        $super = $this->compte('Ebong', 'Franck', 'super@franckschool.cm');
        $super->forceFill(['est_super_admin' => true])->save();

        $etoiles = Etablissement::where('code', 'CBE-YDE')->first() ?? $creer->executer([
            'code' => 'CBE-YDE',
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
            $nadine = Utilisateur::where('email', 'secretaire@etoiles.cm')->firstOrFail();
            $droits = DB::table('permissions')
                ->whereIn('code', collect(PermissionsSeeder::SECRETAIRE)->flatMap(fn ($d) => array_keys($d))->reject(fn ($c) => $c === 'supprimer'))
                ->pluck('id');

            foreach ($droits as $permissionId) {
                DB::table('utilisateur_permissions')->insertOrIgnore([
                    'etablissement_id' => $etoiles->id,
                    'utilisateur_id' => $nadine->id,
                    'permission_id' => $permissionId,
                    'attribue_par' => $super->id,
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);
            }
        });
    }

    private function compte(string $nom, string $prenom, string $email): Utilisateur
    {
        return Utilisateur::firstOrCreate(['email' => $email], [
            'nom' => $nom,
            'prenom' => $prenom,
            'password' => 'motdepasse',
            'statut' => 'actif',
        ]);
    }
}
