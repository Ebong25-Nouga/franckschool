<?php

use App\Domaines\Acces\Modeles\Utilisateur;
use Illuminate\Support\Facades\Hash;

/*
 * Connexion par cookie de session (décision 084). Numéros inventés.
 * Le Referer « localhost » fait passer la demande pour le site FRANCK SCHOOL.
 */
beforeEach(function () {
    preparerCatalogue();
    $this->etoiles = creerEcole(['slug' => 'etoiles', 'code' => 'CBE']);
    $this->lundi = creerEcole(['slug' => 'lundi', 'code' => 'LDL']);
    $this->admin = membreDe($this->etoiles, 'administrateur', ['email' => 'admin@etoiles.test', 'password' => Hash::make('Secret-2026')]);
    $this->withHeader('Referer', 'http://localhost');
});

function seConnecter(array $donnees)
{
    return test()->postJson('/api/v1/connexion', $donnees);
}

it('connecte un administrateur et rend son espace et ses droits', function () {
    $reponse = seConnecter(['ecole' => 'etoiles', 'email' => 'admin@etoiles.test', 'mot_de_passe' => 'Secret-2026'])->assertOk();

    expect($reponse->json('data.espace'))->toBe('admin')
        ->and($reponse->json('data.ecole.lien'))->toBe('etoiles')
        ->and($reponse->json('data.droits'))->toContain('journal.voir');
    $this->assertAuthenticatedAs($this->admin, 'web');
    $this->getJson('/api/v1/moi')->assertOk()->assertJsonPath('data.email', 'admin@etoiles.test');
});

it('donne le même message pour un e-mail inconnu et un mauvais mot de passe', function () {
    $faux = seConnecter(['ecole' => 'etoiles', 'email' => 'admin@etoiles.test', 'mot_de_passe' => 'mauvais'])->assertStatus(422);
    $inconnu = seConnecter(['ecole' => 'etoiles', 'email' => 'personne@etoiles.test', 'mot_de_passe' => 'mauvais'])->assertStatus(422);

    expect($faux->json('errors.email.0'))->toBe('E-mail ou mot de passe incorrect.')
        ->and($inconnu->json('errors.email.0'))->toBe($faux->json('errors.email.0'));
    $this->assertGuest('web');
});

it('refuse le bon e-mail dans une autre école', function () {
    seConnecter(['ecole' => 'lundi', 'email' => 'admin@etoiles.test', 'mot_de_passe' => 'Secret-2026'])->assertStatus(422);
    $this->assertGuest('web');
});

it('bloque après 5 essais ratés', function () {
    foreach (range(1, 5) as $_) {
        seConnecter(['ecole' => 'etoiles', 'email' => 'admin@etoiles.test', 'mot_de_passe' => 'mauvais'])->assertStatus(422);
    }

    seConnecter(['ecole' => 'etoiles', 'email' => 'admin@etoiles.test', 'mot_de_passe' => 'Secret-2026'])->assertStatus(429);
    $this->assertGuest('web');
});

it('refuse un compte désactivé même avec le bon mot de passe', function () {
    $this->admin->forceFill(['statut' => 'desactive'])->save();

    seConnecter(['ecole' => 'etoiles', 'email' => 'admin@etoiles.test', 'mot_de_passe' => 'Secret-2026'])->assertForbidden();
    $this->assertGuest('web');
});

it('connecte le Super Admin sans école', function () {
    $super = Utilisateur::factory()->superAdmin()->create(['email' => 'super@plateforme.test', 'password' => Hash::make('Secret-2026')]);

    seConnecter(['email' => 'super@plateforme.test', 'mot_de_passe' => 'Secret-2026'])->assertOk()
        ->assertJsonPath('data.espace', 'super')->assertJsonPath('data.ecole', null);
    $this->assertAuthenticatedAs($super, 'web');
});

it('déconnecte', function () {
    seConnecter(['ecole' => 'etoiles', 'email' => 'admin@etoiles.test', 'mot_de_passe' => 'Secret-2026'])->assertOk();
    $this->postJson('/api/v1/deconnexion')->assertOk();
    $this->assertGuest('web');
});

it('refuse une connexion qui ne vient pas du site', function () {
    $this->withHeader('Referer', 'http://autre-site.test');
    seConnecter(['ecole' => 'etoiles', 'email' => 'admin@etoiles.test', 'mot_de_passe' => 'Secret-2026'])->assertStatus(400);
});

it('bloque aussi un compte attaqué depuis plusieurs adresses IP', function () {
    foreach (range(1, 20) as $i) {
        test()->withServerVariables(['REMOTE_ADDR' => '10.0.0.'.$i]);
        seConnecter(['ecole' => 'etoiles', 'email' => 'admin@etoiles.test', 'mot_de_passe' => 'mauvais'])->assertStatus(422);
    }

    test()->withServerVariables(['REMOTE_ADDR' => '10.0.1.1']);
    seConnecter(['ecole' => 'etoiles', 'email' => 'admin@etoiles.test', 'mot_de_passe' => 'Secret-2026'])->assertStatus(429);
});
