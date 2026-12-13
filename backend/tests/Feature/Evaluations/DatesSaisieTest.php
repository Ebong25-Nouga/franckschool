<?php

use Illuminate\Support\Facades\DB;
use Tests\Outils\EcoleAvecCours;

/*
 * Décision 083, partie 2 — les dates de saisie des notes.
 * Exemple : l'administration fixe « Séquence 1 : du 10/09 au 20/09 ».
 * M. KAMGA saisit ses notes entre ces dates ; le 20/09 au soir, la saisie se
 * ferme d'elle-même. Aujourd'hui (horloge des tests) : lundi 14/09/2026.
 * Séquence 1 du 07/09 au 16/10, séquence 2 du 19/10 au 11/12 (1er trimestre).
 */

uses(EcoleAvecCours::class);

beforeEach(function () {
    $this->preparerEcoleAvecCours();
    $periode = fn (string $type, int $numero) => (int) DB::table('periodes_scolaires')->where('annee_scolaire_id', $this->annee->id)
        ->where('type', $type)->where('numero', $numero)->value('id');
    $this->trimestre1 = $periode('trimestre', 1);
    $this->sequence1 = $periode('sequence', 1);
    $this->sequence2 = $periode('sequence', 2);
    $this->mathsId = (int) $this->maths->matiere_id;
});

function dsRegler(array $corps)
{
    return test()->putJson('/api/v1/etoiles/periodes/'.test()->trimestre1.'/saisie', $corps);
}

function dsParSequence(string $debut1 = '2026-09-10', string $fin1 = '2026-09-20', string $debut2 = '2026-10-19', string $fin2 = '2026-12-11')
{
    return dsRegler(['saisie_par' => 'sequence', 'sequences' => [['debut' => $debut1, 'fin' => $fin1], ['debut' => $debut2, 'fin' => $fin2]]]);
}

function dsCreerDevoir(int $sequenceId, string $date = '2026-09-14')
{
    return test()->postJson('/api/v1/etoiles/matieres/'.test()->mathsId.'/evaluations', [
        'sequence_id' => $sequenceId, 'type' => 'devoir', 'libelle' => 'Devoir 1', 'date_evaluation' => $date,
    ]);
}

function dsNoterLuc(int $evaluationId, float $note = 14)
{
    return test()->putJson("/api/v1/etoiles/evaluations/{$evaluationId}/notes", ['notes' => [
        ['inscription_id' => test()->inscriptions['Luc'], 'statut' => 'saisie', 'valeur' => $note],
    ]]);
}

it('laisse l\'administration fixer des dates par séquence', function () {
    $data = dsParSequence()->assertOk()->json('data');

    expect($data['saisie_par'])->toBe('sequence')
        ->and($data['sequences'][0])->toMatchArray(['numero' => 1, 'dates_saisie' => ['debut' => '2026-09-10', 'fin' => '2026-09-20'], 'saisie_ouverte' => true])
        ->and($data['sequences'][1])->toMatchArray(['numero' => 2, 'dates_saisie' => ['debut' => '2026-10-19', 'fin' => '2026-12-11'], 'saisie_ouverte' => false]);
});

it('laisse l\'administration fixer une seule période pour tout le trimestre', function () {
    $data = dsRegler(['saisie_par' => 'trimestre', 'debut' => '2026-09-07', 'fin' => '2026-12-15'])->assertOk()->json('data');

    expect($data['saisie_par'])->toBe('trimestre')
        ->and(array_column($data['sequences'], 'dates_saisie'))->toBe([
            ['debut' => '2026-09-07', 'fin' => '2026-12-15'], ['debut' => '2026-09-07', 'fin' => '2026-12-15'],
        ])
        ->and(array_column($data['sequences'], 'saisie_ouverte'))->toBe([true, true]);

    // Passer de « trimestre » à « séquence » efface la période du trimestre.
    dsParSequence()->assertOk();
    expect(DB::table('periodes_scolaires')->where('id', $this->trimestre1)->first())
        ->saisie_par->toBe('sequence')->saisie_debut->toBeNull();
});

it('ferme la saisie le soir du dernier jour, toute seule', function () {
    dsParSequence();
    $this->connecter($this->kamga);
    $id = dsCreerDevoir($this->sequence1)->assertCreated()->json('data.id');

    $this->alHeureDeDouala('23:30', '2026-09-20');
    $this->connecter($this->kamga);
    dsNoterLuc($id)->assertOk();

    $this->alHeureDeDouala('00:10', '2026-09-21');
    $this->connecter($this->kamga);
    dsNoterLuc($id, 15)->assertConflict()
        ->assertJsonPath('message', "La saisie des notes de la Séquence 1 s'est fermée le 20/09/2026 au soir.");

    $liste = $this->getJson("/api/v1/etoiles/matieres/{$this->mathsId}/evaluations?sequence_id={$this->sequence1}")->assertOk();
    expect($liste->json('sequence'))->toMatchArray(['saisie_ouverte' => false, 'dates_saisie' => ['debut' => '2026-09-10', 'fin' => '2026-09-20']]);
});

it('refuse la saisie avant le premier jour', function () {
    dsParSequence();
    $this->connecter($this->kamga);

    dsCreerDevoir($this->sequence2, '2026-10-20')->assertConflict()
        ->assertJsonPath('message', 'La saisie des notes de la Séquence 2 ouvre le 19/10/2026.');
});

it('veut une date d\'évaluation dans les dates de saisie', function () {
    dsParSequence();
    $this->connecter($this->kamga);

    dsCreerDevoir($this->sequence1, '2026-09-25')->assertUnprocessable()->assertJsonValidationErrors([
        'date_evaluation' => 'La date doit être dans les dates de saisie de la Séquence 1 (du 10/09/2026 au 20/09/2026).',
    ]);
    dsCreerDevoir($this->sequence1, '2026-09-12')->assertCreated();
});

it('laisse corriger un relevé renvoyé, même après la fermeture', function () {
    dsParSequence();
    $this->connecter($this->kamga);
    $id = dsCreerDevoir($this->sequence1)->assertCreated()->json('data.id');
    DB::table('evaluations')->where('id', $id)->update(['statut' => 'rejetee', 'motif_rejet' => 'Note de Luc à revoir']);

    $this->alHeureDeDouala('08:00', '2026-09-25');
    $this->connecter($this->kamga);

    dsNoterLuc($id, 12)->assertOk();
});

it('rouvre la saisie quand l\'administration repousse la date de fin', function () {
    dsParSequence();
    $this->alHeureDeDouala('08:00', '2026-09-22');
    $this->connecter($this->kamga);
    dsCreerDevoir($this->sequence1, '2026-09-15')->assertConflict();

    $this->connecter($this->admin);
    dsParSequence(fin1: '2026-09-30')->assertOk();
    $this->connecter($this->kamga);

    dsCreerDevoir($this->sequence1, '2026-09-15')->assertCreated();
});

it('refuse des dates mal placées', function () {
    dsParSequence(debut1: '2026-09-01')->assertUnprocessable()
        ->assertJsonValidationErrors(['sequences.0.debut' => 'La saisie ne peut pas ouvrir avant le début (Séquence 1 : 07/09/2026).']);
    dsParSequence(fin1: '2026-09-05')->assertUnprocessable()->assertJsonValidationErrors(['sequences.0.fin' => 'Le dernier jour vient après le premier.']);
    dsRegler(['saisie_par' => 'trimestre', 'debut' => '2026-09-07'])->assertUnprocessable()->assertJsonValidationErrors(['fin']);
    dsRegler(['saisie_par' => 'mois'])->assertUnprocessable()->assertJsonValidationErrors(['saisie_par']);
    $this->putJson("/api/v1/etoiles/periodes/{$this->sequence1}/saisie", ['saisie_par' => 'trimestre', 'debut' => '2026-09-07', 'fin' => '2026-12-15'])
        ->assertNotFound();
});

it('réserve le réglage au droit « notes » et à l\'école', function () {
    $this->connecter($this->kamga);
    dsParSequence()->assertForbidden();

    nouvelleDemande();
    $autre = membreDe($this->lundi, 'administrateur');
    $this->connecter($autre);
    $this->putJson('/api/v1/lundi/periodes/'.$this->trimestre1.'/saisie', ['saisie_par' => 'trimestre', 'debut' => '2026-09-07', 'fin' => '2026-12-15'])
        ->assertNotFound();
});

it('garde l\'ancien comportement quand aucune date n\'est fixée', function () {
    $this->connecter($this->kamga);

    dsCreerDevoir($this->sequence1, '2026-10-01')->assertCreated();
});
