<?php

use App\Domaines\Etablissement\Actions\CreerEtablissement;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Socle\Ecole\EcoleCourante;
use Database\Seeders\PermissionsSeeder;
use Database\Seeders\RolesModelesSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/*
 * Tous les tests tournent sur une vraie base MySQL (franckschool_test) :
 * clés composites, contraintes CHECK et colonnes générées sont vérifiées par MySQL.
 */
pest()->extend(TestCase::class)
    ->use(RefreshDatabase::class)
    ->in('Feature');

/** Catalogue des permissions et rôles modèles, comme sur une vraie installation. */
function preparerCatalogue(): void
{
    test()->seed([PermissionsSeeder::class, RolesModelesSeeder::class]);
}

/** Crée une école complète (avec ses rôles copiés des modèles). */
function creerEcole(array $donnees = []): Etablissement
{
    return app(CreerEtablissement::class)->executer(Etablissement::factory()->raw($donnees));
}

function ecole(): EcoleCourante
{
    return app(EcoleCourante::class);
}
