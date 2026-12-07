<?php

namespace App\Providers;

use App\Socle\Ecole\EcoleCourante;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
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
    }
}
