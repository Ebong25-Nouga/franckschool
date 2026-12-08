<?php

use App\Domaines\Acces\Modeles\Utilisateur;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;

/*
 * C — Un compte supprimé libère son e-mail et son téléphone : la personne peut
 * revenir avec un nouveau compte. L'ancien compte reste en base, intact
 * (ses notes restent dans les bulletins).
 */

it('libère l\'e-mail et le téléphone d\'un compte supprimé', function () {
    $ancien = Utilisateur::factory()->create(['email' => 'parent.revenu@exemple.cm', 'telephone' => '677123456']);
    $ancien->delete();

    $nouveau = Utilisateur::factory()->deLEcole($ancien->etablissement_id)->create(['email' => 'parent.revenu@exemple.cm', 'telephone' => '677123456']);

    expect($nouveau->exists)->toBeTrue()
        ->and(DB::table('utilisateurs')->where('email', 'parent.revenu@exemple.cm')->count())->toBe(2);
});

it('garde l\'ancien compte supprimé intact, avec son e-mail et son téléphone', function () {
    $ancien = Utilisateur::factory()->create(['email' => 'ancien@exemple.cm', 'telephone' => '677123456']);
    $ancien->delete();
    Utilisateur::factory()->deLEcole($ancien->etablissement_id)->create(['email' => 'ancien@exemple.cm', 'telephone' => '677123456']);

    $relu = Utilisateur::withTrashed()->find($ancien->id);

    expect($relu->trashed())->toBeTrue()
        ->and($relu->email)->toBe('ancien@exemple.cm')
        ->and($relu->telephone)->toBe('+237677123456')
        ->and($relu->nomComplet())->toBe($ancien->nomComplet());
});

it('refuse toujours deux comptes actifs avec le même e-mail dans la même école', function () {
    $ancien = Utilisateur::factory()->create(['email' => 'double@exemple.cm']);
    Utilisateur::factory()->deLEcole($ancien->etablissement_id)->create(['email' => 'double@exemple.cm']);
})->throws(QueryException::class, 'uq_utilisateurs_ecole_email_actif');

it('refuse toujours deux comptes actifs avec le même téléphone dans la même école', function () {
    $ancien = Utilisateur::factory()->create(['telephone' => '699000001']);
    Utilisateur::factory()->deLEcole($ancien->etablissement_id)->create(['telephone' => '699000001']);
})->throws(QueryException::class, 'uq_utilisateurs_ecole_telephone_actif');

it('refuse de restaurer un compte dont l\'e-mail a été repris entre-temps', function () {
    $ancien = Utilisateur::factory()->create(['email' => 'repris@exemple.cm']);
    $ancien->delete();
    Utilisateur::factory()->deLEcole($ancien->etablissement_id)->create(['email' => 'repris@exemple.cm']);

    $ancien->restore();
})->throws(QueryException::class, 'uq_utilisateurs_ecole_email_actif');

it('restaure normalement un compte dont l\'e-mail est encore libre', function () {
    $ancien = Utilisateur::factory()->create(['email' => 'libre@exemple.cm']);
    $ancien->delete();

    $ancien->restore();

    expect(Utilisateur::where('email', 'libre@exemple.cm')->count())->toBe(1);
});
