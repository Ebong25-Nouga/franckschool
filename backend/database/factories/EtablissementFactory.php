<?php

namespace Database\Factories;

use App\Domaines\Etablissement\Modeles\Etablissement;
use Illuminate\Database\Eloquent\Factories\Factory;

/** @extends Factory<Etablissement> */
class EtablissementFactory extends Factory
{
    protected $model = Etablissement::class;

    public function definition(): array
    {
        return [
            'code' => strtoupper(fake()->unique()->bothify('???-###')),
            'nom' => 'Collège '.fake()->lastName(),
            'type' => 'secondaire_general',
            'sous_systeme' => 'bilingue',
            'ville' => 'Yaoundé',
            'region' => 'Centre',
            'statut' => 'actif',
        ];
    }
}
