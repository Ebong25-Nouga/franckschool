<?php

namespace App\Socle\Ecole;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Scope;

/**
 * Ajoute « WHERE etablissement_id = école courante » à chaque requête (audit § 3.1).
 */
class FiltreEcole implements Scope
{
    public function apply(Builder $builder, Model $model): void
    {
        $ecole = app(EcoleCourante::class);

        if ($ecole->filtreLeve()) {
            return;
        }

        $colonne = $model->qualifyColumn('etablissement_id');

        if (! $ecole->estFixee()) {
            $builder->whereRaw('1 = 0');

            return;
        }

        $builder->where($colonne, $ecole->id());
    }
}
