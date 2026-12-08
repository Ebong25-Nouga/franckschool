<?php

use App\Domaines\Structure\Modeles\ParametresEtablissement;
use Illuminate\Database\QueryException;
use Illuminate\Database\UniqueConstraintViolationException;
use Laravel\Sanctum\Sanctum;

/*
 * Lot 1a — page « Paramètres » : identité de l'école et règles scolaires.
 * Lecture : tout membre. Modification : administrateur (parametres.gerer).
 */

beforeEach(function () {
    preparerCatalogue();
    $this->etoiles = creerEcole(['nom' => 'Collège Les Étoiles', 'slug' => 'etoiles']);
    $this->lundi = creerEcole(['nom' => 'Lycée du Lundi', 'slug' => 'lundi']);
    $this->admin = membreDe($this->etoiles, 'administrateur');
});

it('donne à chaque nouvelle école des paramètres par défaut : notes sur 20, réussite à 10', function () {
    Sanctum::actingAs(membreDe($this->etoiles, 'professeur'));

    $this->getJson('/api/v1/etoiles/parametres')
        ->assertOk()
        ->assertJsonPath('data.ecole.nom', 'Collège Les Étoiles')
        ->assertJsonPath('data.parametres.note_maximale', '20.00')
        ->assertJsonPath('data.parametres.seuil_reussite', '10.00');

    expect(ParametresEtablissement::withoutGlobalScopes()->count())->toBe(2);
});

it('laisse l\'administrateur modifier l\'identité et les règles de son école', function () {
    Sanctum::actingAs($this->admin);

    $this->putJson('/api/v1/etoiles/parametres', [
        'nom' => 'Collège Bilingue Les Étoiles',
        'sigle' => 'CBE',
        'telephone' => '6 77 12 34 56',
        'couleur_principale' => '#0F766E',
        'devise' => 'Travail – Discipline – Réussite',
        'prefixe_matricule' => 'CBE',
        'bareme_appreciations' => [['min' => 16, 'libelle' => 'Très bien'], ['min' => 10, 'libelle' => 'Passable']],
    ])
        ->assertOk()
        ->assertJsonPath('data.ecole.nom', 'Collège Bilingue Les Étoiles')
        ->assertJsonPath('data.ecole.telephone', '+237677123456')
        ->assertJsonPath('data.parametres.devise', 'Travail – Discipline – Réussite')
        ->assertJsonPath('data.parametres.bareme_appreciations.0.libelle', 'Très bien');

    // Le lien de l'école ne change pas, et le Lycée du Lundi n'est pas touché.
    expect($this->etoiles->fresh()->slug)->toBe('etoiles')
        ->and($this->lundi->fresh()->nom)->toBe('Lycée du Lundi');
});

it('ignore les champs qui ne se changent pas ici (lien, statut, type)', function () {
    Sanctum::actingAs($this->admin);

    $this->putJson('/api/v1/etoiles/parametres', ['slug' => 'autre', 'statut' => 'suspendu', 'type' => 'primaire'])->assertOk();

    expect($this->etoiles->fresh()->only(['slug', 'statut']))->toBe(['slug' => 'etoiles', 'statut' => 'actif']);
});

it('refuse la modification à la secrétaire et au professeur', function (string $type) {
    Sanctum::actingAs(membreDe($this->etoiles, $type));

    $this->putJson('/api/v1/etoiles/parametres', ['nom' => 'Piraté'])->assertForbidden();

    expect($this->etoiles->fresh()->nom)->toBe('Collège Les Étoiles');
})->with(['secretaire', 'professeur']);

it('vérifie les valeurs, en français', function (array $donnees, string $champ, string $message) {
    Sanctum::actingAs($this->admin);

    $this->putJson('/api/v1/etoiles/parametres', $donnees)
        ->assertUnprocessable()
        ->assertJsonValidationErrors([$champ => $message]);
})->with([
    'seuil au-dessus de la note maximale' => [['seuil_reussite' => 25], 'seuil_reussite', 'Le seuil de réussite (25) ne peut pas dépasser la note maximale (20).'],
    'couleur mal écrite' => [['couleur_principale' => 'bleu'], 'couleur_principale', 'La couleur doit être au format #1E3A8A.'],
    'téléphone invalide' => [['telephone' => '12345'], 'telephone', 'Numéro de téléphone invalide : 9 chiffres commençant par 6 ou 2 (ex. 6 77 12 34 56).'],
    'préfixe avec espace' => [['prefixe_recu' => 'R E'], 'prefixe_recu', 'Le préfixe ne contient que des lettres, des chiffres et des tirets.'],
]);

it('n\'ouvre pas les paramètres des Étoiles à l\'administrateur du Lycée du Lundi', function () {
    Sanctum::actingAs(membreDe($this->lundi, 'administrateur'));

    $this->getJson('/api/v1/etoiles/parametres')->assertNotFound();
    nouvelleDemande();
    $this->putJson('/api/v1/etoiles/parametres', ['nom' => 'Piraté'])->assertNotFound();

    expect($this->etoiles->fresh()->nom)->toBe('Collège Les Étoiles');
});

it('laisse MySQL refuser une deuxième ligne de paramètres pour la même école', function () {
    ecole()->dans($this->etoiles->id, fn () => ParametresEtablissement::create([]));
})->throws(UniqueConstraintViolationException::class);

it('laisse MySQL refuser un seuil de réussite au-dessus de la note maximale', function () {
    ecole()->dans($this->etoiles->id, fn () => ParametresEtablissement::firstOrFail()->update(['seuil_reussite' => 30]));
})->throws(QueryException::class, 'chk_parametres_notes');
