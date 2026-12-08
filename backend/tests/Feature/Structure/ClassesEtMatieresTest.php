<?php

use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Domaines\Structure\Actions\CreerAnneeScolaire;
use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Domaines\Structure\Modeles\Classe;
use App\Domaines\Structure\Modeles\Matiere;
use App\Domaines\Structure\Modeles\Niveau;
use App\Domaines\Structure\Modeles\Serie;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\Sanctum;

/*
 * Lot 1b — classes d'une année et matières de chaque classe.
 * Exemple : la 4e A et la 1ère D du Collège Les Étoiles, année 2026-2027.
 */

function niveauId(string $libelle, string $sousSysteme = 'francophone', string $enseignement = 'secondaire_general'): int
{
    return Niveau::where(compact('libelle') + ['sous_systeme' => $sousSysteme, 'enseignement' => $enseignement])->value('id');
}

function serieId(string $libelle, string $sousSysteme = 'francophone'): int
{
    return Serie::where(['libelle' => $libelle, 'sous_systeme' => $sousSysteme, 'enseignement' => 'secondaire_general'])->value('id');
}

/** Année 2026-2027 active dans l'école donnée. */
function anneeActive(Etablissement $ecole, int $debut = 2026): AnneeScolaire
{
    $fin = $debut + 1;

    return ecole()->dans($ecole->id, fn () => app(CreerAnneeScolaire::class)->executer("{$debut}-{$fin}", [
        ['debut' => "{$debut}-09-07", 'fin' => "{$debut}-10-16"], ['debut' => "{$debut}-10-19", 'fin' => "{$debut}-12-11"],
        ['debut' => "{$fin}-01-04", 'fin' => "{$fin}-02-12"], ['debut' => "{$fin}-02-15", 'fin' => "{$fin}-03-26"],
        ['debut' => "{$fin}-04-12", 'fin' => "{$fin}-05-14"], ['debut' => "{$fin}-05-17", 'fin' => "{$fin}-06-18"],
    ]));
}

beforeEach(function () {
    preparerCatalogue();
    $this->travelTo('2026-08-20 10:00:00');
    $this->etoiles = creerEcole(['nom' => 'Collège Les Étoiles', 'slug' => 'etoiles', 'type' => 'secondaire_general', 'sous_systeme' => 'francophone']);
    $this->lundi = creerEcole(['nom' => 'Lycée du Lundi', 'slug' => 'lundi', 'type' => 'secondaire_general', 'sous_systeme' => 'francophone']);
    $this->annee = anneeActive($this->etoiles);
    $this->admin = membreDe($this->etoiles, 'administrateur');
    Sanctum::actingAs($this->admin);
});

function quatriemeA(array $changements = []): array
{
    return array_merge([
        'annee_scolaire_id' => test()->annee->id, 'niveau_id' => niveauId('4e'),
        'nom' => '4e A', 'salle' => 'Salle 8', 'capacite' => 55,
    ], $changements);
}

function creerClasseAuxEtoiles(array $changements = []): array
{
    return test()->postJson('/api/v1/etoiles/classes', quatriemeA($changements))->assertCreated()->json('data');
}

// ─── Classes ───────────────────────────────────────────────────────────────

it('crée la 4e A : niveau, cycle calculé, salle et capacité', function () {
    $classe = creerClasseAuxEtoiles();

    expect($classe)->toMatchArray(['nom' => '4e A', 'salle' => 'Salle 8', 'capacite' => 55, 'serie' => null, 'nombre_matieres' => 0])
        ->and($classe['niveau'])->toMatchArray(['libelle' => '4e', 'cycle' => 'premier']);
});

it('crée la 1ère D avec sa série', function () {
    $classe = creerClasseAuxEtoiles(['niveau_id' => niveauId('1ère'), 'serie_id' => serieId('D'), 'nom' => '1ère D']);

    expect($classe['serie']['libelle'])->toBe('D')
        ->and($classe['niveau']['cycle'])->toBe('second');
});

it('liste les classes de l\'année active, dans l\'ordre des niveaux', function () {
    creerClasseAuxEtoiles(['niveau_id' => niveauId('Tle'), 'serie_id' => serieId('C'), 'nom' => 'Tle C']);
    creerClasseAuxEtoiles(['niveau_id' => niveauId('6e'), 'nom' => '6e B']);
    creerClasseAuxEtoiles(['niveau_id' => niveauId('6e'), 'nom' => '6e A']);

    Sanctum::actingAs(membreDe($this->etoiles, 'professeur'));
    $noms = collect($this->getJson('/api/v1/etoiles/classes')->assertOk()->json('data'))->pluck('nom')->all();

    expect($noms)->toBe(['6e A', '6e B', 'Tle C']);
});

it('refuse deux classes du même nom dans la même année', function () {
    creerClasseAuxEtoiles();

    $this->postJson('/api/v1/etoiles/classes', quatriemeA(['nom' => '  4e   A ']))
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['nom' => 'La classe 4e A existe déjà en 2026-2027.']);
});

it('laisse une autre école avoir sa propre 4e A', function () {
    creerClasseAuxEtoiles();
    nouvelleDemande();
    $anneeLundi = anneeActive($this->lundi);
    nouvelleDemande();
    Sanctum::actingAs(membreDe($this->lundi, 'administrateur'));

    $this->postJson('/api/v1/lundi/classes', quatriemeA(['annee_scolaire_id' => $anneeLundi->id]))->assertCreated();
});

it('vérifie la capacité, entre 1 et 120', function (int $capacite) {
    $this->postJson('/api/v1/etoiles/classes', quatriemeA(['capacite' => $capacite]))
        ->assertUnprocessable()->assertJsonValidationErrors(['capacite' => 'Capacité entre 1 et 120.']);
})->with([0, 121]);

it('refuse un niveau qui n\'est pas celui de l\'école', function () {
    $this->postJson('/api/v1/etoiles/classes', quatriemeA(['niveau_id' => niveauId('Form 1', 'anglophone')]))
        ->assertUnprocessable()->assertJsonValidationErrors(['niveau_id' => 'Ce niveau n\'est pas proposé à votre école.']);

    $this->postJson('/api/v1/etoiles/classes', quatriemeA(['niveau_id' => niveauId('CM2', 'francophone', 'primaire')]))
        ->assertUnprocessable()->assertJsonValidationErrors('niveau_id');
});

it('refuse une série d\'une autre section, et un niveau désactivé', function () {
    $this->postJson('/api/v1/etoiles/classes', quatriemeA(['niveau_id' => niveauId('1ère'), 'serie_id' => serieId('Science', 'anglophone')]))
        ->assertUnprocessable()->assertJsonValidationErrors(['serie_id' => 'Cette série n\'est pas proposée à votre école.']);

    Niveau::whereKey(niveauId('3e'))->update(['actif' => false]);
    $this->postJson('/api/v1/etoiles/classes', quatriemeA(['niveau_id' => niveauId('3e'), 'nom' => '3e A']))
        ->assertUnprocessable()->assertJsonValidationErrors('niveau_id');
});

it('associe niveau et série de la même section dans une école bilingue', function () {
    $bilingue = creerEcole(['slug' => 'bilingue', 'type' => 'secondaire_general', 'sous_systeme' => 'bilingue']);
    $annee = anneeActive($bilingue);
    nouvelleDemande();
    Sanctum::actingAs(membreDe($bilingue, 'administrateur'));
    $donnees = ['annee_scolaire_id' => $annee->id, 'niveau_id' => niveauId('Lower Sixth', 'anglophone'), 'nom' => 'Lower Sixth Science', 'capacite' => 40];

    $this->postJson('/api/v1/bilingue/classes', $donnees + ['serie_id' => serieId('D')])
        ->assertUnprocessable()->assertJsonValidationErrors(['serie_id' => 'La série D ne va pas avec le niveau Lower Sixth.']);

    $this->postJson('/api/v1/bilingue/classes', $donnees + ['serie_id' => serieId('Science', 'anglophone')])->assertCreated();
});

it('modifie la salle et la capacité, sans changer d\'année', function () {
    $classe = creerClasseAuxEtoiles();

    $this->putJson("/api/v1/etoiles/classes/{$classe['id']}", ['salle' => 'Salle 12', 'capacite' => 60])
        ->assertOk()->assertJsonPath('data.salle', 'Salle 12')->assertJsonPath('data.capacite', 60);

    $this->putJson("/api/v1/etoiles/classes/{$classe['id']}", ['annee_scolaire_id' => 999])
        ->assertUnprocessable()->assertJsonValidationErrors(['annee_scolaire_id' => 'Une classe ne change pas d\'année.']);
});

it('garde son niveau à une classe quand le Super Admin le désactive', function () {
    $classe = creerClasseAuxEtoiles();
    Niveau::whereKey(niveauId('4e'))->update(['actif' => false]);

    $this->putJson("/api/v1/etoiles/classes/{$classe['id']}", ['capacite' => 50, 'niveau_id' => niveauId('4e')])->assertOk();
});

it('refuse de toucher aux classes d\'une année archivée', function () {
    $classe = creerClasseAuxEtoiles();
    AnneeScolaire::whereKey($this->annee->id)->update(['statut' => 'archivee']);

    $this->putJson("/api/v1/etoiles/classes/{$classe['id']}", ['capacite' => 40])
        ->assertConflict()->assertExactJson(['message' => 'L\'année 2026-2027 est archivée : ses classes ne changent plus.']);
});

it('réserve la création au droit « classes »', function () {
    $secretaire = membreDe($this->etoiles, 'secretaire');
    Sanctum::actingAs($secretaire);
    $this->postJson('/api/v1/etoiles/classes', quatriemeA())->assertForbidden();

    DB::table('utilisateur_permissions')->insert([
        'etablissement_id' => $this->etoiles->id, 'utilisateur_id' => $secretaire->id,
        'permission_id' => DB::table('permissions')->where('code', 'classes')->value('id'),
    ]);
    nouvelleDemande();
    $this->postJson('/api/v1/etoiles/classes', quatriemeA())->assertCreated();
});

it('ne montre jamais les classes des Étoiles au Lycée du Lundi', function () {
    $classe = creerClasseAuxEtoiles();
    nouvelleDemande();
    Sanctum::actingAs(membreDe($this->lundi, 'administrateur'));

    $this->getJson('/api/v1/lundi/classes')->assertOk()->assertExactJson(['data' => []]);
    nouvelleDemande();
    $this->putJson("/api/v1/lundi/classes/{$classe['id']}", ['capacite' => 1])->assertNotFound();
    nouvelleDemande();
    $this->getJson("/api/v1/lundi/classes/{$classe['id']}/matieres")->assertNotFound();
    nouvelleDemande();
    $this->getJson("/api/v1/lundi/classes?annee={$this->annee->id}")->assertNotFound();
    nouvelleDemande();
    $this->postJson('/api/v1/lundi/classes', quatriemeA())
        ->assertUnprocessable()->assertJsonValidationErrors(['annee_scolaire_id' => 'Année scolaire introuvable.']);

    expect(Classe::withoutGlobalScopes()->find($classe['id'])->capacite)->toBe(55);
});

// ─── Matières ──────────────────────────────────────────────────────────────

it('ajoute les matières de la 4e A et calcule le total des coefficients', function () {
    $classe = creerClasseAuxEtoiles();

    $this->postJson("/api/v1/etoiles/classes/{$classe['id']}/matieres", ['code' => 'math', 'nom' => 'Mathématiques', 'coefficient' => 4, 'groupe' => 2])
        ->assertCreated()->assertJsonPath('data.code', 'MATH')->assertJsonPath('data.coefficient', 4);
    $this->postJson("/api/v1/etoiles/classes/{$classe['id']}/matieres", ['code' => 'FRAN', 'nom' => 'Français', 'coefficient' => 3, 'groupe' => 1])
        ->assertCreated();

    $matieres = $this->getJson("/api/v1/etoiles/classes/{$classe['id']}/matieres")->assertOk()->json('data');
    expect(collect($matieres)->pluck('code')->all())->toBe(['FRAN', 'MATH']);

    $liste = $this->getJson('/api/v1/etoiles/classes')->json('data.0');
    expect($liste['nombre_matieres'])->toBe(2)->and($liste['total_coefficients'])->toEqual(7);
});

it('refuse deux fois le même code dans une classe, mais pas dans deux classes', function () {
    $quatrieme = creerClasseAuxEtoiles();
    $troisieme = creerClasseAuxEtoiles(['niveau_id' => niveauId('3e'), 'nom' => '3e A']);
    $math = ['code' => 'MATH', 'nom' => 'Mathématiques', 'coefficient' => 4, 'groupe' => 2];

    $this->postJson("/api/v1/etoiles/classes/{$quatrieme['id']}/matieres", $math)->assertCreated();
    $this->postJson("/api/v1/etoiles/classes/{$troisieme['id']}/matieres", $math)->assertCreated();
    $this->postJson("/api/v1/etoiles/classes/{$quatrieme['id']}/matieres", ['code' => 'math'] + $math)
        ->assertUnprocessable()->assertJsonValidationErrors(['code' => 'Le code MATH existe déjà dans la 4e A.']);
});

it('vérifie le code, le coefficient et le groupe, en français', function (array $donnees, string $champ, string $message) {
    $classe = creerClasseAuxEtoiles();

    $this->postJson("/api/v1/etoiles/classes/{$classe['id']}/matieres", $donnees + ['code' => 'MATH', 'nom' => 'Mathématiques', 'coefficient' => 4, 'groupe' => 2])
        ->assertUnprocessable()->assertJsonValidationErrors([$champ => $message]);
})->with([
    'code avec chiffres' => [['code' => 'MATH1'], 'code', 'Code de 2 à 6 lettres, exemple : MATH.'],
    'code trop long' => [['code' => 'MATHEMA'], 'code', 'Code de 2 à 6 lettres, exemple : MATH.'],
    'coefficient 0' => [['coefficient' => 0], 'coefficient', 'Coefficient entier entre 1 et 10.'],
    'coefficient 11' => [['coefficient' => 11], 'coefficient', 'Coefficient entier entre 1 et 10.'],
    'coefficient 2,5' => [['coefficient' => 2.5], 'coefficient', 'Coefficient entier entre 1 et 10.'],
    'groupe 4' => [['groupe' => 4], 'groupe', 'Groupe 1, 2 ou 3.'],
]);

it('modifie le coefficient d\'une matière', function () {
    $classe = creerClasseAuxEtoiles();
    $matiere = $this->postJson("/api/v1/etoiles/classes/{$classe['id']}/matieres", ['code' => 'MATH', 'nom' => 'Mathématiques', 'coefficient' => 4, 'groupe' => 2])->json('data');

    $this->putJson("/api/v1/etoiles/classes/{$classe['id']}/matieres/{$matiere['id']}", ['coefficient' => 5])
        ->assertOk()->assertJsonPath('data.coefficient', 5);
});

it('refuse de modifier une matière par l\'adresse d\'une autre classe', function () {
    $quatrieme = creerClasseAuxEtoiles();
    $troisieme = creerClasseAuxEtoiles(['niveau_id' => niveauId('3e'), 'nom' => '3e A']);
    $matiere = $this->postJson("/api/v1/etoiles/classes/{$quatrieme['id']}/matieres", ['code' => 'MATH', 'nom' => 'Mathématiques', 'coefficient' => 4, 'groupe' => 2])->json('data');

    $this->putJson("/api/v1/etoiles/classes/{$troisieme['id']}/matieres/{$matiere['id']}", ['coefficient' => 9])->assertNotFound();
    expect((int) Matiere::find($matiere['id'])->coefficient)->toBe(4);
});

it('réserve les matières au droit « matieres »', function () {
    $classe = creerClasseAuxEtoiles();
    Sanctum::actingAs(membreDe($this->etoiles, 'professeur'));

    $this->getJson("/api/v1/etoiles/classes/{$classe['id']}/matieres")->assertOk();
    $this->postJson("/api/v1/etoiles/classes/{$classe['id']}/matieres", ['code' => 'MATH', 'nom' => 'Maths', 'coefficient' => 4, 'groupe' => 2])->assertForbidden();
});

// ─── MySQL garde les règles même sans passer par l'API ─────────────────────

it('laisse MySQL refuser une matière rattachée à une classe d\'une autre école', function () {
    $classe = creerClasseAuxEtoiles();

    DB::table('matieres')->insert([
        'etablissement_id' => $this->lundi->id, 'classe_id' => $classe['id'],
        'code' => 'MATH', 'nom' => 'Maths', 'coefficient' => 4,
    ]);
})->throws(QueryException::class, 'fk_matieres_classe_meme_ecole');

it('laisse MySQL refuser une capacité de 500 et un coefficient de 20', function () {
    $classe = creerClasseAuxEtoiles();

    expect(fn () => DB::table('classes')->where('id', $classe['id'])->update(['capacite' => 500]))
        ->toThrow(QueryException::class, 'chk_classes_capacite');
    expect(fn () => DB::table('matieres')->insert([
        'etablissement_id' => $this->etoiles->id, 'classe_id' => $classe['id'], 'code' => 'MATH', 'nom' => 'Maths', 'coefficient' => 20,
    ]))->toThrow(QueryException::class, 'chk_matieres_coefficient');
});

it('libère le nom d\'une classe mise à la corbeille', function () {
    $classe = creerClasseAuxEtoiles();
    ecole()->dans($this->etoiles->id, fn () => Classe::find($classe['id'])->delete());
    nouvelleDemande();
    Sanctum::actingAs($this->admin);

    $this->postJson('/api/v1/etoiles/classes', quatriemeA())->assertCreated();
});
