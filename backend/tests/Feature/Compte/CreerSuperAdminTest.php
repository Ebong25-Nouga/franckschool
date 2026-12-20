<?php

use App\Domaines\Acces\Modeles\Utilisateur;
use Illuminate\Support\Facades\Hash;

/*
 * Commande franckschool:creer-super-admin (lot 9a, décision 101).
 * Mots de passe et e-mails inventés.
 */
beforeEach(function () {
    config(['connexion.adresse_admin' => 'ac-test12345', 'app.frontend_url' => 'https://franckschool.test']);
});

it('crée le compte avec e-mail et mot de passe, et des codes de secours', function () {
    $this->artisan('franckschool:creer-super-admin')
        ->expectsQuestion('E-mail', ' Proprio@Plateforme.test ')
        ->expectsQuestion('Retapez l\'e-mail', 'proprio@plateforme.test')
        ->expectsQuestion('Mot de passe', 'Proprio@2027!x')
        ->expectsQuestion('Retapez le mot de passe', 'Proprio@2027!x')
        ->expectsOutputToContain('Compte créé.')
        ->expectsOutputToContain('https://franckschool.test/ac-test12345')
        ->assertSuccessful();

    $super = Utilisateur::where('email', 'proprio@plateforme.test')->sole();
    expect($super->est_super_admin)->toBeTrue()
        ->and($super->etablissement_id)->toBeNull()
        ->and($super->nom)->toBe('Propriétaire')
        ->and($super->email_verified_at)->not->toBeNull()
        ->and(Hash::check('Proprio@2027!x', $super->password))->toBeTrue()
        ->and(json_decode($super->two_factor_recovery_codes, true))->toHaveCount(10);
});

it('redemande un mot de passe trop faible ou mal retapé', function () {
    $this->artisan('franckschool:creer-super-admin')
        ->expectsQuestion('E-mail', 'proprio@plateforme.test')
        ->expectsQuestion('Retapez l\'e-mail', 'proprio@plateforme.test')
        ->expectsQuestion('Mot de passe', 'motdepasse')
        ->expectsOutputToContain('Mot de passe trop faible')
        ->expectsQuestion('Mot de passe', 'Proprio@2027!x')
        ->expectsQuestion('Retapez le mot de passe', 'Proprio@2027!y')
        ->expectsOutputToContain('Les deux mots de passe ne sont pas pareils')
        ->expectsQuestion('Mot de passe', 'Proprio@2027!x')
        ->expectsQuestion('Retapez le mot de passe', 'Proprio@2027!x')
        ->assertSuccessful();

    expect(Utilisateur::where('est_super_admin', true)->count())->toBe(1);
});

it('redemande un e-mail mal écrit ou mal retapé et s\'arrête après 3 essais', function () {
    $this->artisan('franckschool:creer-super-admin')
        ->expectsQuestion('E-mail', 'nom@exemple')
        ->expectsOutputToContain('Cet e-mail n\'est pas bien écrit')
        ->expectsQuestion('E-mail', 'proprio@plateforme.test')
        ->expectsQuestion('Retapez l\'e-mail', 'proprio@plateform.test')
        ->expectsOutputToContain('Les deux e-mails ne sont pas pareils')
        ->expectsQuestion('E-mail', '')
        ->expectsOutputToContain('Rien n\'a été fait')
        ->assertFailed();

    expect(Utilisateur::where('est_super_admin', true)->exists())->toBeFalse();
});

it('refuse si un compte de l\'administration centrale existe déjà', function () {
    Utilisateur::factory()->superAdmin()->create();

    $this->artisan('franckschool:creer-super-admin')
        ->expectsOutputToContain('Un compte existe déjà. Rien n\'a été fait.')
        ->assertFailed();

    expect(Utilisateur::where('est_super_admin', true)->count())->toBe(1);
});
