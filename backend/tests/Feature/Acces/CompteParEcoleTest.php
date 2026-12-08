<?php

use App\Domaines\Acces\Modeles\Utilisateur;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;

/*
 * Décision 066 : un compte par école.
 * - Le même numéro ou e-mail peut servir dans plusieurs écoles : comptes séparés.
 * - Il reste unique DANS une école.
 * - L'école d'un compte ne change jamais ; le Super Admin n'a pas d'école.
 * - L'école B ne reçoit jamais de refus qui révèle un compte de l'école A.
 */

beforeEach(function () {
    preparerCatalogue();
    $this->a = creerEcole(['nom' => 'Collège Les Étoiles']);
    $this->b = creerEcole(['nom' => 'Collège Lundi']);
});

it('accepte le même numéro et le même e-mail dans deux écoles, en deux comptes séparés', function () {
    $dansA = Utilisateur::factory()->deLEcole($this->a)->create(['email' => 'ngo@exemple.cm', 'telephone' => '677123456']);
    $dansB = Utilisateur::factory()->deLEcole($this->b)->create(['email' => 'ngo@exemple.cm', 'telephone' => '+237 677 12 34 56']);

    expect($dansB->id)->not->toBe($dansA->id)
        ->and($dansA->etablissement_id)->toBe($this->a->id)
        ->and($dansB->etablissement_id)->toBe($this->b->id)
        ->and($dansB->telephone)->toBe($dansA->telephone);
});

it('garde un mot de passe propre à chaque école', function () {
    $dansA = Utilisateur::factory()->deLEcole($this->a)->create(['telephone' => '677123456', 'password' => 'codeA-482913']);
    $dansB = Utilisateur::factory()->deLEcole($this->b)->create(['telephone' => '677123456', 'password' => 'codeB-750264']);

    expect(password_verify('codeA-482913', $dansA->password))->toBeTrue()
        ->and(password_verify('codeA-482913', $dansB->password))->toBeFalse()
        ->and(password_verify('codeB-750264', $dansB->password))->toBeTrue();
});

it('refuse le même numéro deux fois dans la même école', function () {
    Utilisateur::factory()->deLEcole($this->a)->create(['telephone' => '677123456']);
    Utilisateur::factory()->deLEcole($this->a)->create(['telephone' => '677123456']);
})->throws(QueryException::class, 'uq_utilisateurs_ecole_telephone_actif');

it('donne au nouveau compte l\'école courante', function () {
    $compte = ecole()->dans($this->a->id, fn () => Utilisateur::create([
        'nom' => 'NGO', 'prenom' => 'Marie', 'telephone' => '677123456', 'password' => 'x',
    ]));

    expect($compte->etablissement_id)->toBe($this->a->id);
});

it('refuse de créer depuis l\'école A un compte rangé dans l\'école B', function () {
    ecole()->dans($this->a->id, fn () => Utilisateur::factory()->deLEcole($this->b)->create());
})->throws(LogicException::class, 'appartiendrait à une autre école');

it('refuse un compte sans école, sauf le Super Admin', function () {
    expect(fn () => Utilisateur::create(['nom' => 'X', 'prenom' => 'Y', 'telephone' => '677123456', 'password' => 'x']))
        ->toThrow(LogicException::class, 'Aucune école courante');

    $super = Utilisateur::factory()->superAdmin()->create();

    expect($super->etablissement_id)->toBeNull();
});

it('ne laisse jamais un compte changer d\'école', function () {
    $compte = Utilisateur::factory()->deLEcole($this->a)->create();

    $compte->forceFill(['etablissement_id' => $this->b->id])->save();
})->throws(LogicException::class, 'ne changent pas après la création');

it('ne laisse pas un compte d\'école devenir Super Admin', function () {
    $compte = Utilisateur::factory()->deLEcole($this->a)->create();

    $compte->forceFill(['est_super_admin' => true])->save();
})->throws(LogicException::class, 'ne changent pas après la création');

it('fait refuser par MySQL un compte sans école ou un Super Admin rattaché à une école', function (array $ligne) {
    DB::table('utilisateurs')->insert(['nom' => 'X', 'prenom' => 'Y', 'password' => 'x', 'telephone' => '+237677123456'] + $ligne);
})->with([
    'compte ordinaire sans école' => [['est_super_admin' => false, 'etablissement_id' => null]],
    'Super Admin dans une école' => [fn () => ['est_super_admin' => true, 'etablissement_id' => $this->a->id]],
])->throws(QueryException::class, 'chk_utilisateurs_ecole');

it('ne montre à l\'école B aucun refus lié au compte de l\'école A', function () {
    Utilisateur::factory()->deLEcole($this->a)->create(['email' => 'ngo@exemple.cm', 'telephone' => '677123456']);

    // La secrétaire de B crée la même personne : aucune erreur, aucun message.
    $dansB = ecole()->dans($this->b->id, fn () => Utilisateur::create([
        'nom' => 'NGO', 'prenom' => 'Marie', 'email' => 'ngo@exemple.cm', 'telephone' => '677123456', 'password' => 'x',
    ]));

    expect($dansB->exists)->toBeTrue()
        ->and(Utilisateur::where('etablissement_id', $this->b->id)->pluck('id')->all())->toBe([$dansB->id]);
});

it('laisse deux Super Admin sans école, mais pas avec le même e-mail', function () {
    Utilisateur::factory()->superAdmin()->create(['email' => 'super@franckschool.cm']);
    Utilisateur::factory()->superAdmin()->create(['email' => 'super@franckschool.cm']);
})->throws(QueryException::class, 'uq_utilisateurs_ecole_email_actif');

it('arrête la migration avant toute modification si un compte n\'a pas d\'école unique', function () {
    // Compte rangé dans une école, mais sans aucun accès : on ne devine pas.
    $sansAcces = Utilisateur::factory()->deLEcole($this->a)->create();
    $migration = require database_path('migrations/2026_12_08_000002_un_compte_par_ecole.php');

    // Si la table était modifiée d'abord, MySQL répondrait « colonne déjà présente ».
    expect(fn () => $migration->up())
        ->toThrow(RuntimeException::class, "Comptes sans école unique (aucune école ou plusieurs) : n° {$sansAcces->id}.");
});
