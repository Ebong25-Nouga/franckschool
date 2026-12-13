<?php

use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Outils\EcoleAvecCours;

/*
 * Décision 083, parties 3 et 4.
 *  - Une seule évaluation par séquence (2 par trimestre si les dates sont
 *    réglées « Pour le trimestre » : séquence 1, puis séquence 2).
 *  - M. KAMGA envoie ses notes en plusieurs fois : les notes envoyées sont
 *    bloquées pour lui et visibles par la secrétaire ; il ajoute les autres
 *    plus tard. Pour changer une note envoyée, la secrétaire lui renvoie le relevé.
 * Aujourd'hui (horloge des tests) : lundi 14/09/2026, séquence 1 du 07/09 au 16/10.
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
    $this->connecter($this->kamga);
});

function epCreer(int $sequenceId, string $date = '2026-09-25', string $libelle = 'Devoir 1'): TestResponse
{
    return test()->postJson('/api/v1/etoiles/matieres/'.test()->mathsId.'/evaluations', [
        'sequence_id' => $sequenceId, 'type' => 'devoir', 'libelle' => $libelle, 'date_evaluation' => $date,
    ]);
}

/** @param  array<string, float|string>  $notes  prénom → note, ou « aucune » pour effacer */
function epNoter(int $evaluationId, array $notes, ?string $motif = null): TestResponse
{
    $lignes = [];
    foreach ($notes as $prenom => $note) {
        $lignes[] = ['inscription_id' => test()->inscriptions[$prenom], ...(is_string($note) ? ['statut' => $note] : ['statut' => 'saisie', 'valeur' => $note])];
    }

    return test()->putJson("/api/v1/etoiles/evaluations/{$evaluationId}/notes", array_filter(['notes' => $lignes, 'motif' => $motif]));
}

function epEnvoyer(): TestResponse
{
    return test()->postJson('/api/v1/etoiles/releves/'.test()->mathsId.'/'.test()->sequence1.'/soumettre');
}

/** Ce que voit la secrétaire : prénom → valeurs des notes envoyées. */
function epVuParLaSecretaire(): array
{
    test()->connecter(test()->admin);
    $eleves = test()->getJson('/api/v1/etoiles/releves/'.test()->mathsId.'/'.test()->sequence1)->assertOk()->json('eleves');
    test()->connecter(test()->kamga);

    $vu = [];
    foreach ($eleves as $e) {
        $vu[$e['eleve']['prenom']] = array_column($e['notes'], 'valeur');
    }

    return $vu;
}

it('refuse une 2e évaluation dans la même séquence, mais accepte la séquence suivante', function () {
    epCreer($this->sequence1)->assertCreated();

    epCreer($this->sequence1, libelle: 'Interrogation')->assertUnprocessable()->assertJsonValidationErrors([
        'sequence_id' => 'Il y a déjà une évaluation pour la Séquence 1 : une seule par séquence. Plusieurs devoirs ? Faites vous-même le calcul et tapez une seule note.',
    ]);
    epCreer($this->sequence2, '2026-10-23')->assertCreated();

    expect(DB::table('evaluations')->where('matiere_id', $this->mathsId)->count())->toBe(2);
});

it('dates réglées pour le trimestre : 2 évaluations, séquence 1 puis séquence 2', function () {
    $this->connecter($this->admin);
    $this->putJson("/api/v1/etoiles/periodes/{$this->trimestre1}/saisie", ['saisie_par' => 'trimestre', 'debut' => '2026-09-07', 'fin' => '2026-12-15'])->assertOk();
    $this->connecter($this->kamga);

    epCreer($this->sequence2, '2026-11-02')->assertUnprocessable()->assertJsonValidationErrors([
        'sequence_id' => "Les dates sont réglées pour tout le 1er trimestre : créez d'abord l'évaluation de la Séquence 1.",
    ]);

    epCreer($this->sequence1, '2026-09-14')->assertCreated();
    epCreer($this->sequence2, '2026-11-02', 'Devoir 2')->assertCreated();
    epCreer($this->sequence1, '2026-09-15', 'Devoir 3')->assertUnprocessable()->assertJsonValidationErrors(['sequence_id' => 'une seule par séquence']);
});

it('envoie une partie des notes : elles sont bloquées, les cases vides restent ouvertes', function () {
    $id = (int) epCreer($this->sequence1)->assertCreated()->json('data.id');
    epNoter($id, ['Luc' => 14, 'Marie' => 12])->assertOk();

    epEnvoyer()->assertOk()
        ->assertJsonPath('data', ['envoyees' => 2, 'manquantes' => 1, 'etat' => 'brouillon'])
        ->assertJsonPath('message', '2 notes envoyées. Il manque encore 1 note : ajoutez-les tant que la saisie est ouverte.');

    // Changer ou effacer une note envoyée : refusé.
    expect(epNoter($id, ['Luc' => 15])->assertStatus(409)->json('message'))
        ->toContain('Luc')->toContain('est déjà envoyée : pour la changer, demandez au secrétariat de vous renvoyer le relevé.');
    epNoter($id, ['Marie' => 'aucune'])->assertStatus(409);
    expect(DB::table('notes')->where('evaluation_id', $id)->where('inscription_id', $this->inscriptions['Luc'])->value('valeur'))->toBe('14.00');

    // L'écran renvoie toute la liste : la même valeur passe sans erreur.
    epNoter($id, ['Luc' => 14, 'Marie' => 12, 'Paul' => 9])->assertOk()
        ->assertJsonPath('data.eleves.0.envoyee', true);

    // Barème et suppression : gelés dès qu'une note est envoyée.
    $this->putJson("/api/v1/etoiles/evaluations/{$id}", ['note_sur' => 40])->assertStatus(409);
    $this->deleteJson("/api/v1/etoiles/evaluations/{$id}")->assertStatus(409);

    // Paul ajouté puis envoyé : tout le monde a sa note → relevé soumis.
    epEnvoyer()->assertOk()
        ->assertJsonPath('data', ['envoyees' => 1, 'manquantes' => 0, 'etat' => 'soumise'])
        ->assertJsonPath('message', 'Relevé soumis à la direction.');
    expect(DB::table('evaluations')->where('id', $id)->value('statut'))->toBe('soumise')
        ->and(DB::table('notes')->where('evaluation_id', $id)->whereNull('envoyee_at')->count())->toBe(0)
        ->and(DB::table('notes')->where('evaluation_id', $id)->where('envoyee_par', $this->kamga->id)->count())->toBe(3);
});

it('montre à la secrétaire les notes envoyées, pas les brouillons', function () {
    $id = (int) epCreer($this->sequence1)->assertCreated()->json('data.id');
    epNoter($id, ['Luc' => 14])->assertOk();
    epEnvoyer()->assertOk();
    epNoter($id, ['Marie' => 12])->assertOk(); // tapée, pas envoyée

    expect(epVuParLaSecretaire())->toMatchArray(['Luc' => ['14.00'], 'Marie' => [], 'Paul' => []]);

    $this->connecter($this->admin);
    $ligne = collect($this->getJson("/api/v1/etoiles/releves?sequence_id={$this->sequence1}")->assertOk()->json('data'))
        ->firstWhere('matiere.id', $this->mathsId);
    expect($ligne)->toMatchArray(['etat' => 'brouillon', 'notes_saisies' => 2, 'notes_envoyees' => 1, 'notes_attendues' => 3]);
});

it('laisse la secrétaire renvoyer un relevé envoyé en partie ; la correction est gardée dans l\'historique', function () {
    $id = (int) epCreer($this->sequence1)->assertCreated()->json('data.id');
    epNoter($id, ['Luc' => 14, 'Marie' => 12])->assertOk();

    // Rien d'envoyé : rien à renvoyer.
    $this->connecter($this->admin);
    $this->postJson('/api/v1/etoiles/releves/'.$this->mathsId.'/'.$this->sequence1.'/corriger', ['commentaire' => 'Vérifiez Luc.'])->assertStatus(409);
    $this->connecter($this->kamga);

    epEnvoyer()->assertOk();

    $this->connecter($this->admin);
    $this->postJson('/api/v1/etoiles/releves/'.$this->mathsId.'/'.$this->sequence1.'/corriger', ['commentaire' => 'La note de Luc semble fausse.'])->assertOk();
    $this->connecter($this->kamga);

    epNoter($id, ['Luc' => 16], 'Copie mal recopiée.')->assertOk();
    expect(DB::table('historique_notes')->where('evaluation_id', $id)->first())
        ->ancienne_valeur->toBe('14.00')
        ->nouvelle_valeur->toBe('16.00')
        ->motif->toBe('Copie mal recopiée.');

    // Renvoyé, mais Paul n'a toujours pas de note : le relevé redevient « en cours » et Luc est rebloqué.
    epEnvoyer()->assertOk()->assertJsonPath('data.etat', 'brouillon');
    expect(DB::table('evaluations')->where('id', $id)->first())->statut->toBe('brouillon')->motif_rejet->toBeNull();
    epNoter($id, ['Luc' => 17])->assertStatus(409);
    expect(epVuParLaSecretaire())->toMatchArray(['Luc' => ['16.00'], 'Marie' => ['12.00']]);
});

it('ne montre pas dans l\'historique une note tapée mais pas encore envoyée', function () {
    // Relevé complet envoyé, puis renvoyé par l'administration.
    $id = (int) epCreer($this->sequence1)->assertCreated()->json('data.id');
    epNoter($id, ['Luc' => 14, 'Marie' => 12, 'Paul' => 9])->assertOk();
    epEnvoyer()->assertOk()->assertJsonPath('data.etat', 'soumise');

    $this->connecter($this->admin);
    $this->postJson('/api/v1/etoiles/releves/'.$this->mathsId.'/'.$this->sequence1.'/corriger', ['commentaire' => 'Vérifiez Luc et Paul.'])->assertOk();
    $this->connecter($this->kamga);

    // Luc est corrigé (note envoyée) ; Paul est effacé puis retapé, sans être renvoyé.
    epNoter($id, ['Luc' => 16], 'Copie mal recopiée.')->assertOk();
    epNoter($id, ['Paul' => 'aucune'], 'Erreur de copie.')->assertOk();
    epNoter($id, ['Paul' => 11], 'Bonne note.')->assertOk();

    $historique = function () {
        $this->connecter($this->admin);
        $lignes = $this->getJson('/api/v1/etoiles/releves/'.$this->mathsId.'/'.$this->sequence1)->assertOk()->json('historique');
        $this->connecter($this->kamga);

        return array_map(fn ($h) => [$h['eleve'], $h['nouveau']['valeur']], $lignes);
    };

    // 3 lignes dans la base, mais l'administration ne voit que Luc tant que Paul n'est pas renvoyé.
    expect(DB::table('historique_notes')->where('evaluation_id', $id)->count())->toBe(3)
        ->and($historique())->toBe([['ABENA Luc', '16.00']]);

    // Une fois renvoyée, la note de Paul apparaît avec son historique.
    epEnvoyer()->assertOk()->assertJsonPath('data.etat', 'soumise');
    expect($historique())->toEqualCanonicalizing([['ABENA Luc', '16.00'], ['OWONA Paul', null], ['OWONA Paul', '11.00']]);
});
