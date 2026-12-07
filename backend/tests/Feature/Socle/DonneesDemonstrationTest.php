<?php

use App\Domaines\Acces\Modeles\Role;
use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Etablissement\Modeles\Etablissement;
use Database\Seeders\DatabaseSeeder;
use Database\Seeders\DemoSeeder;
use Database\Seeders\PermissionsSeeder;
use Illuminate\Support\Facades\DB;

/*
 * Les comptes de démonstration ont un mot de passe connu (« motdepasse »), dont un
 * Super Admin : ils ne doivent exister qu'en local et pendant les tests
 * (audit technique, constat R2).
 */

const COMPTES_DEMO = [
    'super@franckschool.cm',
    'admin@etoiles.cm',
    'secretaire@etoiles.cm',
    'prof@etoiles.cm',
    'prof.fotso@etoiles.cm',
    'parent@etoiles.cm',
];

function dansEnvironnement(string $environnement): void
{
    app()['env'] = $environnement;

    expect(app()->environment())->toBe($environnement);
}

/** Le catalogue sans lequel Franck School ne fonctionne pas : permissions et rôles modèles. */
function catalogueComplet(): void
{
    $attendues = collect(PermissionsSeeder::SECRETAIRE)->flatten()->count() + count(PermissionsSeeder::ADMINISTRATEUR);

    expect(DB::table('permissions')->count())->toBe($attendues)
        ->and(Role::modeles()->orderBy('code')->pluck('code')->all())
        ->toBe(['admin_etablissement', 'parent', 'professeur', 'secretaire']);
}

/**
 * Lance la vraie commande « php artisan db:seed --force », comme sur un serveur.
 * Sans --force, Laravel demande une confirmation en production et ne lance rien.
 */
function remplirLaBase(?string $classe = null): void
{
    test()->artisan('db:seed', array_filter(['--class' => $classe, '--force' => true]))->run();
}

function aucuneDonneeDemo(): void
{
    expect(Utilisateur::whereIn('email', COMPTES_DEMO)->count())->toBe(0)
        ->and(Utilisateur::where('est_super_admin', true)->exists())->toBeFalse()
        ->and(Etablissement::where('code', 'CBE-YDE')->exists())->toBeFalse();
}

it('crée les comptes de démonstration en local et pendant les tests', function (string $environnement) {
    dansEnvironnement($environnement);

    remplirLaBase(DatabaseSeeder::class);

    catalogueComplet();
    expect(Utilisateur::whereIn('email', COMPTES_DEMO)->count())->toBe(count(COMPTES_DEMO))
        ->and(Utilisateur::where('email', 'super@franckschool.cm')->value('est_super_admin'))->toBeTrue()
        ->and(Etablissement::where('code', 'CBE-YDE')->exists())->toBeTrue();
})->with(['local', 'testing']);

it('ne crée aucun compte de démonstration ailleurs, mais installe le catalogue', function (string $environnement) {
    dansEnvironnement($environnement);

    remplirLaBase(DatabaseSeeder::class);

    catalogueComplet();
    aucuneDonneeDemo();
    expect(Utilisateur::count())->toBe(0);
})->with(['staging', 'production', 'preprod', 'demo']);

it('refuse « db:seed --class=DemoSeeder » lancé directement', function (string $environnement) {
    dansEnvironnement($environnement);
    remplirLaBase(PermissionsSeeder::class);

    expect(fn () => remplirLaBase(DemoSeeder::class))
        ->toThrow(RuntimeException::class, "Données de démonstration refusées dans l'environnement « {$environnement} »");

    aucuneDonneeDemo();
})->with(['staging', 'production']);

it('n\'autorise que local et testing', function () {
    expect(DemoSeeder::ENVIRONNEMENTS_AUTORISES)->toBe(['local', 'testing']);
});
