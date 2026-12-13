<?php

use Illuminate\Support\Facades\DB;
use Tests\Outils\EcoleAvecCours;

/*
 * Décision 083, partie 4 — la fin des dates de saisie.
 * Exemple : saisie de la Séquence 1 du 10/09 au 20/09. M. KAMGA a envoyé la
 * note de Luc (14), tapé celle de Marie (12) sans l'envoyer, rien pour Paul.
 * Dans la nuit du 20 au 21 (commande notes:fermer-saisie, 00h05 à Douala) :
 * Marie part avec 12, Paul reçoit 0 automatique, le relevé est soumis.
 */

uses(EcoleAvecCours::class);

beforeEach(function () {
    $this->preparerEcoleAvecCours();
    $periode = fn (string $type, int $numero) => (int) DB::table('periodes_scolaires')->where('annee_scolaire_id', $this->annee->id)
        ->where('type', $type)->where('numero', $numero)->value('id');
    $this->trimestre1 = $periode('trimestre', 1);
    $this->sequence1 = $periode('sequence', 1);
    $this->mathsId = (int) $this->maths->matiere_id;
});

function fsReglerDates(): void
{
    test()->connecter(test()->admin);
    test()->putJson('/api/v1/etoiles/periodes/'.test()->trimestre1.'/saisie', ['saisie_par' => 'sequence', 'sequences' => [
        ['debut' => '2026-09-10', 'fin' => '2026-09-20'], ['debut' => '2026-10-19', 'fin' => '2026-12-11'],
    ]])->assertOk();
}

/** Luc 14 envoyé, Marie 12 tapée sans être envoyée, Paul sans note. */
function fsPreparerReleve(): int
{
    test()->connecter(test()->kamga);
    $id = (int) test()->postJson('/api/v1/etoiles/matieres/'.test()->mathsId.'/evaluations', [
        'sequence_id' => test()->sequence1, 'type' => 'devoir', 'libelle' => 'Devoir 1', 'date_evaluation' => '2026-09-14',
    ])->assertCreated()->json('data.id');
    $noter = fn (string $prenom, float $note) => test()->putJson("/api/v1/etoiles/evaluations/{$id}/notes", ['notes' => [
        ['inscription_id' => test()->inscriptions[$prenom], 'statut' => 'saisie', 'valeur' => $note],
    ]])->assertOk();

    $noter('Luc', 14);
    test()->postJson('/api/v1/etoiles/releves/'.test()->mathsId.'/'.test()->sequence1.'/soumettre')->assertOk();
    $noter('Marie', 12);

    return $id;
}

/** @return array<string, array{valeur: string, envoyee: bool, zero: bool}> prénom → note */
function fsNotes(int $evaluationId): array
{
    $notes = [];
    foreach (['Luc', 'Marie', 'Paul'] as $prenom) {
        $n = DB::table('notes')->where('evaluation_id', $evaluationId)->where('inscription_id', test()->inscriptions[$prenom])->first();
        if ($n !== null) {
            $notes[$prenom] = ['valeur' => $n->valeur, 'envoyee' => $n->envoyee_at !== null, 'zero' => (bool) $n->zero_automatique];
        }
    }

    return $notes;
}

it('ne touche à rien avant la fin des dates de saisie', function () {
    fsReglerDates();
    $id = fsPreparerReleve();

    $this->alHeureDeDouala('23:30', '2026-09-20');
    $this->artisan('notes:fermer-saisie')->assertSuccessful()->doesntExpectOutputToContain('relevé');

    expect(DB::table('evaluations')->where('id', $id)->value('statut'))->toBe('brouillon')
        ->and(fsNotes($id))->not->toHaveKey('Paul');
});

it('le lendemain de la fin : notes tapées envoyées, 0 automatique pour Paul, relevé soumis', function () {
    fsReglerDates();
    $id = fsPreparerReleve();

    $this->alHeureDeDouala('00:05', '2026-09-21');
    $this->artisan('notes:fermer-saisie')->assertSuccessful()
        ->expectsOutputToContain('1 relevé(s) envoyé(s), 1 zéro(s) automatique(s).');

    expect(fsNotes($id))->toBe([
        'Luc' => ['valeur' => '14.00', 'envoyee' => true, 'zero' => false],
        'Marie' => ['valeur' => '12.00', 'envoyee' => true, 'zero' => false],
        'Paul' => ['valeur' => '0.00', 'envoyee' => true, 'zero' => true],
    ]);
    expect(DB::table('evaluations')->where('id', $id)->first())->statut->toBe('soumise')->soumise_at->not->toBeNull();

    // La secrétaire voit le 0 automatique et peut valider.
    $this->connecter($this->admin);
    $paul = collect($this->getJson('/api/v1/etoiles/releves/'.$this->mathsId.'/'.$this->sequence1)->assertOk()->json('eleves'))
        ->firstWhere('eleve.prenom', 'Paul');
    expect($paul['notes'][0])->toMatchArray(['valeur' => '0.00', 'zero_automatique' => true]);
    $this->postJson('/api/v1/etoiles/releves/'.$this->mathsId.'/'.$this->sequence1.'/valider')->assertOk();

    // Relancer : rien ne change.
    $this->artisan('notes:fermer-saisie')->assertSuccessful()->doesntExpectOutputToContain('relevé');
    expect(DB::table('notes')->where('evaluation_id', $id)->count())->toBe(3)
        ->and(DB::table('evaluations')->where('id', $id)->value('statut'))->toBe('validee');
});

it('ne touche pas un relevé renvoyé « à corriger » ; corriger un 0 automatique enlève la mention', function () {
    fsReglerDates();
    $id = fsPreparerReleve();

    $this->alHeureDeDouala('00:05', '2026-09-21');
    $this->artisan('notes:fermer-saisie')->assertSuccessful();

    // Paul a composé plus tard : la secrétaire renvoie le relevé, M. KAMGA met sa vraie note.
    $this->connecter($this->admin);
    $this->postJson('/api/v1/etoiles/releves/'.$this->mathsId.'/'.$this->sequence1.'/corriger', ['commentaire' => 'Paul a composé le 22/09.'])->assertOk();
    $this->artisan('notes:fermer-saisie')->assertSuccessful()->doesntExpectOutputToContain('relevé');
    expect(DB::table('evaluations')->where('id', $id)->value('statut'))->toBe('rejetee');

    $this->connecter($this->kamga);
    $this->putJson("/api/v1/etoiles/evaluations/{$id}/notes", ['notes' => [
        ['inscription_id' => $this->inscriptions['Paul'], 'statut' => 'saisie', 'valeur' => 11],
    ]])->assertOk();

    expect(fsNotes($id)['Paul'])->toBe(['valeur' => '11.00', 'envoyee' => true, 'zero' => false]);
});

it('ne fait rien si l\'école n\'a pas réglé de dates de saisie', function () {
    $id = fsPreparerReleve();

    $this->alHeureDeDouala('08:00', '2026-10-20'); // séquence 1 finie le 16/10
    $this->artisan('notes:fermer-saisie')->assertSuccessful();

    expect(DB::table('evaluations')->where('id', $id)->value('statut'))->toBe('brouillon')
        ->and(fsNotes($id))->not->toHaveKey('Paul');
});
