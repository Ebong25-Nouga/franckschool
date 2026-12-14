<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;

class DatabaseSeeder extends Seeder
{
    /**
     * Catalogue indispensable à toutes les installations (permissions, rôles modèles, niveaux et séries, formules),
     * puis données de démonstration seulement en local et pendant les tests.
     */
    public function run(): void
    {
        $this->call([PermissionsSeeder::class, RolesModelesSeeder::class, NiveauxEtSeriesSeeder::class, FormulesSeeder::class]);

        if (DemoSeeder::estAutorise()) {
            $this->call(DemoSeeder::class);
        }
    }
}
