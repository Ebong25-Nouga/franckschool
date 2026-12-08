<?php

namespace App\Domaines\Etablissement\Actions;

use App\Domaines\Acces\Modeles\Role;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Domaines\Structure\Modeles\ParametresEtablissement;
use App\Socle\Ecole\EcoleCourante;
use Illuminate\Support\Facades\DB;

/**
 * Crée une école, ses paramètres par défaut (note sur 20, seuil 10), et lui copie les rôles modèles de la plateforme, avec leurs permissions.
 * Tout est enregistré, ou rien.
 */
class CreerEtablissement
{
    public function __construct(private EcoleCourante $ecole) {}

    /** @param  array<string, mixed>  $donnees */
    public function executer(array $donnees): Etablissement
    {
        return DB::transaction(function () use ($donnees) {
            $etablissement = Etablissement::create($donnees);

            $modeles = Role::modeles()->with('permissions')->get();

            $this->ecole->dans($etablissement->id, function () use ($modeles) {
                ParametresEtablissement::create([]);

                foreach ($modeles as $modele) {
                    $role = Role::create($modele->only(['code', 'nom', 'description', 'est_systeme']));
                    $role->permissions()->sync($modele->permissions->modelKeys());
                }
            });

            return $etablissement;
        });
    }
}
