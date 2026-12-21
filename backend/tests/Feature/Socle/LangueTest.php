<?php

use Illuminate\Support\Facades\Hash;
use Laravel\Sanctum\Sanctum;

/*
 * Lot 10 (décision 097) : bouton « FR | EN ».
 * Exemple : un parent de Buea choisit EN ; le serveur lui répond en anglais et
 * garde ce choix dans son compte, pour tous ses appareils.
 */
beforeEach(function () {
    preparerCatalogue();
    $this->etoiles = creerEcole(['slug' => 'etoiles', 'code' => 'CBE']);
    $this->admin = membreDe($this->etoiles, 'administrateur', ['email' => 'admin@etoiles.test', 'password' => Hash::make('Secret-2026')]);
});

it('répond en français sans choix de langue, même si le navigateur est en anglais', function () {
    $this->withHeader('Accept-Language', 'en-US,en;q=0.9')
        ->getJson('/api/v1/compte')
        ->assertUnauthorized()
        ->assertExactJson(['message' => 'Vous devez être connecté.']);
});

it('répond en anglais quand l\'écran est en anglais', function () {
    $this->withHeader('X-Langue', 'en')
        ->getJson('/api/v1/compte')
        ->assertUnauthorized()
        ->assertExactJson(['message' => 'You must be signed in.']);
});

it('garde le français pour une langue que la plateforme ne connaît pas', function (string $langue) {
    $this->withHeader('X-Langue', $langue)
        ->getJson('/api/v1/compte')
        ->assertUnauthorized()
        ->assertExactJson(['message' => 'Vous devez être connecté.']);
})->with(['de', 'EN', 'en-US', '']);

it('écrit les erreurs de saisie en anglais, avec le nom anglais du champ', function () {
    Sanctum::actingAs($this->admin);

    $this->withHeader('X-Langue', 'en')
        ->putJson('/api/v1/compte/langue', [])
        ->assertStatus(422)
        ->assertJsonPath('errors.langue.0', 'The language field is required.');
});

it('garde la langue choisie dans le compte et la renvoie dans le profil', function () {
    $this->withHeader('Referer', 'http://localhost')
        ->postJson('/api/v1/connexion', ['ecole' => 'etoiles', 'email' => 'admin@etoiles.test', 'mot_de_passe' => 'Secret-2026'])
        ->assertOk()
        ->assertJsonPath('data.langue', 'fr');

    expect($this->admin->preferredLocale())->toBe('fr');

    $this->putJson('/api/v1/compte/langue', ['langue' => 'en'])
        ->assertOk()
        ->assertExactJson(['data' => ['langue' => 'en']]);

    expect($this->admin->fresh()->langue)->toBe('en')
        ->and($this->admin->fresh()->preferredLocale())->toBe('en');

    $this->getJson('/api/v1/compte')->assertOk()->assertJsonPath('data.langue', 'en');
});

it('refuse une langue inconnue', function () {
    Sanctum::actingAs($this->admin);

    $this->putJson('/api/v1/compte/langue', ['langue' => 'de'])
        ->assertStatus(422)
        ->assertJsonPath('errors.langue.0', "La valeur choisie pour langue n'est pas valide.");

    expect($this->admin->fresh()->langue)->toBe('fr');
});

it('demande d\'être connecté pour changer de langue', function () {
    $this->putJson('/api/v1/compte/langue', ['langue' => 'en'])->assertUnauthorized();
});
