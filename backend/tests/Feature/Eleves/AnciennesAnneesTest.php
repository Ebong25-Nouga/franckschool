<?php

use App\Domaines\Structure\Actions\CreerAnneeScolaire;
use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Domaines\Structure\Modeles\Classe;
use App\Domaines\Structure\Modeles\Niveau;
use Laravel\Sanctum\Sanctum;

/*
 * Lot 2 — anciennes années (décision 074) : les années archivées de l'école,
 * en lecture seule. Effectif, taux de réussite, élèves avec leur décision et
 * leur réinscription. Moyennes (lot 4) et recettes (lot 5) : pas encore.
 */

beforeEach(function () {
    preparerCatalogue();
    $this->travelTo('2026-05-04 10:00:00');
    $this->etoiles = creerEcole(['nom' => 'Collège Les Étoiles', 'slug' => 'etoiles', 'code' => 'CBE', 'type' => 'secondaire_general', 'sous_systeme' => 'francophone']);
    $this->lundi = creerEcole(['nom' => 'Lycée du Lundi', 'slug' => 'lundi', 'code' => 'LDL', 'type' => 'secondaire_general', 'sous_systeme' => 'francophone']);

    [$this->an1, $this->an2] = ecole()->dans($this->etoiles->id, fn () => [
        app(CreerAnneeScolaire::class)->executer('2025-2026', sequencesAnc(2025)),
        app(CreerAnneeScolaire::class)->executer('2026-2027', sequencesAnc(2026)),
    ]);

    $this->admin = membreDe($this->etoiles, 'administrateur');
    enTantQueAnc($this->admin);
    $sixieme = classeAnc($this->an1->id, '6e A', '6e');
    $cinquiemeSuivante = classeAnc($this->an2->id, '5e A', '5e');
    $sixiemeSuivante = classeAnc($this->an2->id, '6e A', '6e');

    $this->marie = inscrireAnc($sixieme, 'Marie', 'F');
    $this->paul = inscrireAnc($sixieme, 'Paul', 'M');
    $this->luc = inscrireAnc($sixieme, 'Luc', 'M');
    $this->awa = inscrireAnc($sixieme, 'Awa', 'F');

    test()->putJson("/api/v1/etoiles/classes/{$sixieme['id']}/decisions", ['decisions' => [
        ['inscription_id' => $this->marie['inscription'], 'decision' => 'admis'],
        ['inscription_id' => $this->paul['inscription'], 'decision' => 'redouble'],
        ['inscription_id' => $this->luc['inscription'], 'decision' => 'admis'],
    ]])->assertOk();

    test()->postJson('/api/v1/etoiles/inscriptions', ['annee_scolaire_id' => $this->an2->id, 'classe_id' => $cinquiemeSuivante['id'], 'eleve_id' => $this->marie['eleve']])->assertCreated();
    test()->postJson('/api/v1/etoiles/inscriptions', ['annee_scolaire_id' => $this->an2->id, 'classe_id' => $sixiemeSuivante['id'], 'eleve_id' => $this->paul['eleve']])->assertCreated();

    // L'année 2025-2026 est terminée et archivée ; 2026-2027 est l'année en cours.
    AnneeScolaire::withoutGlobalScopes()->whereKey($this->an1->id)->update(['statut' => 'archivee']);
    AnneeScolaire::withoutGlobalScopes()->whereKey($this->an2->id)->update(['statut' => 'active']);
    enTantQueAnc($this->admin);
});

function sequencesAnc(int $debut): array
{
    $fin = $debut + 1;

    return [
        ['debut' => "{$debut}-09-08", 'fin' => "{$debut}-10-16"], ['debut' => "{$debut}-10-19", 'fin' => "{$debut}-12-11"],
        ['debut' => "{$fin}-01-05", 'fin' => "{$fin}-02-12"], ['debut' => "{$fin}-02-15", 'fin' => "{$fin}-03-26"],
        ['debut' => "{$fin}-04-12", 'fin' => "{$fin}-05-14"], ['debut' => "{$fin}-05-17", 'fin' => "{$fin}-06-18"],
    ];
}

function enTantQueAnc($u): void
{
    Sanctum::actingAs($u);
    nouvelleDemande();
}

function classeAnc(int $anneeId, string $nom, string $niveau): array
{
    $niveauId = Niveau::where(['libelle' => $niveau, 'sous_systeme' => 'francophone', 'enseignement' => 'secondaire_general'])->value('id');

    return test()->postJson('/api/v1/etoiles/classes', [
        'annee_scolaire_id' => $anneeId, 'niveau_id' => $niveauId, 'nom' => $nom, 'capacite' => 50,
    ])->assertCreated()->json('data');
}

function inscrireAnc(array $classe, string $prenom, string $sexe): array
{
    $reponse = test()->postJson('/api/v1/etoiles/inscriptions', [
        'annee_scolaire_id' => $classe['annee_scolaire_id'], 'classe_id' => $classe['id'], 'date_inscription' => '2025-09-01',
        'eleve' => [
            'nom' => 'Ngono', 'prenom' => $prenom, 'sexe' => $sexe, 'date_naissance' => '2014-03-12',
            'tuteurs' => [['nom' => 'NGONO', 'prenom' => 'Pauline', 'telephone' => '677123456', 'lien' => 'mere']],
        ],
    ])->assertCreated();

    return ['inscription' => $reponse->json('data.id'), 'eleve' => $reponse->json('data.eleve.id')];
}

it('liste seulement les années archivées, avec leurs chiffres', function () {
    $this->getJson('/api/v1/etoiles/anciennes-annees')->assertOk()->assertExactJson(['data' => [[
        'id' => $this->an1->id, 'libelle' => '2025-2026', 'date_debut' => '2025-09-08', 'date_fin' => '2026-06-18',
        'effectif' => 4, 'avec_decision' => 3, 'admis' => 2, 'taux_reussite' => 66.7, 'recettes' => null,
    ]]]);
});

it('montre les élèves d’une ancienne année, leur décision et leur réinscription', function () {
    $reponse = $this->getJson("/api/v1/etoiles/anciennes-annees/{$this->an1->id}")->assertOk();

    expect($reponse->json('data.annee.libelle'))->toBe('2025-2026')
        ->and($reponse->json('data.annee.taux_reussite'))->toBe(66.7);

    $eleves = collect($reponse->json('data.eleves'))->keyBy('prenom');
    expect($eleves->keys()->all())->toBe(['Awa', 'Luc', 'Marie', 'Paul'])
        ->and($eleves['Marie'])->toMatchArray(['nom' => 'NGONO', 'classe' => '6e A', 'decision' => 'admis', 'moyenne' => null, 'reinscrit' => true, 'classe_suivante' => '5e A'])
        ->and($eleves['Paul'])->toMatchArray(['decision' => 'redouble', 'reinscrit' => true, 'classe_suivante' => '6e A'])
        ->and($eleves['Luc'])->toMatchArray(['decision' => 'admis', 'reinscrit' => false, 'classe_suivante' => null])
        ->and($eleves['Awa'])->toMatchArray(['decision' => null, 'reinscrit' => false])
        ->and($eleves['Marie']['matricule'])->not->toBeEmpty();
});

it('cherche un élève par nom ou par matricule', function () {
    $marie = collect($this->getJson("/api/v1/etoiles/anciennes-annees/{$this->an1->id}")->json('data.eleves'))->firstWhere('prenom', 'Marie');

    $parNom = $this->getJson("/api/v1/etoiles/anciennes-annees/{$this->an1->id}?recherche=mar")->json('data.eleves');
    $parMatricule = $this->getJson("/api/v1/etoiles/anciennes-annees/{$this->an1->id}?recherche=".urlencode($marie['matricule']))->json('data.eleves');

    expect(array_column($parNom, 'prenom'))->toBe(['Marie'])
        ->and(array_column($parMatricule, 'prenom'))->toBe(['Marie']);
    // Les chiffres de l'année ne dépendent pas de la recherche.
    expect($this->getJson("/api/v1/etoiles/anciennes-annees/{$this->an1->id}?recherche=mar")->json('data.annee.effectif'))->toBe(4);
});

it('refuse l’année en cours : ce n’est pas une ancienne année', function () {
    $this->getJson("/api/v1/etoiles/anciennes-annees/{$this->an2->id}")->assertNotFound();
});

it('cache les anciennes années aux autres écoles et aux personnes sans le droit', function () {
    nouvelleDemande();
    enTantQueAnc(membreDe($this->lundi, 'administrateur'));
    $this->getJson("/api/v1/lundi/anciennes-annees/{$this->an1->id}")->assertNotFound();
    $this->getJson('/api/v1/lundi/anciennes-annees')->assertOk()->assertExactJson(['data' => []]);

    nouvelleDemande();
    enTantQueAnc(membreDe($this->etoiles, 'parent'));
    $this->getJson('/api/v1/etoiles/anciennes-annees')->assertForbidden();
});

it('refuse une recherche trop longue', function () {
    $this->getJson("/api/v1/etoiles/anciennes-annees/{$this->an1->id}?recherche=".str_repeat('a', 81))
        ->assertUnprocessable()->assertJsonValidationErrors(['recherche']);
});

it('garde lisible une ancienne année dont la classe est à la corbeille', function () {
    Classe::withoutGlobalScopes()->where('annee_scolaire_id', $this->an1->id)->get()->each->delete();

    $eleves = $this->getJson("/api/v1/etoiles/anciennes-annees/{$this->an1->id}")->assertOk()->json('data.eleves');

    expect(array_unique(array_column($eleves, 'classe')))->toBe(['6e A']);
});

it('montre une ancienne année sans élève, sans taux de réussite', function () {
    // Une année plus ancienne, archivée, où personne n'a été inscrit.
    ecole()->dans($this->etoiles->id, fn () => AnneeScolaire::forceCreate([
        'libelle' => '2024-2025', 'date_debut' => '2024-09-09', 'date_fin' => '2025-06-20', 'statut' => 'archivee',
    ]));

    $annees = collect($this->getJson('/api/v1/etoiles/anciennes-annees')->json('data'))->keyBy('libelle');

    expect($annees->keys()->all())->toBe(['2025-2026', '2024-2025'])
        ->and($annees['2024-2025'])->toMatchArray(['effectif' => 0, 'avec_decision' => 0, 'admis' => 0, 'taux_reussite' => null]);
});
