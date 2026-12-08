<?php

use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Domaines\Structure\Modeles\PeriodeScolaire;
use Illuminate\Database\QueryException;
use Illuminate\Database\UniqueConstraintViolationException;
use Laravel\Sanctum\Sanctum;

/*
 * Lot 1a — années scolaires : 3 trimestres de 2 séquences (décisions 003 et 033).
 * Exemple utilisé : l'année 2026-2027 du Collège Les Étoiles.
 */

/** Dates des 6 séquences d'une année qui commence en septembre $debut. */
function calendrier(int $debut): array
{
    $fin = $debut + 1;

    return [
        ['debut' => "{$debut}-09-07", 'fin' => "{$debut}-10-16"],
        ['debut' => "{$debut}-10-19", 'fin' => "{$debut}-12-11"],
        ['debut' => "{$fin}-01-04", 'fin' => "{$fin}-02-12"],
        ['debut' => "{$fin}-02-15", 'fin' => "{$fin}-03-26"],
        ['debut' => "{$fin}-04-12", 'fin' => "{$fin}-05-14"],
        ['debut' => "{$fin}-05-17", 'fin' => "{$fin}-06-18"],
    ];
}

function anneeDe(int $debut): array
{
    return ['libelle' => $debut.'-'.($debut + 1), 'sequences' => calendrier($debut)];
}

beforeEach(function () {
    preparerCatalogue();
    $this->etoiles = creerEcole(['nom' => 'Collège Les Étoiles', 'slug' => 'etoiles']);
    $this->lundi = creerEcole(['nom' => 'Lycée du Lundi', 'slug' => 'lundi']);
    $this->admin = membreDe($this->etoiles, 'administrateur');
    $this->travelTo('2026-08-20 10:00:00');
});

/** Crée une année aux Étoiles par l'API, comme l'administrateur. */
function creerAnneeAuxEtoiles($test, int $debut): array
{
    Sanctum::actingAs($test->admin);
    nouvelleDemande();

    return $test->postJson('/api/v1/etoiles/annees', anneeDe($debut))->assertCreated()->json('data');
}

// ─── Création ──────────────────────────────────────────────────────────────

it('crée la première année de l\'école, active, avec 3 trimestres et 6 séquences', function () {
    $annee = creerAnneeAuxEtoiles($this, 2026);

    expect($annee['libelle'])->toBe('2026-2027')
        ->and($annee['statut'])->toBe('active')
        ->and($annee['date_debut'])->toBe('2026-09-07')
        ->and($annee['date_fin'])->toBe('2027-06-18')
        ->and(collect($annee['trimestres'])->pluck('libelle')->all())->toBe(['1er trimestre', '2e trimestre', '3e trimestre'])
        ->and(collect($annee['sequences'])->pluck('libelle')->all())->toBe(['Séquence 1', 'Séquence 2', 'Séquence 3', 'Séquence 4', 'Séquence 5', 'Séquence 6']);

    // Le 2e trimestre va du début de la séquence 3 à la fin de la séquence 4.
    expect($annee['trimestres'][1])->toMatchArray(['date_debut' => '2027-01-04', 'date_fin' => '2027-03-26']);

    // Chaque séquence est rangée dans son trimestre.
    $s4 = PeriodeScolaire::withoutGlobalScopes()->where('libelle', 'Séquence 4')->first();
    expect($s4->parent_id)->toBe($annee['trimestres'][1]['id']);
});

it('prépare l\'année suivante pendant l\'année en cours', function () {
    creerAnneeAuxEtoiles($this, 2026);

    $suivante = creerAnneeAuxEtoiles($this, 2027);

    expect($suivante['statut'])->toBe('preparation');
});

it('refuse une deuxième année en préparation', function () {
    creerAnneeAuxEtoiles($this, 2026);
    creerAnneeAuxEtoiles($this, 2027);

    $this->postJson('/api/v1/etoiles/annees', anneeDe(2028))
        ->assertConflict()
        ->assertExactJson(['message' => 'Une année est déjà en préparation.']);
});

it('demande l\'année qui suit l\'année en cours', function () {
    creerAnneeAuxEtoiles($this, 2026);

    $this->postJson('/api/v1/etoiles/annees', anneeDe(2029))
        ->assertUnprocessable()
        ->assertJsonPath('errors.libelle.0', 'L\'année suivante de 2026-2027 est 2027-2028.');
});

it('refuse que l\'année suivante commence avant la fin de l\'année en cours', function () {
    creerAnneeAuxEtoiles($this, 2026);
    $donnees = anneeDe(2027);
    $donnees['sequences'][0]['debut'] = '2027-06-10';

    $this->postJson('/api/v1/etoiles/annees', $donnees)
        ->assertUnprocessable()
        ->assertJsonPath('errors', ['sequences.0.debut' => ['L\'année 2027-2028 doit commencer après la fin de 2026-2027 (18/06/2027).']]);
});

it('vérifie les dates des séquences, champ par champ, en français', function (callable $abimer, string $champ, string $message) {
    Sanctum::actingAs($this->admin);
    $donnees = anneeDe(2026);
    $abimer($donnees);

    $this->postJson('/api/v1/etoiles/annees', $donnees)
        ->assertUnprocessable()
        ->assertJsonValidationErrors([$champ => $message]);

    expect(AnneeScolaire::withoutGlobalScopes()->count())->toBe(0);
})->with([
    'libellé mal écrit' => [fn (&$d) => $d['libelle'] = '2026-2028', 'libelle', 'L\'année s\'écrit ainsi : 2026-2027 (deux années qui se suivent).'],
    'séquence à l\'envers' => [fn (&$d) => $d['sequences'][2]['fin'] = '2027-01-01', 'sequences.2.fin', 'La séquence 3 finit avant de commencer.'],
    'séquences qui se chevauchent' => [fn (&$d) => $d['sequences'][1]['debut'] = '2026-10-10', 'sequences.1.debut', 'La séquence 2 commence avant la fin de la séquence 1.'],
    'année qui commence trop tôt' => [fn (&$d) => $d['sequences'][0]['debut'] = '2025-09-01', 'sequences.0.debut', 'L\'année 2026-2027 doit commencer en 2026.'],
    'année qui finit trop tard' => [fn (&$d) => $d['sequences'][5]['fin'] = '2028-06-18', 'sequences.5.fin', 'L\'année 2026-2027 doit finir en 2027.'],
]);

it('exige exactement 6 séquences avec des dates AAAA-MM-JJ', function () {
    Sanctum::actingAs($this->admin);
    $cinq = anneeDe(2026);
    array_pop($cinq['sequences']);
    $dateFrancaise = anneeDe(2026);
    $dateFrancaise['sequences'][0]['debut'] = '07/09/2026';

    $this->postJson('/api/v1/etoiles/annees', $cinq)->assertUnprocessable()->assertJsonValidationErrors('sequences');
    $this->postJson('/api/v1/etoiles/annees', $dateFrancaise)->assertUnprocessable()->assertJsonValidationErrors('sequences.0.debut');
});

// ─── Qui peut faire quoi ───────────────────────────────────────────────────

it('laisse la secrétaire et le professeur voir les années, sans pouvoir les créer', function (string $type) {
    creerAnneeAuxEtoiles($this, 2026);
    nouvelleDemande();
    Sanctum::actingAs(membreDe($this->etoiles, $type));
    nouvelleDemande();

    $this->getJson('/api/v1/etoiles/annees')->assertOk()->assertJsonPath('data.0.libelle', '2026-2027');
    $this->postJson('/api/v1/etoiles/annees', anneeDe(2027))->assertForbidden();
    expect(AnneeScolaire::withoutGlobalScopes()->count())->toBe(1);
})->with(['secretaire', 'professeur']);

it('refuse une personne non connectée', function () {
    $this->getJson('/api/v1/etoiles/annees')->assertUnauthorized();
    $this->postJson('/api/v1/etoiles/annees', anneeDe(2026))->assertUnauthorized();
});

// ─── Une école ne voit jamais les années d'une autre ───────────────────────

it('ne montre pas les années des Étoiles au Lycée du Lundi', function () {
    $annee = creerAnneeAuxEtoiles($this, 2026);
    nouvelleDemande();
    $adminLundi = membreDe($this->lundi, 'administrateur');
    Sanctum::actingAs($adminLundi);
    nouvelleDemande();

    $this->getJson('/api/v1/lundi/annees')->assertOk()->assertExactJson(['data' => []]);

    nouvelleDemande();
    $this->putJson("/api/v1/lundi/annees/{$annee['id']}/sequences", ['sequences' => calendrier(2026)])
        ->assertNotFound()->assertExactJson(['message' => 'Élément introuvable.']);

    nouvelleDemande();
    $this->postJson("/api/v1/lundi/annees/{$annee['id']}/activer")->assertNotFound();
});

it('laisse chaque école avoir sa propre année 2026-2027', function () {
    creerAnneeAuxEtoiles($this, 2026);
    nouvelleDemande();
    Sanctum::actingAs(membreDe($this->lundi, 'administrateur'));
    nouvelleDemande();

    $this->postJson('/api/v1/lundi/annees', anneeDe(2026))->assertCreated()->assertJsonPath('data.statut', 'active');
});

// ─── Modifier les dates ────────────────────────────────────────────────────

it('change les dates des séquences à venir et recalcule trimestres et année', function () {
    $annee = creerAnneeAuxEtoiles($this, 2026);
    $sequences = calendrier(2026);
    $sequences[3]['fin'] = '2027-04-02';
    $sequences[4]['debut'] = '2027-04-19';

    $reponse = $this->putJson("/api/v1/etoiles/annees/{$annee['id']}/sequences", ['sequences' => $sequences])->assertOk();

    expect($reponse->json('data.trimestres.1.date_fin'))->toBe('2027-04-02')
        ->and($reponse->json('data.trimestres.2.date_debut'))->toBe('2027-04-19')
        ->and($reponse->json('data.sequences.3.date_fin'))->toBe('2027-04-02');
});

it('refuse de changer une séquence déjà terminée', function () {
    $annee = creerAnneeAuxEtoiles($this, 2026);
    $this->travelTo('2026-11-02 08:00:00'); // la séquence 1 a fini le 16/10/2026
    $sequences = calendrier(2026);
    $sequences[0]['fin'] = '2026-10-15';

    $this->putJson("/api/v1/etoiles/annees/{$annee['id']}/sequences", ['sequences' => $sequences])
        ->assertUnprocessable()
        ->assertJsonPath('errors', ['sequences.0' => ['La séquence 1 est terminée : ses dates ne changent plus.']]);

    // La séquence 2 (en cours) peut encore changer.
    $sequences = calendrier(2026);
    $sequences[1]['fin'] = '2026-12-18';
    $this->putJson("/api/v1/etoiles/annees/{$annee['id']}/sequences", ['sequences' => $sequences])->assertOk();
});

it('refuse que l\'année en préparation commence avant la fin de l\'année en cours', function () {
    creerAnneeAuxEtoiles($this, 2026);
    $suivante = creerAnneeAuxEtoiles($this, 2027);
    $sequences = calendrier(2027);
    $sequences[0]['debut'] = '2027-06-01';

    $this->putJson("/api/v1/etoiles/annees/{$suivante['id']}/sequences", ['sequences' => $sequences])
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['sequences.0.debut' => 'L\'année 2027-2028 doit commencer après la fin de 2026-2027 (18/06/2027).']);
});

// ─── Passer à l'année suivante ─────────────────────────────────────────────

it('refuse d\'activer l\'année suivante avant la fin de l\'année en cours', function () {
    creerAnneeAuxEtoiles($this, 2026);
    $suivante = creerAnneeAuxEtoiles($this, 2027);
    $this->travelTo('2027-06-18 17:00:00');

    $this->postJson("/api/v1/etoiles/annees/{$suivante['id']}/activer")
        ->assertConflict()
        ->assertExactJson(['message' => 'Possible après la fin de l\'année en cours (18/06/2027).']);
});

it('active l\'année suivante après la fin de l\'année en cours et archive l\'ancienne', function () {
    $ancienne = creerAnneeAuxEtoiles($this, 2026);
    $suivante = creerAnneeAuxEtoiles($this, 2027);
    $this->travelTo('2027-06-19 08:00:00');

    $this->postJson("/api/v1/etoiles/annees/{$suivante['id']}/activer")->assertOk()->assertJsonPath('data.statut', 'active');

    $statuts = AnneeScolaire::withoutGlobalScopes()->pluck('statut', 'id');
    expect($statuts[$ancienne['id']])->toBe('archivee')
        ->and($statuts[$suivante['id']])->toBe('active');

    // L'année archivée ne change plus.
    $this->putJson("/api/v1/etoiles/annees/{$ancienne['id']}/sequences", ['sequences' => calendrier(2026)])
        ->assertConflict()
        ->assertExactJson(['message' => 'L\'année 2026-2027 est archivée : ses dates ne changent plus.']);
});

it('n\'active que l\'année en préparation', function () {
    $active = creerAnneeAuxEtoiles($this, 2026);

    $this->postJson("/api/v1/etoiles/annees/{$active['id']}/activer")
        ->assertConflict()
        ->assertExactJson(['message' => 'Seule l\'année en préparation peut devenir l\'année active.']);
});

// ─── MySQL garde les règles même sans passer par l'API ─────────────────────

it('laisse MySQL refuser deux années actives dans la même école', function () {
    creerAnneeAuxEtoiles($this, 2026);

    ecole()->dans($this->etoiles->id, fn () => AnneeScolaire::create([
        'libelle' => '2030-2031', 'date_debut' => '2030-09-01', 'date_fin' => '2031-06-30', 'statut' => 'active',
    ]));
})->throws(UniqueConstraintViolationException::class, 'uq_annee_active');

it('laisse MySQL refuser une séquence rangée dans le trimestre d\'une autre année', function () {
    $a = creerAnneeAuxEtoiles($this, 2026);
    $b = creerAnneeAuxEtoiles($this, 2027);

    ecole()->dans($this->etoiles->id, fn () => PeriodeScolaire::create([
        'annee_scolaire_id' => $b['id'], 'parent_id' => $a['trimestres'][0]['id'], 'type' => 'sequence',
        'numero' => 1, 'libelle' => 'Intruse', 'date_debut' => '2027-09-01', 'date_fin' => '2027-09-30',
    ]));
})->throws(QueryException::class);
