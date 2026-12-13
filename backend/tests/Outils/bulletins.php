<?php

use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;

/*
 * Outils des tests de bulletins (lot 4c) : relevés validés écrits en base,
 * préparation et publication par l'API. À utiliser avec le trait EcoleAvecCours.
 */

function bnPreparerPeriodes(): void
{
    $t = test();
    $periode = fn (string $type, int $numero) => (int) DB::table('periodes_scolaires')
        ->where('annee_scolaire_id', $t->annee->id)->where('type', $type)->where('numero', $numero)->value('id');
    $t->trimestres = array_combine([1, 2, 3], array_map(fn (int $n) => $periode('trimestre', $n), [1, 2, 3]));
    $t->trimestre1 = $t->trimestres[1];
    $t->sequences = array_combine(range(1, 6), array_map(fn (int $n) => $periode('sequence', $n), range(1, 6)));
}

/**
 * Relevé déjà validé par la direction, écrit directement en base.
 *
 * @param  array<string, float|string>  $notes  prénom → note (ou « absent »)
 */
function bnReleve(string $code, int $sequence, array $notes, float $noteSur = 20, float $poids = 1, string $statut = 'validee', string $libelle = 'Note de séquence'): int
{
    $t = test();
    $matiereId = (int) DB::table('matieres')->where('classe_id', $t->quatriemeA['id'])->where('code', $code)->value('id');
    $evaluationId = DB::table('evaluations')->insertGetId([
        'etablissement_id' => $t->etoiles->id, 'matiere_id' => $matiereId, 'periode_id' => $t->sequences[$sequence],
        'type' => 'devoir', 'libelle' => $libelle, 'date_evaluation' => '2026-10-01', 'note_sur' => $noteSur,
        'poids' => $poids, 'statut' => $statut, 'created_at' => now(), 'updated_at' => now(),
    ]);
    foreach ($notes as $prenom => $note) {
        DB::table('notes')->insert([
            'etablissement_id' => $t->etoiles->id, 'evaluation_id' => $evaluationId, 'inscription_id' => $t->inscriptions[$prenom],
            'statut' => is_string($note) ? $note : 'saisie', 'valeur' => is_string($note) ? null : $note,
            'created_at' => now(), 'updated_at' => now(),
        ]);
    }

    return $evaluationId;
}

/** Les quatre relevés du trimestre 1 : Luc et Marie 13 de moyenne (ex æquo), Paul 6. */
function bnTrimestreComplet(): void
{
    bnReleve('MATH', 1, ['Luc' => 14, 'Marie' => 12, 'Paul' => 8]);
    bnReleve('MATH', 2, ['Luc' => 16, 'Marie' => 12, 'Paul' => 9]);
    bnReleve('ANG', 1, ['Luc' => 10, 'Marie' => 14, 'Paul' => 0]);
    bnReleve('ANG', 2, ['Luc' => 12, 'Marie' => 14, 'Paul' => 7]);
}

function bnPreparer(int $trimestre = 1): TestResponse
{
    return test()->postJson('/api/v1/etoiles/bulletins/preparer', ['classe_id' => test()->quatriemeA['id'], 'trimestre_id' => test()->trimestres[$trimestre]]);
}

/** @return array<string, mixed> le bulletin de l'élève (brouillon par défaut), tel que l'API le montre. */
function bnBulletinDe(string $prenom, string $statut = 'brouillon'): array
{
    $id = DB::table('bulletins')->where('inscription_id', test()->inscriptions[$prenom])->where('statut', $statut)->value('id');

    return test()->getJson("/api/v1/etoiles/bulletins/{$id}")->assertOk()->json('data');
}
function bnPublier(int $trimestre = 1): TestResponse
{
    return test()->postJson('/api/v1/etoiles/bulletins/publier', ['classe_id' => test()->quatriemeA['id'], 'trimestre_id' => test()->trimestres[$trimestre]]);
}

/**
 * Toutes les matières, les deux séquences du trimestre, la même note par élève :
 * la moyenne du trimestre est donc cette note. Exemple : ['Luc' => 12, …].
 *
 * @param  array<string, float>  $notes
 */
function bnTrimestreUniforme(int $trimestre, array $notes): void
{
    foreach (['MATH', 'ANG'] as $code) {
        foreach ([2 * $trimestre - 1, 2 * $trimestre] as $sequence) {
            bnReleve($code, $sequence, $notes);
        }
    }
}

function bnAppreciation(int $bulletinId, string $texte): TestResponse
{
    return test()->putJson("/api/v1/etoiles/bulletins/{$bulletinId}/appreciation", ['appreciation' => $texte]);
}

function bnIdDe(string $prenom, string $statut = 'brouillon'): int
{
    return (int) DB::table('bulletins')->where('inscription_id', test()->inscriptions[$prenom])->where('statut', $statut)->value('id');
}
