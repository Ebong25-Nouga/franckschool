<?php

namespace Database\Seeders;

use App\Domaines\Acces\Modeles\Permission;
use App\Domaines\Acces\Modeles\Role;
use App\Socle\Ecole\EcoleCourante;
use Illuminate\Database\Seeder;

/**
 * Rôles modèles de la plateforme, copiés dans chaque nouvelle école.
 * La secrétaire n'a aucun droit par défaut : l'administrateur coche ses droits
 * (permissions directes). Professeurs et parents accèdent à leurs classes et à
 * leurs enfants par des règles d'accès, pas par des permissions.
 */
class RolesModelesSeeder extends Seeder
{
    /**
     * Droits que l'administrateur n'a pas : il consulte et imprime les emplois
     * du temps, la secrétaire qui a le droit les crée (décision 036).
     */
    public const HORS_ADMINISTRATEUR = ['emplois'];

    public function run(EcoleCourante $ecole): void
    {
        $ecole->sansFiltre(function () {
            $roles = [
                'admin_etablissement' => ['Administrateur', 'Tous les droits de l\'école, sauf créer les emplois du temps.'],
                'secretaire' => ['Secrétaire', 'Droits cochés un par un par l\'administrateur.'],
                'professeur' => ['Professeur', 'Ses classes, ses appels et ses notes.'],
                'parent' => ['Parent', 'Les informations de ses enfants.'],
            ];

            foreach ($roles as $code => [$nom, $description]) {
                $role = Role::modeles()->firstOrNew(['code' => $code]);
                $role->fill(['nom' => $nom, 'description' => $description, 'est_systeme' => true])->save();

                if ($code === 'admin_etablissement') {
                    $role->permissions()->sync(Permission::where('portee', 'etablissement')
                        ->whereNotIn('code', self::HORS_ADMINISTRATEUR)->pluck('id'));
                }
            }
        });
    }
}
