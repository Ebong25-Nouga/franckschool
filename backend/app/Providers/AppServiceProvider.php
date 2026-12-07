<?php

namespace App\Providers;

use App\Domaines\Acces\Modeles\Permission;
use App\Domaines\Acces\Modeles\Role;
use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Socle\Ecole\EcoleCourante;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\Relation;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Nom stable enregistré dans les colonnes « *_type » des relations
     * polymorphiques (jetons Sanctum, notifications, journaux…), à la place
     * du nom complet de la classe PHP. Déplacer ou renommer une classe ne
     * rend donc plus les données illisibles : seule la valeur de droite change.
     *
     * Ces noms sont écrits en base : ne jamais modifier un nom existant.
     * Tout nouveau modèle doit être ajouté ici (un test le vérifie).
     */
    public const CORRESPONDANCE_MODELES = [
        'utilisateur' => Utilisateur::class,
        'etablissement' => Etablissement::class,
        'role' => Role::class,
        'permission' => Permission::class,
    ];

    public function register(): void
    {
        // Une école courante par demande (ou par tâche en file d'attente), jamais partagée.
        $this->app->scoped(EcoleCourante::class);
    }

    public function boot(): void
    {
        // En développement : erreur si un champ non autorisé est rempli en masse,
        // ou si une relation est chargée ligne par ligne sans le savoir.
        Model::shouldBeStrict(! $this->app->isProduction());

        // Tout modèle utilisé dans une relation polymorphique doit avoir un nom
        // stable : un modèle absent de la liste provoque une erreur immédiate.
        Relation::enforceMorphMap(self::CORRESPONDANCE_MODELES);
    }
}
