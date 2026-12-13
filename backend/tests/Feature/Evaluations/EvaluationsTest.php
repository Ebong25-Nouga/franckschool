<?php

use App\Domaines\Evaluations\Modeles\Note;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Tests\Outils\EcoleAvecCours;

/*
 * Lot 4a — évaluations et saisie des notes par l'enseignant (décision 061).
 * Exemple : M. KAMGA crée « Devoir 1 » en Mathématiques 4e A, séquence 1,
 * puis saisit Luc 14, Marie 12,5 et Paul 0.
 */

uses(EcoleAvecCours::class);

beforeEach(function () {
    $this->preparerEcoleAvecCours();
    $this->sequence1 = sequenceNumero($this->annee->id, 1);
    $this->mathsId = (int) $this->maths->matiere_id;
    $this->connecter($this->kamga);
});

function sequenceNumero(int $anneeId, int $numero): int
{
    return (int) DB::table('periodes_scolaires')->where('annee_scolaire_id', $anneeId)
        ->where('type', 'sequence')->where('numero', $numero)->value('id');
}

function devoir(array $autres = []): array
{
    return [...['sequence_id' => test()->sequence1, 'type' => 'devoir', 'libelle' => 'Devoir 1', 'date_evaluation' => '2026-09-25'], ...$autres];
}

function creerDevoir(array $autres = []): array
{
    return test()->postJson('/api/v1/etoiles/matieres/'.test()->mathsId.'/evaluations', devoir($autres))->assertCreated()->json('data');
}

it('laisse M. KAMGA créer « Devoir 1 » en brouillon, sur 20 et de poids 1 par défaut', function () {
    $evaluation = creerDevoir();

    expect($evaluation)->toMatchArray([
        'sequence_id' => $this->sequence1, 'type' => 'devoir', 'libelle' => 'Devoir 1', 'date_evaluation' => '2026-09-25',
        'note_sur' => '20.00', 'poids' => '1.00', 'statut' => 'brouillon', 'modifiable' => true,
    ]);
});

it('liste les évaluations de la séquence avec le nombre de notes saisies', function () {
    $e = creerDevoir();
    creerDevoir(['libelle' => 'Interrogation 1', 'type' => 'interrogation', 'date_evaluation' => '2026-09-18']);
    $this->putJson("/api/v1/etoiles/evaluations/{$e['id']}/notes", ['notes' => [
        ['inscription_id' => $this->inscriptions['Luc'], 'statut' => 'saisie', 'valeur' => 14],
    ]])->assertOk();

    $reponse = $this->getJson("/api/v1/etoiles/matieres/{$this->mathsId}/evaluations?sequence_id={$this->sequence1}")->assertOk();

    expect($reponse->json('effectif'))->toBe(3)
        ->and($reponse->json('sequence'))->toMatchArray(['numero' => 1, 'saisie_ouverte' => true])
        ->and($reponse->json('matiere.classe.nom'))->toBe('4e A')
        ->and(array_column($reponse->json('data'), 'libelle'))->toBe(['Interrogation 1', 'Devoir 1'])
        ->and(array_column($reponse->json('data'), 'notes_saisies'))->toBe([0, 1]);
});

it('refuse les évaluations de Mathématiques à toute autre personne que M. KAMGA', function () {
    foreach ([$this->bella, $this->admin, $this->parentMarie] as $personne) {
        $this->connecter($personne);
        $this->postJson("/api/v1/etoiles/matieres/{$this->mathsId}/evaluations", devoir())->assertForbidden();
        $this->getJson("/api/v1/etoiles/matieres/{$this->mathsId}/evaluations?sequence_id={$this->sequence1}")->assertForbidden();
    }

    $this->connecter($this->kamga);
    $e = creerDevoir();
    $this->connecter($this->bella);
    $this->getJson("/api/v1/etoiles/evaluations/{$e['id']}/notes")->assertForbidden();
    $this->putJson("/api/v1/etoiles/evaluations/{$e['id']}/notes", ['notes' => []])->assertForbidden();
    $this->deleteJson("/api/v1/etoiles/evaluations/{$e['id']}")->assertForbidden();
});

it('refuse une période qui n\'est pas une séquence, une date hors séquence et un nom en double', function () {
    $trimestre = (int) DB::table('periodes_scolaires')->where('annee_scolaire_id', $this->annee->id)->where('type', 'trimestre')->value('id');
    $url = "/api/v1/etoiles/matieres/{$this->mathsId}/evaluations";

    $this->postJson($url, devoir(['sequence_id' => $trimestre]))->assertUnprocessable()->assertJsonValidationErrors('sequence_id');
    $this->postJson($url, devoir(['date_evaluation' => '2026-10-20']))->assertUnprocessable()
        ->assertJsonValidationErrors(['date_evaluation' => 'du 07/09/2026 au 16/10/2026']);
    $this->postJson($url, devoir(['type' => 'quiz', 'note_sur' => 0, 'poids' => 11]))->assertUnprocessable()
        ->assertJsonValidationErrors(['type', 'note_sur', 'poids']);

    creerDevoir();
    $this->postJson($url, devoir())->assertUnprocessable()
        ->assertJsonValidationErrors(['libelle' => 'Une évaluation porte déjà ce nom dans cette séquence.']);
});

it('enregistre les notes : Luc 14, Marie 12,5, Paul 0', function () {
    $e = creerDevoir();

    $eleves = $this->putJson("/api/v1/etoiles/evaluations/{$e['id']}/notes", ['notes' => [
        ['inscription_id' => $this->inscriptions['Luc'], 'statut' => 'saisie', 'valeur' => 14],
        ['inscription_id' => $this->inscriptions['Marie'], 'statut' => 'saisie', 'valeur' => 12.5, 'appreciation' => 'Assez bien'],
        ['inscription_id' => $this->inscriptions['Paul'], 'statut' => 'saisie', 'valeur' => 0],
    ]])->assertOk()->json('data.eleves');

    expect(collect($eleves)->map(fn ($l) => [$l['eleve']['prenom'], $l['statut'], $l['valeur']])->all())->toBe([
        ['Luc', 'saisie', '14.00'], ['Marie', 'saisie', '12.50'], ['Paul', 'saisie', '0.00'],
    ])->and($eleves[1]['appreciation'])->toBe('Assez bien');

    $note = ecole()->dans($this->etoiles->id, fn () => Note::where('inscription_id', $this->inscriptions['Luc'])->firstOrFail());
    expect($note->saisie_par)->toBe($this->kamga->id)->and($note->modifie_par)->toBeNull();
});

it('accepte une saisie en plusieurs fois, garde qui a modifié, et « aucune » efface une note', function () {
    $e = creerDevoir();
    $url = "/api/v1/etoiles/evaluations/{$e['id']}/notes";
    $this->putJson($url, ['notes' => [['inscription_id' => $this->inscriptions['Luc'], 'statut' => 'saisie', 'valeur' => 14]]])->assertOk();
    $this->putJson($url, ['notes' => [['inscription_id' => $this->inscriptions['Marie'], 'statut' => 'saisie', 'valeur' => 9]]])->assertOk();
    $this->putJson($url, ['notes' => [
        ['inscription_id' => $this->inscriptions['Luc'], 'statut' => 'saisie', 'valeur' => 15],
        ['inscription_id' => $this->inscriptions['Marie'], 'statut' => 'aucune'],
    ]])->assertOk();

    $notes = ecole()->dans($this->etoiles->id, fn () => Note::orderBy('id')->get());
    expect($notes)->toHaveCount(1)
        ->and($notes[0]->valeur)->toBe('15.00')
        ->and($notes[0]->modifie_par)->toBe($this->kamga->id);
});

it('refuse une note au-dessus du barème, négative, avec trois décimales, ou sans valeur', function () {
    $e = creerDevoir(['note_sur' => 10]);
    $url = "/api/v1/etoiles/evaluations/{$e['id']}/notes";
    $luc = $this->inscriptions['Luc'];

    $this->putJson($url, ['notes' => [['inscription_id' => $luc, 'statut' => 'saisie', 'valeur' => 11]]])
        ->assertUnprocessable()->assertJsonValidationErrors(['notes.0.valeur' => 'La note ne dépasse pas 10.']);
    $this->putJson($url, ['notes' => [['inscription_id' => $luc, 'statut' => 'saisie', 'valeur' => -1]]])->assertUnprocessable();
    $this->putJson($url, ['notes' => [['inscription_id' => $luc, 'statut' => 'saisie', 'valeur' => 8.125]]])->assertUnprocessable();
    $this->putJson($url, ['notes' => [['inscription_id' => $luc, 'statut' => 'saisie']]])->assertUnprocessable();
    $this->putJson($url, ['notes' => [['inscription_id' => $luc, 'statut' => 'aucune', 'valeur' => 5]]])->assertUnprocessable();

    expect(ecole()->dans($this->etoiles->id, fn () => Note::count()))->toBe(0);
});

it('refuse « absent » et « dispense » : une note est toujours un nombre (décision 083)', function () {
    $e = creerDevoir();
    $url = "/api/v1/etoiles/evaluations/{$e['id']}/notes";

    foreach (['absent', 'dispense'] as $statut) {
        $this->putJson($url, ['notes' => [['inscription_id' => $this->inscriptions['Paul'], 'statut' => $statut]]])
            ->assertUnprocessable()->assertJsonValidationErrors(['notes.0.statut' => 'Tapez un nombre, 0 compris.']);
    }

    expect(ecole()->dans($this->etoiles->id, fn () => Note::count()))->toBe(0);
});

it('refuse un élève qui n\'est pas dans la classe, ou présent deux fois', function () {
    $e = creerDevoir();
    $url = "/api/v1/etoiles/evaluations/{$e['id']}/notes";

    $this->putJson($url, ['notes' => [['inscription_id' => 999999, 'statut' => 'saisie', 'valeur' => 10]]])
        ->assertUnprocessable()->assertJsonValidationErrors(['notes.0.inscription_id' => "Cet élève n'est pas inscrit dans cette classe."]);
    $this->putJson($url, ['notes' => [
        ['inscription_id' => $this->inscriptions['Luc'], 'statut' => 'saisie', 'valeur' => 10],
        ['inscription_id' => $this->inscriptions['Luc'], 'statut' => 'saisie', 'valeur' => 12],
    ]])->assertUnprocessable()->assertJsonValidationErrors(['notes.1.inscription_id' => 'Cet élève apparaît deux fois.']);
});

it('laisse effacer, mais pas changer, la note d\'un élève parti de la classe, sans la compter', function () {
    $e = creerDevoir();
    $url = "/api/v1/etoiles/evaluations/{$e['id']}/notes";
    $this->putJson($url, ['notes' => [['inscription_id' => $this->inscriptions['Paul'], 'statut' => 'saisie', 'valeur' => 11]]])->assertOk();
    DB::table('inscriptions')->where('id', $this->inscriptions['Paul'])->update(['statut' => 'transferee']);

    $liste = $this->getJson("/api/v1/etoiles/matieres/{$this->mathsId}/evaluations?sequence_id={$this->sequence1}")->assertOk();
    expect($liste->json('effectif'))->toBe(2)->and($liste->json('data.0.notes_saisies'))->toBe(0);

    $this->putJson($url, ['notes' => [['inscription_id' => $this->inscriptions['Paul'], 'statut' => 'saisie', 'valeur' => 12]]])->assertUnprocessable();
    $this->putJson($url, ['notes' => [['inscription_id' => $this->inscriptions['Paul'], 'statut' => 'aucune']]])->assertOk();

    expect(DB::table('notes')->count())->toBe(0);
});

it('modifie une évaluation, mais pas avec un barème plus petit qu\'une note déjà saisie', function () {
    $e = creerDevoir();
    $this->putJson("/api/v1/etoiles/evaluations/{$e['id']}/notes", ['notes' => [
        ['inscription_id' => $this->inscriptions['Luc'], 'statut' => 'saisie', 'valeur' => 16.5],
    ]])->assertOk();

    $this->putJson("/api/v1/etoiles/evaluations/{$e['id']}", ['note_sur' => 15])
        ->assertUnprocessable()->assertJsonValidationErrors(['note_sur' => 'Une note de 16,5 est déjà saisie']);

    expect($this->putJson("/api/v1/etoiles/evaluations/{$e['id']}", ['libelle' => 'Devoir surveillé 1', 'poids' => 2])
        ->assertOk()->json('data'))->toMatchArray(['libelle' => 'Devoir surveillé 1', 'poids' => '2.00', 'note_sur' => '20.00']);
});

it('supprime une évaluation en brouillon avec ses notes', function () {
    $e = creerDevoir();
    $this->putJson("/api/v1/etoiles/evaluations/{$e['id']}/notes", ['notes' => [
        ['inscription_id' => $this->inscriptions['Luc'], 'statut' => 'saisie', 'valeur' => 14],
    ]])->assertOk();

    $this->deleteJson("/api/v1/etoiles/evaluations/{$e['id']}")->assertNoContent();

    expect(DB::table('evaluations')->count())->toBe(0)->and(DB::table('notes')->count())->toBe(0);
});

it('ne change plus rien quand le relevé est soumis', function () {
    $e = creerDevoir();
    DB::table('evaluations')->where('id', $e['id'])->update(['statut' => 'soumise']);

    $this->putJson("/api/v1/etoiles/evaluations/{$e['id']}/notes", ['notes' => [
        ['inscription_id' => $this->inscriptions['Luc'], 'statut' => 'saisie', 'valeur' => 14],
    ]])->assertConflict()->assertJsonPath('message', 'Ce relevé est déjà soumis : les notes ne changent plus, sauf si une correction est demandée.');
    $this->putJson("/api/v1/etoiles/evaluations/{$e['id']}", ['libelle' => 'Autre'])->assertConflict();
    $this->deleteJson("/api/v1/etoiles/evaluations/{$e['id']}")->assertConflict();
    $this->postJson("/api/v1/etoiles/matieres/{$this->mathsId}/evaluations", devoir(['libelle' => 'Devoir 2']))->assertConflict();

    // Une autre séquence reste libre ; la lecture reste possible.
    $this->postJson("/api/v1/etoiles/matieres/{$this->mathsId}/evaluations", devoir([
        'libelle' => 'Devoir 2', 'sequence_id' => sequenceNumero($this->annee->id, 2), 'date_evaluation' => '2026-10-23',
    ]))->assertCreated();
    expect($this->getJson("/api/v1/etoiles/evaluations/{$e['id']}/notes")->assertOk()->json('data.evaluation.modifiable'))->toBeFalse();
});

it('refuse la saisie quand la séquence est close ou l\'année archivée, mais laisse lire', function () {
    $e = creerDevoir();
    DB::table('periodes_scolaires')->where('id', $this->sequence1)->update(['statut' => 'saisie_close']);

    $this->postJson("/api/v1/etoiles/matieres/{$this->mathsId}/evaluations", devoir(['libelle' => 'Devoir 2']))
        ->assertConflict()->assertJsonPath('message', 'La saisie des notes de la Séquence 1 est close.');
    $this->putJson("/api/v1/etoiles/evaluations/{$e['id']}/notes", ['notes' => []])->assertConflict();
    $this->getJson("/api/v1/etoiles/evaluations/{$e['id']}/notes")->assertOk();
    expect($this->getJson("/api/v1/etoiles/matieres/{$this->mathsId}/evaluations?sequence_id={$this->sequence1}")
        ->assertOk()->json('sequence.saisie_ouverte'))->toBeFalse();

    DB::table('periodes_scolaires')->where('id', $this->sequence1)->update(['statut' => 'ouverte']);
    DB::table('annees_scolaires')->where('id', $this->annee->id)->update(['statut' => 'archivee']);
    $this->putJson("/api/v1/etoiles/evaluations/{$e['id']}/notes", ['notes' => []])
        ->assertConflict()->assertJsonPath('message', "L'année 2026-2027 est archivée : les notes ne changent plus.");
});

it('protège les données dans la base elle-même', function () {
    $e = creerDevoir();
    $ligne = [
        'etablissement_id' => $this->etoiles->id, 'evaluation_id' => $e['id'], 'inscription_id' => $this->inscriptions['Luc'],
        'valeur' => 12, 'statut' => 'saisie', 'created_at' => now(), 'updated_at' => now(),
    ];

    expect(fn () => DB::table('notes')->insert([...$ligne, 'valeur' => null]))->toThrow(QueryException::class)
        ->and(fn () => DB::table('notes')->insert([...$ligne, 'statut' => 'absent']))->toThrow(QueryException::class)
        ->and(fn () => DB::table('notes')->insert([...$ligne, 'statut' => 'absent', 'valeur' => null]))->toThrow(QueryException::class)
        ->and(fn () => DB::table('notes')->insert([...$ligne, 'statut' => 'dispense', 'valeur' => null]))->toThrow(QueryException::class)
        ->and(fn () => DB::table('notes')->insert([...$ligne, 'valeur' => -2]))->toThrow(QueryException::class)
        ->and(fn () => DB::table('notes')->insert([...$ligne, 'etablissement_id' => $this->lundi->id]))->toThrow(QueryException::class)
        ->and(fn () => DB::table('evaluations')->where('id', $e['id'])->update(['statut' => 'publiee']))->toThrow(QueryException::class)
        ->and(fn () => DB::table('evaluations')->where('id', $e['id'])->update(['note_sur' => 0]))->toThrow(QueryException::class);

    DB::table('notes')->insert($ligne);
    expect(fn () => DB::table('notes')->insert($ligne))->toThrow(QueryException::class);
});
