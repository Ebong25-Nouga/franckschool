<?php

use App\Domaines\Acces\Modeles\Utilisateur;
use Tests\Outils\EcoleAvecCours;

/*
 * Lot 9e-4 : l'administrateur gère ses secrétaires (création, droits, désactivation,
 * accès par lien). Un droit réservé à l'administrateur n'est jamais attribuable.
 */
uses(EcoleAvecCours::class);

beforeEach(function () {
    $this->preparerEcoleAvecCours();
    $this->connecter($this->admin);
});

function creerSecretaire(array $droits = ['caisse', 'eleves']): array
{
    return test()->postJson('/api/v1/etoiles/secretaires', [
        'nom' => 'MBALLA', 'prenom' => 'Nadine', 'email' => 'Nadine.Mballa@exemple.cm', 'telephone' => '677999001', 'droits' => $droits,
    ])->assertCreated()->json('data');
}

it('crée une secrétaire avec ses droits, sans mot de passe connu, et la liste', function () {
    $s = creerSecretaire();

    expect($s['email'])->toBe('nadine.mballa@exemple.cm')
        ->and($s['droits'])->toBe(['caisse', 'eleves'])
        ->and($s['actif'])->toBeTrue()
        ->and($s['mot_de_passe_choisi'])->toBeFalse();
    $this->getJson('/api/v1/etoiles/secretaires')->assertOk()->assertJsonPath('data.0.id', $s['id']);
    $this->assertDatabaseHas('etablissement_utilisateurs', ['utilisateur_id' => $s['id'], 'type_compte' => 'secretaire']);
    $this->assertDatabaseHas('journal_activites', ['sujet_id' => $s['id'], 'module' => 'Secrétaires', 'action' => 'creation']);
});

it('refuse un droit réservé à l’administrateur', function () {
    $this->postJson('/api/v1/etoiles/secretaires', [
        'nom' => 'MBALLA', 'prenom' => 'Nadine', 'email' => 'n@exemple.cm', 'droits' => ['caisse', 'notes.valider'],
    ])->assertUnprocessable()->assertJsonValidationErrors('droits.1');

    $s = creerSecretaire();
    $this->putJson("/api/v1/etoiles/secretaires/{$s['id']}/droits", ['droits' => ['bulletins.publier']])
        ->assertUnprocessable();
});

it('change les droits : la secrétaire gagne et perd l’accès aux pages', function () {
    $s = creerSecretaire(['eleves']);
    $compte = Utilisateur::find($s['id']);

    $this->putJson("/api/v1/etoiles/secretaires/{$s['id']}/droits", ['droits' => ['statistiques', 'eleves']])
        ->assertOk()->assertJsonPath('data.droits', ['eleves', 'statistiques']);
    $this->connecter($compte);
    $this->getJson('/api/v1/etoiles/statistiques')->assertOk();

    $this->connecter($this->admin);
    $this->putJson("/api/v1/etoiles/secretaires/{$s['id']}/droits", ['droits' => []])->assertOk()->assertJsonPath('data.droits', []);
    $this->connecter($compte);
    $this->getJson('/api/v1/etoiles/statistiques')->assertForbidden();
});

it('désactive avec un motif puis réactive', function () {
    $s = creerSecretaire();

    $this->postJson("/api/v1/etoiles/secretaires/{$s['id']}/desactiver", [])->assertUnprocessable()->assertJsonValidationErrors('motif');
    $this->postJson("/api/v1/etoiles/secretaires/{$s['id']}/desactiver", ['motif' => 'Fin de contrat'])
        ->assertOk()->assertJsonPath('data.actif', false);
    $this->postJson("/api/v1/etoiles/secretaires/{$s['id']}/acces")->assertUnprocessable();
    $this->postJson("/api/v1/etoiles/secretaires/{$s['id']}/reactiver")->assertOk()->assertJsonPath('data.actif', true);
});

it('donne l’accès par un lien et modifie la fiche', function () {
    $s = creerSecretaire();

    $this->postJson("/api/v1/etoiles/secretaires/{$s['id']}/acces")->assertOk()->assertJsonStructure(['data' => ['lien_activation', 'expire_le']]);
    $this->putJson("/api/v1/etoiles/secretaires/{$s['id']}", ['telephone' => '677999002'])->assertOk()->assertJsonPath('data.telephone', '+237677999002');
    // Numéro d'un autre compte de l'école (Mme BELLA) : message clair, pas d'erreur 500.
    $this->putJson("/api/v1/etoiles/secretaires/{$s['id']}", ['telephone' => '655000111'])->assertUnprocessable()->assertJsonValidationErrors('telephone');
});

it('refuse à une secrétaire de gérer les secrétaires et cache celles d’une autre école', function () {
    $autre = membreDe($this->lundi, 'secretaire');
    $this->putJson("/api/v1/etoiles/secretaires/{$autre->id}/droits", ['droits' => []])->assertNotFound();
    $this->putJson("/api/v1/etoiles/secretaires/{$this->kamga->id}/droits", ['droits' => []])->assertNotFound();

    $secretaire = membreDe($this->etoiles, 'secretaire');
    $this->donnerDroit($secretaire, 'caisse');
    $this->connecter($secretaire);
    $this->getJson('/api/v1/etoiles/secretaires')->assertForbidden();
});
