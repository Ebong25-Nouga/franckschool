<?php

use App\Domaines\Acces\Modeles\Utilisateur;
use Illuminate\Database\Eloquent\MassAssignmentException;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

it('crée toutes les tables d\'accès de l\'audit', function (string $table) {
    expect(Schema::hasTable($table))->toBeTrue();
})->with([
    'etablissements', 'utilisateurs', 'etablissement_utilisateurs', 'roles', 'permissions',
    'role_permissions', 'utilisateur_roles', 'utilisateur_permissions', 'sessions',
    'password_reset_tokens', 'personal_access_tokens', 'cache', 'jobs', 'failed_jobs',
]);

it('ne garde plus la table users de l\'installation du 22/11', function () {
    expect(Schema::hasTable('users'))->toBeFalse();
});

it('refuse un utilisateur sans e-mail ni téléphone', function () {
    DB::table('utilisateurs')->insert(['nom' => 'X', 'prenom' => 'Y', 'password' => 'x', 'est_super_admin' => true]);
})->throws(QueryException::class, 'chk_utilisateurs_identifiant');

it('accepte un utilisateur avec seulement un téléphone', function () {
    $u = Utilisateur::factory()->create(['email' => null, 'telephone' => '+237699000001']);

    expect($u->fresh()->telephone)->toBe('+237699000001');
});

it('refuse deux comptes avec le même e-mail ou le même téléphone dans la même école', function (array $doublon) {
    $premier = Utilisateur::factory()->create(['email' => 'a@ecole.cm', 'telephone' => '+237699000002']);
    Utilisateur::factory()->deLEcole($premier->etablissement_id)->create($doublon);
})->with([
    'même e-mail' => [['email' => 'a@ecole.cm']],
    'même téléphone' => [['telephone' => '+237699000002']],
])->throws(QueryException::class, 'Duplicate entry');

it('refuse un statut inconnu', function () {
    Utilisateur::factory()->create(['statut' => 'supprime']);
})->throws(QueryException::class, 'chk_utilisateurs_statut');

it('hache le mot de passe et ne l\'expose jamais', function () {
    $u = Utilisateur::factory()->create(['password' => 'secret123']);

    expect($u->getAttributes()['password'])->not->toBe('secret123')
        ->and(password_verify('secret123', $u->password))->toBeTrue()
        ->and($u->toArray())->not->toHaveKey('password');
});

it('ne laisse pas un formulaire donner les droits de Super Admin', function () {
    Utilisateur::create([
        'nom' => 'X', 'prenom' => 'Y', 'email' => 'pirate@ecole.cm',
        'password' => 'x', 'est_super_admin' => true,
    ]);
})->throws(MassAssignmentException::class);

it('refuse un type d\'école ou un type de compte inconnu', function () {
    expect(fn () => creerEcole(['type' => 'universite']))->toThrow(QueryException::class, 'chk_etablissements_type');

    preparerCatalogue();
    $ecole = creerEcole();
    $u = Utilisateur::factory()->deLEcole($ecole)->create();

    DB::table('etablissement_utilisateurs')->insert([
        'etablissement_id' => $ecole->id, 'utilisateur_id' => $u->id, 'type_compte' => 'directeur',
    ]);
})->throws(QueryException::class, 'chk_etab_util_type');

it('permet à une personne d\'être professeur et parent dans la même école, mais pas deux fois professeur', function () {
    preparerCatalogue();
    $ecole = creerEcole();
    $u = Utilisateur::factory()->deLEcole($ecole)->create();
    $ligne = fn (string $type) => ['etablissement_id' => $ecole->id, 'utilisateur_id' => $u->id, 'type_compte' => $type];

    DB::table('etablissement_utilisateurs')->insert($ligne('professeur'));
    DB::table('etablissement_utilisateurs')->insert($ligne('parent'));

    expect(DB::table('etablissement_utilisateurs')->count())->toBe(2);

    DB::table('etablissement_utilisateurs')->insert($ligne('professeur'));
})->throws(QueryException::class, 'uq_etab_util_type');
