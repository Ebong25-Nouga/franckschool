<?php

use App\Domaines\Acces\Modeles\Utilisateur;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Support\Facades\DB;

/*
 * Relancer « php artisan db:seed » ne doit créer aucun doublon ni modifier les
 * lignes existantes (audit technique, constat R3).
 */

const TABLES_ACCES = [
    'permissions', 'roles', 'role_permissions', 'etablissements', 'utilisateurs',
    'etablissement_utilisateurs', 'utilisateur_roles', 'utilisateur_permissions',
];

function seedComplet(): void
{
    test()->artisan('db:seed', ['--class' => DatabaseSeeder::class, '--force' => true])->run();
}

function photoDesTables(): array
{
    return collect(TABLES_ACCES)
        ->mapWithKeys(fn (string $table) => [$table => DB::table($table)->count()])
        ->all();
}

it('ne crée aucun doublon quand on relance les seeders', function () {
    seedComplet();
    $premiere = photoDesTables();
    $idsComptes = DB::table('etablissement_utilisateurs')->orderBy('id')->pluck('id')->all();

    seedComplet();
    seedComplet();

    expect(photoDesTables())->toBe($premiere)
        ->and(DB::table('etablissement_utilisateurs')->orderBy('id')->pluck('id')->all())->toBe($idsComptes)
        ->and($premiere)->toMatchArray([
            'permissions' => 29,
            'roles' => 8,
            'utilisateurs' => 6,
            'etablissement_utilisateurs' => 5,
            'utilisateur_roles' => 5,
            'utilisateur_permissions' => 19,
        ]);
});

it('complète seulement les droits manquants de la secrétaire', function () {
    seedComplet();
    $nadine = Utilisateur::where('email', 'secretaire@etoiles.cm')->firstOrFail();
    $droits = fn () => DB::table('utilisateur_permissions')->where('utilisateur_id', $nadine->id);
    $gardes = $droits()->orderBy('id')->limit(16)->pluck('id')->all();

    $droits()->whereNotIn('id', $gardes)->delete();
    expect($droits()->count())->toBe(16);

    seedComplet();

    expect($droits()->count())->toBe(19)
        ->and($droits()->whereIn('id', $gardes)->count())->toBe(16);
});
