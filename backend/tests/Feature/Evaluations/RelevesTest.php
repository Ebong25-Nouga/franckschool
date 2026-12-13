<?php

use App\Domaines\Evaluations\Modeles\HistoriqueNote;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Outils\EcoleAvecCours;

/*
 * Lot 4b — circuit du relevé et historique des notes (décisions 061 et 080).
 * Exemple : M. KAMGA remplit « Devoir 1 » de Mathématiques 4e A (séquence 1),
 * soumet son relevé ; la direction le valide, ou le renvoie pour correction.
 */

uses(EcoleAvecCours::class);

beforeEach(function () {
    $this->preparerEcoleAvecCours();
    $this->sequence1 = (int) DB::table('periodes_scolaires')->where('annee_scolaire_id', $this->annee->id)
        ->where('type', 'sequence')->where('numero', 1)->value('id');
    $this->mathsId = (int) $this->maths->matiere_id;
    $this->connecter($this->kamga);
});

function rvUrl(string $fin = ''): string
{
    return '/api/v1/etoiles/releves/'.test()->mathsId.'/'.test()->sequence1.$fin;
}

function rvDevoir(string $libelle = 'Devoir 1'): int
{
    return (int) test()->postJson('/api/v1/etoiles/matieres/'.test()->mathsId.'/evaluations', [
        'sequence_id' => test()->sequence1, 'type' => 'devoir', 'libelle' => $libelle, 'date_evaluation' => '2026-09-25',
    ])->assertCreated()->json('data.id');
}

function rvNoter(int $evaluationId, array $notes, ?string $motif = null): TestResponse
{
    $lignes = [];
    foreach ($notes as $prenom => $note) {
        $lignes[] = ['inscription_id' => test()->inscriptions[$prenom], ...(is_string($note) ? ['statut' => $note] : ['statut' => 'saisie', 'valeur' => $note])];
    }

    return test()->putJson("/api/v1/etoiles/evaluations/{$evaluationId}/notes", array_filter(['notes' => $lignes, 'motif' => $motif]));
}

/** Devoir 1 rempli (Luc 14, Marie 12,5, Paul 0) puis soumis par M. KAMGA. */
function rvReleveSoumis(): int
{
    $id = rvDevoir();
    rvNoter($id, ['Luc' => 14, 'Marie' => 12.5, 'Paul' => 0])->assertOk();
    test()->postJson(rvUrl('/soumettre'))->assertOk();

    return $id;
}

function rvEtat(): string
{
    test()->connecter(test()->admin);
    $etat = test()->getJson(rvUrl())->assertOk()->json('etat');
    test()->connecter(test()->kamga);

    return $etat;
}

it('refuse un relevé vide ; un envoi incomplet garde le relevé « en cours » et nomme les notes qui manquent', function () {
    $this->postJson(rvUrl('/soumettre'))->assertStatus(409);

    $id = rvDevoir();
    rvNoter($id, ['Luc' => 14])->assertOk();

    // Envoi en partie (décision 083) : la note de Luc part, le relevé reste en cours.
    $this->postJson(rvUrl('/soumettre'))->assertOk()
        ->assertJsonPath('data', ['envoyees' => 1, 'manquantes' => 2, 'etat' => 'brouillon'])
        ->assertJsonPath('message', '1 note envoyée. Il manque encore 2 notes : ajoutez-les tant que la saisie est ouverte.');
    expect(DB::table('evaluations')->where('id', $id)->value('statut'))->toBe('brouillon');

    // Rien de nouveau à envoyer : refus, avec la liste des notes qui manquent.
    $reponse = $this->postJson(rvUrl('/soumettre'))->assertUnprocessable();
    expect($reponse->json('errors.releve.0'))->toContain('Aucune nouvelle note à envoyer')->toContain('Il manque 2 notes')->toContain('Devoir 1');
});

it('soumet un relevé complet : il n\'est plus modifiable et la direction le voit « soumis »', function () {
    $id = rvReleveSoumis();

    $evaluation = DB::table('evaluations')->where('id', $id)->first();
    expect($evaluation->statut)->toBe('soumise')
        ->and($evaluation->soumise_par)->toBe($this->kamga->id)
        ->and($evaluation->soumise_at)->not->toBeNull();

    rvNoter($id, ['Luc' => 15])->assertStatus(409);
    $this->postJson(rvUrl('/soumettre'))->assertStatus(409);
    expect(rvEtat())->toBe('soumise');
});

it('liste « Mes relevés » de M. KAMGA avec leur état et le nombre de notes', function () {
    rvReleveSoumis();

    $reponse = $this->getJson("/api/v1/etoiles/mes-releves?sequence_id={$this->sequence1}")->assertOk();

    expect($reponse->json('data'))->toHaveCount(1)
        ->and($reponse->json('data.0'))->toMatchArray(['etat' => 'soumise', 'evaluations' => 1, 'notes_saisies' => 3, 'notes_attendues' => 3])
        ->and($reponse->json('data.0.matiere.nom'))->toBe('Mathématiques')
        ->and($reponse->json('data.0.enseignant.nom'))->toContain('KAMGA');

    $this->connecter($this->parentMarie);
    $this->getJson("/api/v1/etoiles/mes-releves?sequence_id={$this->sequence1}")->assertForbidden();
});

it('laisse la direction voir tous les relevés de la séquence, même ceux pas encore commencés', function () {
    rvReleveSoumis();
    $this->connecter($this->admin);

    $etats = collect($this->getJson("/api/v1/etoiles/releves?sequence_id={$this->sequence1}")->assertOk()->json('data'))
        ->mapWithKeys(fn ($r) => [$r['matiere']['nom'] => $r['etat']]);

    expect($etats['Mathématiques'])->toBe('soumise')
        ->and($etats['Anglais'])->toBe('a_saisir');
});

it('montre à la direction la fiche du relevé : élèves, notes et évaluations', function () {
    rvReleveSoumis();
    $this->connecter($this->admin);

    $fiche = $this->getJson(rvUrl())->assertOk();

    expect($fiche->json('etat'))->toBe('soumise')
        ->and($fiche->json('evaluations.0.libelle'))->toBe('Devoir 1')
        ->and($fiche->json('eleves'))->toHaveCount(3)
        ->and(collect($fiche->json('eleves'))->firstWhere('eleve.prenom', 'Paul')['notes'][0]['valeur'])->toBe('0.00');
});

it('laisse la direction valider un relevé soumis, même quand la saisie est close', function () {
    $id = rvReleveSoumis();
    DB::table('periodes_scolaires')->where('id', $this->sequence1)->update(['statut' => 'saisie_close']);
    $this->connecter($this->admin);

    $this->postJson(rvUrl('/valider'))->assertOk();

    $evaluation = DB::table('evaluations')->where('id', $id)->first();
    expect($evaluation->statut)->toBe('validee')
        ->and($evaluation->validee_par)->toBe($this->admin->id);
    $this->postJson(rvUrl('/valider'))->assertStatus(409);
});

it('après la clôture de la saisie, laisse la direction renvoyer le relevé et l\'enseignant le corriger', function () {
    $id = rvReleveSoumis();
    DB::table('periodes_scolaires')->where('id', $this->sequence1)->update(['statut' => 'saisie_close']);
    $this->connecter($this->admin);
    $this->postJson(rvUrl('/corriger'), ['commentaire' => 'Luc avait 16.'])->assertOk();

    $this->connecter($this->kamga);
    rvNoter($id, ['Luc' => 16])->assertOk();
    $this->postJson(rvUrl('/soumettre'))->assertOk();

    $this->connecter($this->admin);
    $this->postJson(rvUrl('/valider'))->assertOk();
    $this->postJson(rvUrl('/rouvrir'), ['motif' => 'Réclamation.'])->assertOk();
    expect(DB::table('evaluations')->where('id', $id)->value('statut'))->toBe('rejetee');

    // Un relevé jamais soumis, lui, reste fermé après la clôture.
    $this->connecter($this->bella);
    $this->postJson('/api/v1/etoiles/matieres/'.$this->anglais->matiere_id.'/evaluations', [
        'sequence_id' => $this->sequence1, 'type' => 'devoir', 'libelle' => 'Devoir 1', 'date_evaluation' => '2026-09-25',
    ])->assertStatus(409);
});

it('refuse de valider un relevé qui n\'est pas soumis', function () {
    rvDevoir();
    $this->connecter($this->admin);

    $this->postJson(rvUrl('/valider'))->assertStatus(409);
});

it('renvoie le relevé à l\'enseignant avec un commentaire, puis garde la trace de chaque correction', function () {
    $id = rvReleveSoumis();
    $this->connecter($this->admin);
    $this->postJson(rvUrl('/corriger'))->assertUnprocessable()->assertJsonValidationErrors('commentaire');
    $this->postJson(rvUrl('/corriger'), ['commentaire' => 'Vérifiez la note de Luc.'])->assertOk();

    $this->connecter($this->kamga);
    $liste = $this->getJson("/api/v1/etoiles/mes-releves?sequence_id={$this->sequence1}")->json('data.0');
    expect($liste)->toMatchArray(['etat' => 'a_corriger', 'commentaire' => 'Vérifiez la note de Luc.']);

    rvNoter($id, ['Luc' => 16], 'Erreur de report')->assertOk();
    rvNoter($id, ['Marie' => 12.5])->assertOk();

    $traces = HistoriqueNote::all();
    expect($traces)->toHaveCount(1)
        ->and($traces[0]->inscription_id)->toBe($this->inscriptions['Luc'])
        ->and($traces[0]->ancienne_valeur)->toBe('14.00')
        ->and($traces[0]->nouvelle_valeur)->toBe('16.00')
        ->and($traces[0]->motif)->toBe('Erreur de report')
        ->and($traces[0]->modifie_par)->toBe($this->kamga->id);

    $this->postJson(rvUrl('/soumettre'))->assertOk();
    $this->connecter($this->admin);
    expect($this->getJson(rvUrl())->json('historique.0'))->toMatchArray(['motif' => 'Erreur de report']);
});

it('reprend le commentaire de la direction quand l\'enseignant ne donne pas de motif', function () {
    $id = rvReleveSoumis();
    $this->connecter($this->admin);
    $this->postJson(rvUrl('/corriger'), ['commentaire' => 'Paul était présent.'])->assertOk();

    $this->connecter($this->kamga);
    rvNoter($id, ['Paul' => 9])->assertOk();

    expect(HistoriqueNote::sole())->toMatchArray(['ancienne_valeur' => '0.00', 'nouvelle_valeur' => '9.00', 'motif' => 'Paul était présent.']);
});

it('n\'écrit pas d\'historique avant la première soumission', function () {
    $id = rvDevoir();
    rvNoter($id, ['Luc' => 10])->assertOk();
    rvNoter($id, ['Luc' => 11])->assertOk();

    expect(HistoriqueNote::count())->toBe(0);
});

it('laisse la direction rouvrir un relevé validé, avec un motif', function () {
    $id = rvReleveSoumis();
    $this->connecter($this->admin);
    $this->postJson(rvUrl('/rouvrir'), ['motif' => 'Trop tôt.'])->assertStatus(409);
    $this->postJson(rvUrl('/valider'))->assertOk();

    $this->postJson(rvUrl('/rouvrir'))->assertUnprocessable()->assertJsonValidationErrors('motif');
    $this->postJson(rvUrl('/rouvrir'), ['motif' => 'Réclamation de Marie.'])->assertOk();

    $evaluation = DB::table('evaluations')->where('id', $id)->first();
    expect($evaluation->statut)->toBe('rejetee')
        ->and($evaluation->motif_rejet)->toBe('Réclamation de Marie.')
        ->and($evaluation->validee_at)->toBeNull();
});

it('refuse la suppression et le changement de barème d\'une évaluation déjà soumise', function () {
    $id = rvReleveSoumis();
    $this->connecter($this->admin);
    $this->postJson(rvUrl('/corriger'), ['commentaire' => 'À revoir.'])->assertOk();
    $this->connecter($this->kamga);

    $this->deleteJson("/api/v1/etoiles/evaluations/{$id}")->assertStatus(409);
    $this->putJson("/api/v1/etoiles/evaluations/{$id}", ['note_sur' => 40])->assertStatus(409);
    $this->putJson("/api/v1/etoiles/evaluations/{$id}", ['poids' => 2])->assertStatus(409);
    $this->putJson("/api/v1/etoiles/evaluations/{$id}", ['type' => 'interrogation'])->assertStatus(409);
    $this->putJson("/api/v1/etoiles/evaluations/{$id}", ['libelle' => 'Devoir surveillé 1'])->assertOk();
});

it('réserve le circuit de la direction au droit « notes.valider », et la soumission à l\'enseignant', function () {
    rvReleveSoumis();

    foreach ([$this->kamga, $this->bella, $this->parentMarie] as $personne) {
        $this->connecter($personne);
        $this->getJson("/api/v1/etoiles/releves?sequence_id={$this->sequence1}")->assertForbidden();
        $this->getJson(rvUrl())->assertForbidden();
        $this->postJson(rvUrl('/valider'))->assertForbidden();
        $this->postJson(rvUrl('/rouvrir'), ['motif' => 'x'])->assertForbidden();
    }

    $this->connecter($this->bella);
    $this->postJson(rvUrl('/soumettre'))->assertForbidden();
    $this->connecter($this->admin);
    $this->postJson(rvUrl('/soumettre'))->assertForbidden();
});

it('garde l\'historique intouchable', function () {
    $id = rvReleveSoumis();
    $this->connecter($this->admin);
    $this->postJson(rvUrl('/corriger'), ['commentaire' => 'À revoir.'])->assertOk();
    $this->connecter($this->kamga);
    rvNoter($id, ['Luc' => 15])->assertOk();
    $trace = HistoriqueNote::sole();

    expect(fn () => $trace->update(['motif' => 'autre']))->toThrow(LogicException::class)
        ->and(fn () => $trace->delete())->toThrow(LogicException::class);
});
