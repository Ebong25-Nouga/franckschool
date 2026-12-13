<?php

use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Tests\Outils\EcoleAvecCours;

/*
 * Lot 4c, étape 1 — calcul des moyennes et des rangs (décision 082).
 * Exemple : 4e A, trimestre 1 (séquences 1 et 2), Mathématiques et Anglais, coefficient 4 chacune.
 */

uses(EcoleAvecCours::class);

beforeEach(function () {
    $this->preparerEcoleAvecCours();
    bnPreparerPeriodes();
});

function bnPreparerPeriodes(): void
{
    $t = test();
    $periode = fn (string $type, int $numero) => (int) DB::table('periodes_scolaires')
        ->where('annee_scolaire_id', $t->annee->id)->where('type', $type)->where('numero', $numero)->value('id');
    $t->trimestre1 = $periode('trimestre', 1);
    $t->sequences = [1 => $periode('sequence', 1), 2 => $periode('sequence', 2)];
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

function bnPreparer(): TestResponse
{
    return test()->postJson('/api/v1/etoiles/bulletins/preparer', ['classe_id' => test()->quatriemeA['id'], 'trimestre_id' => test()->trimestre1]);
}

/** @return array<string, mixed> le bulletin de l'élève (brouillon par défaut), tel que l'API le montre. */
function bnBulletinDe(string $prenom, string $statut = 'brouillon'): array
{
    $id = DB::table('bulletins')->where('inscription_id', test()->inscriptions[$prenom])->where('statut', $statut)->value('id');

    return test()->getJson("/api/v1/etoiles/bulletins/{$id}")->assertOk()->json('data');
}

it('calcule les moyennes par matière, la moyenne générale avec les coefficients, et les rangs ex æquo', function () {
    bnTrimestreComplet();

    bnPreparer()->assertOk()->assertJsonPath('nombre', 3);

    $luc = bnBulletinDe('Luc');
    expect((float) $luc['moyenne_generale'])->toBe(13.0)
        ->and($luc['rang'])->toBe(1)->and($luc['ex_aequo'])->toBeTrue()
        ->and($luc['effectif_classe'])->toBe(3)
        ->and((float) $luc['total_coefficients'])->toBe(8.0)
        ->and((float) $luc['classe_chiffres']['moyenne'])->toBe(10.67)
        ->and((float) $luc['classe_chiffres']['premier'])->toBe(13.0)
        ->and((float) $luc['classe_chiffres']['dernier'])->toBe(6.0)
        ->and((float) $luc['classe_chiffres']['taux_reussite'])->toBe(66.67);

    $maths = collect($luc['lignes'])->firstWhere('matiere', 'Mathématiques');
    expect((float) $maths['moyenne'])->toBe(15.0)
        ->and((float) $maths['total'])->toBe(60.0)
        ->and($maths['rang'])->toBe(1)
        ->and($maths['professeur'])->toContain('KAMGA')
        ->and((float) $maths['min'])->toBe(8.5)
        ->and((float) $maths['max'])->toBe(15.0)
        ->and(array_map('floatval', $maths['sequences']))->toBe([14.0, 16.0]);

    $marie = bnBulletinDe('Marie');
    expect($marie['rang'])->toBe(1)->and($marie['ex_aequo'])->toBeTrue();

    $paul = bnBulletinDe('Paul');
    expect((float) $paul['moyenne_generale'])->toBe(6.0)
        ->and($paul['rang'])->toBe(3)->and($paul['ex_aequo'])->toBeFalse()
        ->and($paul['appreciation'])->toBe('Trimestre insuffisant ; le travail doit être intensifié.');
    expect($luc['appreciation'])->toBe('Trimestre satisfaisant ; des efforts restent à faire.');
});

it('ramène chaque note sur 20, pèse les évaluations, compte le zéro et l\'absence comme 0', function () {
    // Mathématiques, séquence 1 : 7/10 (= 14/20, poids 1) et 10/20 (poids 3) → (14 + 30) ÷ 4 = 11.
    bnReleve('MATH', 1, ['Luc' => 7, 'Marie' => 5, 'Paul' => 0], noteSur: 10, libelle: 'Interrogation');
    bnReleve('MATH', 1, ['Luc' => 10, 'Marie' => 10, 'Paul' => 'absent'], poids: 3, libelle: 'Devoir');
    bnReleve('MATH', 2, ['Luc' => 11, 'Marie' => 10, 'Paul' => 10]);
    bnReleve('ANG', 1, ['Luc' => 10, 'Marie' => 10, 'Paul' => 10]);
    bnReleve('ANG', 2, ['Luc' => 10, 'Marie' => 10, 'Paul' => 10]);

    bnPreparer()->assertOk();

    $sequencesDe = fn (string $prenom) => array_map('floatval', collect(bnBulletinDe($prenom)['lignes'])->firstWhere('matiere', 'Mathématiques')['sequences']);
    expect($sequencesDe('Luc'))->toBe([11.0, 11.0])
        ->and($sequencesDe('Marie'))->toBe([10.0, 10.0])   // (10 + 30) ÷ 4
        ->and($sequencesDe('Paul'))->toBe([0.0, 10.0]);    // 0 et absent comptent 0
});

it('arrondit à 2 chiffres à chaque étape', function () {
    // Mathématiques : (13,33 + 12) ÷ 2 = 12,665 → 12,67 ; Anglais 10.
    bnReleve('MATH', 1, ['Luc' => 4, 'Marie' => 3, 'Paul' => 3], noteSur: 6);
    bnReleve('MATH', 2, ['Luc' => 12, 'Marie' => 10, 'Paul' => 10]);
    bnReleve('ANG', 1, ['Luc' => 10, 'Marie' => 10, 'Paul' => 10]);
    bnReleve('ANG', 2, ['Luc' => 10, 'Marie' => 10, 'Paul' => 10]);

    bnPreparer()->assertOk();

    $luc = bnBulletinDe('Luc');
    $maths = collect($luc['lignes'])->firstWhere('matiere', 'Mathématiques');
    expect(array_map('floatval', $maths['sequences']))->toBe([13.33, 12.0])
        ->and((float) $maths['moyenne'])->toBe(12.67)
        ->and((float) $maths['total'])->toBe(50.68)
        ->and((float) $luc['moyenne_generale'])->toBe(11.34); // (50,68 + 40) ÷ 8 = 11,335
});

it('refuse de préparer tant qu\'un relevé manque ou n\'est pas validé, en disant lequel', function () {
    bnReleve('MATH', 1, ['Luc' => 14, 'Marie' => 12, 'Paul' => 8]);
    bnReleve('MATH', 2, ['Luc' => 14, 'Marie' => 12], statut: 'soumise');
    bnReleve('ANG', 1, ['Luc' => 10, 'Marie' => 14]);

    $erreurs = bnPreparer()->assertUnprocessable()->json('errors.releves');

    $texte = implode("\n", $erreurs);
    expect($erreurs)->toHaveCount(3)
        ->and($texte)->toContain('Mathématiques, Séquence 2 : relevé pas encore validé.')
        ->toContain('Anglais, Séquence 1 : note manquante pour OWONA Paul.')
        ->toContain('Anglais, Séquence 2 : aucune note.');
    expect(DB::table('bulletins')->count())->toBe(0);
});

it('refuse une période qui n\'est pas un trimestre de l\'année de la classe', function () {
    $this->postJson('/api/v1/etoiles/bulletins/preparer', ['classe_id' => $this->quatriemeA['id'], 'trimestre_id' => $this->sequences[1]])
        ->assertUnprocessable()->assertJsonValidationErrors('trimestre_id');
    $this->postJson('/api/v1/etoiles/bulletins/preparer', [])
        ->assertUnprocessable()->assertJsonValidationErrors(['classe_id', 'trimestre_id']);
});

/*
 * Lot 4c, étape 2 — appréciation, publication, versions, espace parent.
 */

function bnPublier(): TestResponse
{
    return test()->postJson('/api/v1/etoiles/bulletins/publier', ['classe_id' => test()->quatriemeA['id'], 'trimestre_id' => test()->trimestre1]);
}

function bnAppreciation(int $bulletinId, string $texte): TestResponse
{
    return test()->putJson("/api/v1/etoiles/bulletins/{$bulletinId}/appreciation", ['appreciation' => $texte]);
}

function bnIdDe(string $prenom, string $statut = 'brouillon'): int
{
    return (int) DB::table('bulletins')->where('inscription_id', test()->inscriptions[$prenom])->where('statut', $statut)->value('id');
}

it('laisse le professeur principal ou la secrétaire changer l\'appréciation, pas un autre enseignant', function () {
    bnTrimestreComplet();
    bnPreparer()->assertOk();
    $id = bnIdDe('Luc');

    // M. KAMGA devient professeur principal de la 4e A.
    $professeurId = DB::table('professeurs')->where('utilisateur_id', $this->kamga->id)->value('id');
    DB::table('classes')->where('id', $this->quatriemeA['id'])->update(['professeur_principal_id' => $professeurId]);

    $this->connecter($this->bella);
    bnAppreciation($id, 'Bien.')->assertForbidden();

    $this->connecter($this->kamga);
    bnAppreciation($id, '  Très bon travail, continuez.  ')->assertOk()->assertJsonPath('data.appreciation', 'Très bon travail, continuez.');
    bnAppreciation($id, str_repeat('a', 256))->assertUnprocessable()->assertJsonValidationErrors('appreciation');
    expect(DB::table('bulletins')->where('id', $id)->value('appreciation_par'))->toBe($this->kamga->id);

    $secretaire = membreDe($this->etoiles, 'secretaire');
    $this->donnerDroit($secretaire, 'bulletins');
    $this->connecter($secretaire);
    bnAppreciation($id, 'Bon trimestre.')->assertOk();
});

it('publie seulement avec le droit « publier », puis l\'appréciation ne change plus', function () {
    bnTrimestreComplet();
    $secretaire = membreDe($this->etoiles, 'secretaire');
    $this->donnerDroit($secretaire, 'bulletins');
    $this->connecter($secretaire);

    bnPublier()->assertForbidden();
    $this->connecter($this->admin);
    bnPublier()->assertStatus(409);               // rien de préparé

    bnPreparer()->assertOk();
    bnPublier()->assertOk()->assertJsonPath('nombre', 3);

    expect(DB::table('bulletins')->where('statut', 'publie')->whereNotNull('publie_at')->count())->toBe(3)
        ->and(DB::table('bulletins')->where('statut', 'brouillon')->count())->toBe(0);
    bnAppreciation(bnIdDe('Luc', 'publie'), 'Autre texte.')->assertStatus(409);
});

it('refuse de publier si une note a changé depuis la préparation', function () {
    bnTrimestreComplet();
    bnPreparer()->assertOk();

    DB::table('notes')->where('inscription_id', $this->inscriptions['Paul'])->where('valeur', 9)->update(['valeur' => 11]);

    bnPublier()->assertStatus(409);
    expect(DB::table('bulletins')->where('statut', 'publie')->count())->toBe(0);
});

it('garde l\'ancienne version : une nouvelle publication remplace la précédente', function () {
    bnTrimestreComplet();
    bnPreparer()->assertOk();
    bnPublier()->assertOk();
    $version1 = bnIdDe('Paul', 'publie');

    // Une note est corrigée après publication : on prépare et on publie de nouveau.
    DB::table('notes')->where('inscription_id', $this->inscriptions['Paul'])->where('valeur', 0)->update(['valeur' => 10]);
    bnPreparer()->assertOk();
    bnPublier()->assertOk();

    $ancienne = DB::table('bulletins')->where('id', $version1)->first();
    $nouvelle = DB::table('bulletins')->where('inscription_id', $this->inscriptions['Paul'])->where('statut', 'publie')->first();
    expect($ancienne->statut)->toBe('remplace')
        ->and($ancienne->remplace_par_id)->toBe($nouvelle->id)
        ->and($nouvelle->version)->toBe(2)
        ->and((float) $nouvelle->moyenne_generale)->toBe(8.5); // Maths 8,5 et Anglais (10 + 7) ÷ 2 = 8,5
});

it('montre au parent seulement les bulletins publiés de son enfant', function () {
    bnTrimestreComplet();
    bnPreparer()->assertOk();

    $url = "/api/v1/etoiles/parent/eleves/{$this->eleves['Marie']}/bulletins";
    $this->connecter($this->parentMarie);
    $this->getJson($url)->assertOk()->assertJsonCount(0, 'data');

    $this->connecter($this->admin);
    bnPublier()->assertOk();

    $this->connecter($this->parentMarie);
    $bulletin = $this->getJson($url)->assertOk()->assertJsonCount(1, 'data')->json('data.0');
    expect((float) $bulletin['moyenne_generale'])->toBe(13.0)
        ->and($bulletin['lignes'])->toHaveCount(2)
        ->and($bulletin)->not->toHaveKey('empreinte_calcul');

    // Pas l'enfant d'un autre parent, pas le détail côté école.
    $this->getJson("/api/v1/etoiles/parent/eleves/{$this->eleves['Luc']}/bulletins")->assertNotFound();
    $this->getJson('/api/v1/etoiles/bulletins/'.bnIdDe('Marie', 'publie'))->assertForbidden();
});

it('ne laisse pas une autre école voir ni publier ces bulletins', function () {
    bnTrimestreComplet();
    bnPreparer()->assertOk();
    $id = bnIdDe('Luc');

    nouvelleDemande();
    $this->connecter(membreDe($this->lundi, 'administrateur'));
    $this->getJson("/api/v1/lundi/bulletins/{$id}")->assertNotFound();
    $this->putJson("/api/v1/lundi/bulletins/{$id}/appreciation", ['appreciation' => 'x'])->assertNotFound();
    $this->postJson('/api/v1/lundi/bulletins/publier', ['classe_id' => $this->quatriemeA['id'], 'trimestre_id' => $this->trimestre1])
        ->assertUnprocessable();
    expect(DB::table('bulletins')->where('statut', 'publie')->count())->toBe(0);
});
