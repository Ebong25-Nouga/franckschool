<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;

class DatabaseSeeder extends Seeder
{
    /**
     * Catalogue indispensable à toutes les installations (permissions, rôles modèles),
     * puis données de démonstration seulement en local et pendant les tests.
     */
    public function run(): void
    {
        $this->call([PermissionsSeeder::class, RolesModelesSeeder::class]);

        if (DemoSeeder::estAutorise()) {
            $this->call(DemoSeeder::class);
        }
    }
}
