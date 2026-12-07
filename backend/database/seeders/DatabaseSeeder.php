<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;

class DatabaseSeeder extends Seeder
{
    /** Catalogue commun à toutes les installations, puis données d'essai hors production. */
    public function run(): void
    {
        $this->call([PermissionsSeeder::class, RolesModelesSeeder::class]);

        if (! app()->isProduction()) {
            $this->call(DemoSeeder::class);
        }
    }
}
