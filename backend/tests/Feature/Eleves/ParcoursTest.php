<?php

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Eleves\Modeles\Eleve;
use App\Domaines\Structure\Actions\CreerAnneeScolaire;
use App\Domaines\Structure\Modeles\Niveau;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\Sanctum;

/*
 * Étape 2c — parcours d'un élève pendant l'année (décision 072) :
 * changement de classe, départ, départ annulé, décisions de fin d'année,
 * suppression d'une fiche créée par erreur. Numéros inventés.
 */

const URL_INSCRIPTIONS_PAR = '/api/v1/etoiles/inscriptions';

beforeEach(function () {
    preparerCatalogue();
    $this->travelTo('2026-05-04 10:00:00');
    $this->etoiles = creerEcole(['nom' => 'Collège Les Étoiles', 'slug' => 'etoiles', 'code' => 'CBE', 'type' => 'secondaire_general', 'sous_systeme' => 'francophone']);
    $this->lundi = creerEcole(['nom' => 'Lycée du Lundi', 'slug' => 'lundi', 'code' => 'LDL', 'type' => 'secondaire_general', 'sous_systeme' => 'francophone']);

    [$this->an1, $this->an2] = ecole()->dans($this->etoiles->id, fn () => [
        app(CreerAnneeScolaire::class)->executer('2025-2026', sequencesPar(2025)),
        app(CreerAnneeScolaire::class)->executer('2026-2027', sequencesPar(2026)),
    ]);

    $this->admin = membreDe($this->etoiles, 'administrateur', ['nom' => 'ESSOMBA', 'prenom' => 'Claire']);
    enTantQuePar($this->admin);
    $this->sixiemeA = classePar($this->an1->id, '6e A', '6e', 50);
    $this->sixiemeB = classePar($this->an1->id, '6e B', '6e', 2);
    $this->cinquiemeA = classePar($this->an2->id, '5e A', '5e', 50);

    // Marie en 6e B, Paul et Luc en 6e A, inscrits le 1er septembre.
    $this->marie = inscrirePar($this->sixiemeB, ['prenom' => 'Marie']);
    $this->paul = inscrirePar($this->sixiemeA, ['prenom' => 'Paul', 'sexe' => 'M']);
    $this->luc = inscrirePar($this->sixiemeA, ['prenom' => 'Luc', 'sexe' => 'M']);
});

function sequencesPar(int $debut): array
{
    $fin = $debut + 1;

    return [
        ['debut' => "{$debut}-09-08", 'fin' => "{$debut}-10-16"], ['debut' => "{$debut}-10-19", 'fin' => "{$debut}-12-11"],
        ['debut' => "{$fin}-01-05", 'fin' => "{$fin}-02-12"], ['debut' => "{$fin}-02-15", 'fin' => "{$fin}-03-26"],
        ['debut' => "{$fin}-04-12", 'fin' => "{$fin}-05-14"], ['debut' => "{$fin}-05-17", 'fin' => "{$fin}-06-18"],
    ];
}

function enTantQuePar(Utilisateur $u): void
{
    Sanctum::actingAs($u);
    nouvelleDemande();
}

function classePar(int $anneeId, string $nom, string $niveau, int $capacite): array
{
    $niveauId = Niveau::where(['libelle' => $niveau, 'sous_systeme' => 'francophone', 'enseignement' => 'secondaire_general'])->value('id');

    return test()->postJson('/api/v1/etoiles/classes', [
        'annee_scolaire_id' => $anneeId, 'niveau_id' => $niveauId, 'nom' => $nom, 'capacite' => $capacite,
    ])->assertCreated()->json('data');
}

/** Inscrit un nouvel élève NGONO le 01/09/2025 ; renvoie {inscription, eleve}. */
function inscrirePar(array $classe, array $fiche): array
{
    $reponse = test()->postJson(URL_INSCRIPTIONS_PAR, [
        'annee_scolaire_id' => $classe['annee_scolaire_id'], 'classe_id' => $classe['id'], 'date_inscription' => '2025-09-01',
        'eleve' => [
            'nom' => 'Ngono', 'sexe' => 'F', 'date_naissance' => '2014-03-12', ...$fiche,
            'tuteurs' => [['nom' => 'NGONO', 'prenom' => 'Pauline', 'telephone' => '677123456', 'lien' => 'mere']],
        ],
    ])->assertCreated();

    return ['inscription' => $reponse->json('data.id'), 'eleve' => $reponse->json('data.eleve.id')];
}

function changerPar(int $inscription, array $classe, array $autres = []): TestResponse
{
    return test()->postJson(URL_INSCRIPTIONS_PAR."/{$inscription}/changer-classe", ['classe_id' => $classe['id'], 'motif' => 'Rapprochement avec sa sœur', ...$autres]);
}

function departPar(int $inscription, string $type, array $autres = []): TestResponse
{
    return test()->postJson(URL_INSCRIPTIONS_PAR."/{$inscription}/depart", ['type' => $type, 'motif_sortie' => 'Les parents déménagent à Douala', ...$autres]);
}

function deciderPar(array $classe, array $decisions): TestResponse
{
    return test()->putJson("/api/v1/etoiles/classes/{$classe['id']}/decisions", [
        'decisions' => collect($decisions)->map(fn ($decision, $inscription) => ['inscription_id' => $inscription, 'decision' => $decision])->values()->all(),
    ]);
}

function effectifsPar(): array
{
    return collect(test()->getJson('/api/v1/etoiles/classes?annee='.test()->an1->id)->json('data'))->pluck('effectif', 'nom')->all();
}

// ─── Changement de classe ─────────────────────────────────────────────────

it('fait passer Marie de la 6e B à la 6e A et garde l\'historique', function () {
    $reponse = changerPar($this->marie['inscription'], $this->sixiemeA, ['date_effet' => '2026-01-05'])->assertOk();

    expect($reponse->json('data.classe'))->toBe(['id' => $this->sixiemeA['id'], 'nom' => '6e A'])
        ->and($reponse->json('data.changements'))->toBe([['date_effet' => '2026-01-05', 'de' => '6e B', 'vers' => '6e A', 'motif' => 'Rapprochement avec sa sœur']])
        ->and(effectifsPar())->toMatchArray(['6e A' => 3, '6e B' => 0]);

    $fiche = $this->getJson("/api/v1/etoiles/eleves/{$this->marie['eleve']}")->json('data');
    expect($fiche['classe_actuelle']['nom'])->toBe('6e A')
        ->and($fiche['scolarite'][0]['changements'][0]['de'])->toBe('6e B');
    expect(DB::table('changements_classe')->value('effectue_par'))->toBe($this->admin->id);
});

it('refuse un changement de classe impossible', function () {
    changerPar($this->paul['inscription'], $this->sixiemeA)->assertJsonValidationErrors(['classe_id' => 'NGONO Paul est déjà en 6e A.']);
    changerPar($this->paul['inscription'], $this->cinquiemeA)->assertJsonValidationErrors(['classe_id' => 'Cette classe n\'existe pas en 2025-2026.']);
    changerPar($this->paul['inscription'], $this->sixiemeB, ['motif' => ''])->assertJsonValidationErrors(['motif' => 'Dites pourquoi l\'élève change de classe.']);
    changerPar($this->paul['inscription'], $this->sixiemeB, ['date_effet' => '2025-08-31'])
        ->assertJsonValidationErrors(['date_effet' => 'Cette date est avant son inscription (01/09/2025).']);
    changerPar($this->paul['inscription'], $this->sixiemeB, ['date_effet' => '2026-05-05'])->assertJsonValidationErrors(['date_effet']);

    // La 6e B a 2 places : Marie + Paul, puis plus rien pour Luc.
    changerPar($this->paul['inscription'], $this->sixiemeB, ['date_effet' => '2026-02-01'])->assertOk();
    changerPar($this->luc['inscription'], $this->sixiemeB)->assertConflict()
        ->assertExactJson(['message' => 'La 6e B est pleine : 2 élèves pour 2 places. Choisissez une autre classe ou augmentez sa capacité.']);

    // Pas de retour en arrière avant le dernier changement.
    changerPar($this->paul['inscription'], $this->sixiemeA, ['date_effet' => '2026-01-15'])
        ->assertJsonValidationErrors(['date_effet' => 'Cette date est avant son dernier changement de classe (01/02/2026).']);

    expect(DB::table('changements_classe')->count())->toBe(1);
});

it('garantit dans la base que les deux classes d\'un changement sont de l\'année de l\'inscription', function () {
    $ligne = [
        'etablissement_id' => $this->etoiles->id, 'annee_scolaire_id' => $this->an1->id, 'inscription_id' => $this->paul['inscription'],
        'ancienne_classe_id' => $this->sixiemeA['id'], 'nouvelle_classe_id' => $this->cinquiemeA['id'], 'date_effet' => '2026-01-05', 'motif' => 'Essai',
    ];

    expect(fn () => DB::table('changements_classe')->insert($ligne))->toThrow(QueryException::class)
        ->and(fn () => DB::table('changements_classe')->insert([...$ligne, 'nouvelle_classe_id' => $this->sixiemeA['id']]))->toThrow(QueryException::class)
        ->and(fn () => DB::table('changements_classe')->insert([...$ligne, 'annee_scolaire_id' => $this->an2->id]))->toThrow(QueryException::class);
});

// ─── Départs ──────────────────────────────────────────────────────────────

it('enregistre le transfert de Paul : il libère sa place et ne bouge plus', function () {
    $reponse = departPar($this->paul['inscription'], 'transferee', ['date_sortie' => '2026-03-02'])->assertOk();

    expect($reponse->json('data'))->toMatchArray(['statut' => 'transferee', 'date_sortie' => '2026-03-02', 'motif_sortie' => 'Les parents déménagent à Douala'])
        ->and(Eleve::find($this->paul['eleve'])->statut)->toBe('transfere')
        ->and(effectifsPar()['6e A'])->toBe(1)
        ->and(DB::table('inscriptions')->where('id', $this->paul['inscription'])->value('sortie_par'))->toBe($this->admin->id);

    changerPar($this->paul['inscription'], $this->sixiemeB)->assertConflict()->assertExactJson([
        'message' => 'NGONO Paul n\'est plus en classe pour 2025-2026 (transféré(e) depuis le 02/03/2026) : on ne peut plus changer de classe.',
    ]);
    departPar($this->paul['inscription'], 'abandon')->assertConflict();

    // Il n'apparaît plus parmi les élèves à réinscrire.
    $aReinscrire = $this->getJson(URL_INSCRIPTIONS_PAR.'/a-reinscrire?annee_scolaire_id='.$this->an2->id)->json('data');
    expect(collect($aReinscrire)->pluck('eleve.prenom')->sort()->values()->all())->toBe(['Luc', 'Marie']);
});

it('refuse un départ mal rempli', function () {
    departPar($this->paul['inscription'], 'demenagement')->assertJsonValidationErrors(['type' => 'Type de départ : transferee, abandon ou exclue.']);
    departPar($this->paul['inscription'], 'abandon', ['motif_sortie' => 'non'])->assertJsonValidationErrors(['motif_sortie']);
    departPar($this->paul['inscription'], 'abandon', ['date_sortie' => '2025-08-01'])
        ->assertJsonValidationErrors(['date_sortie' => 'Cette date est avant son inscription (01/09/2025).']);

    expect(Eleve::find($this->paul['eleve'])->statut)->toBe('actif');
});

it('un élève exclu ne revient plus ; un élève qui a abandonné peut se réinscrire l\'année suivante', function () {
    departPar($this->paul['inscription'], 'exclue', ['motif_sortie' => 'Conseil de discipline du 10/04'])->assertOk();
    departPar($this->luc['inscription'], 'abandon')->assertOk();

    expect(Eleve::find($this->paul['eleve'])->statut)->toBe('exclu')->and(Eleve::find($this->luc['eleve'])->statut)->toBe('ancien');

    $this->postJson(URL_INSCRIPTIONS_PAR, ['annee_scolaire_id' => $this->an2->id, 'classe_id' => $this->cinquiemeA['id'], 'eleve_id' => $this->paul['eleve']])
        ->assertConflict();
    $this->postJson(URL_INSCRIPTIONS_PAR, ['annee_scolaire_id' => $this->an2->id, 'classe_id' => $this->cinquiemeA['id'], 'eleve_id' => $this->luc['eleve']])
        ->assertCreated()->assertJsonPath('data.statut_eleve', 'ancien');
    expect(Eleve::find($this->luc['eleve'])->statut)->toBe('actif');

    // Luc est réinscrit pour 2026-2027 : son départ de 2025-2026 ne s'annule plus.
    $this->deleteJson(URL_INSCRIPTIONS_PAR."/{$this->luc['inscription']}/depart")->assertConflict()
        ->assertExactJson(['message' => 'NGONO Luc est déjà réinscrit(e) pour 2026-2027 : on ne change plus 2025-2026.']);
});

it('annule un départ saisi par erreur, s\'il reste une place dans la classe', function () {
    departPar($this->marie['inscription'], 'exclue')->assertOk();

    $this->deleteJson(URL_INSCRIPTIONS_PAR."/{$this->marie['inscription']}/depart")->assertOk()
        ->assertJsonPath('data.statut', 'active')->assertJsonPath('data.date_sortie', null)->assertJsonPath('data.motif_sortie', null);
    expect(Eleve::find($this->marie['eleve'])->statut)->toBe('actif');

    $this->deleteJson(URL_INSCRIPTIONS_PAR."/{$this->marie['inscription']}/depart")->assertConflict()
        ->assertExactJson(['message' => 'NGONO Marie n\'a pas de départ enregistré pour 2025-2026.']);

    // Marie part, Paul et Luc prennent les 2 places de la 6e B : Marie ne peut plus revenir.
    departPar($this->marie['inscription'], 'abandon')->assertOk();
    changerPar($this->paul['inscription'], $this->sixiemeB)->assertOk();
    changerPar($this->luc['inscription'], $this->sixiemeB)->assertOk();
    $this->deleteJson(URL_INSCRIPTIONS_PAR."/{$this->marie['inscription']}/depart")->assertConflict()
        ->assertJsonPath('message', 'La 6e B est pleine : 2 élèves pour 2 places. Choisissez une autre classe ou augmentez sa capacité.');
});

it('ne change plus rien dans une année archivée', function () {
    DB::table('annees_scolaires')->where('id', $this->an1->id)->update(['statut' => 'archivee']);

    departPar($this->paul['inscription'], 'abandon')->assertConflict()
        ->assertExactJson(['message' => 'L\'année 2025-2026 est archivée : on n\'y change plus rien.']);
    changerPar($this->paul['inscription'], $this->sixiemeB)->assertConflict();
});

// ─── Décisions de fin d'année ─────────────────────────────────────────────

it('enregistre les décisions du conseil de la 6e A et s\'en sert pour la réinscription', function () {
    $reponse = deciderPar($this->sixiemeA, [$this->paul['inscription'] => 'redouble', $this->luc['inscription'] => 'exclu'])->assertOk();
    expect(collect($reponse->json('data'))->pluck('decision_fin_annee', 'eleve.prenom')->all())->toBe(['Paul' => 'redouble', 'Luc' => 'exclu']);

    // Une décision se corrige tant que l'élève n'est pas réinscrit.
    deciderPar($this->sixiemeA, [$this->luc['inscription'] => 'admis'])->assertOk();
    deciderPar($this->sixiemeA, [$this->luc['inscription'] => 'exclu'])->assertOk();

    $sixiemeA2 = classePar($this->an2->id, '6e A', '6e', 50);
    $this->postJson(URL_INSCRIPTIONS_PAR, ['annee_scolaire_id' => $this->an2->id, 'classe_id' => $sixiemeA2['id'], 'eleve_id' => $this->paul['eleve']])
        ->assertCreated()->assertJsonPath('data.statut_eleve', 'redoublant');
    $this->postJson(URL_INSCRIPTIONS_PAR, ['annee_scolaire_id' => $this->an2->id, 'classe_id' => $this->cinquiemeA['id'], 'eleve_id' => $this->luc['eleve']])
        ->assertConflict()->assertExactJson(['message' => 'NGONO Luc a été exclu(e) à la fin de 2025-2026 : il ne peut pas être réinscrit.']);

    // Paul est réinscrit : sa décision ne change plus.
    deciderPar($this->sixiemeA, [$this->paul['inscription'] => 'admis'])
        ->assertJsonValidationErrors(['decisions.0.inscription_id' => 'NGONO Paul est déjà réinscrit(e) pour 2026-2027 : on ne change plus sa décision.']);
    deciderPar($this->sixiemeA, [$this->paul['inscription'] => 'redouble'])->assertOk();
});

it('refuse une décision pour un élève hors de la classe, parti, en double, ou avant l\'année', function () {
    departPar($this->luc['inscription'], 'abandon')->assertOk();

    deciderPar($this->sixiemeA, [$this->marie['inscription'] => 'admis', $this->luc['inscription'] => 'admis'])->assertJsonValidationErrors([
        'decisions.0.inscription_id' => 'Cet élève n\'est pas inscrit dans la 6e A.',
        'decisions.1.inscription_id' => 'NGONO Luc n\'est plus dans la classe (abandon) : pas de décision.',
    ]);
    $this->putJson("/api/v1/etoiles/classes/{$this->sixiemeA['id']}/decisions", ['decisions' => [
        ['inscription_id' => $this->paul['inscription'], 'decision' => 'admis'], ['inscription_id' => $this->paul['inscription'], 'decision' => 'redouble'],
    ]])->assertJsonValidationErrors(['decisions.1.inscription_id' => 'Cet élève apparaît deux fois.']);
    deciderPar($this->sixiemeA, [$this->paul['inscription'] => 'passe'])->assertJsonValidationErrors(['decisions.0.decision']);
    deciderPar($this->cinquiemeA, [$this->paul['inscription'] => 'admis'])->assertConflict()
        ->assertExactJson(['message' => 'Les décisions de fin d\'année se prennent pendant l\'année en cours : 2026-2027 n\'est pas l\'année en cours.']);

    expect(DB::table('inscriptions')->whereNotNull('decision_fin_annee')->count())->toBe(0);
});

it('une fois la décision prise ou l\'élève réinscrit, l\'année précédente ne bouge plus', function () {
    deciderPar($this->sixiemeA, [$this->paul['inscription'] => 'admis'])->assertOk();
    changerPar($this->paul['inscription'], $this->sixiemeB)->assertConflict()
        ->assertExactJson(['message' => 'La décision de fin d\'année de NGONO Paul est déjà prise : on ne change plus sa classe.']);
    departPar($this->paul['inscription'], 'abandon')->assertConflict();

    $this->postJson(URL_INSCRIPTIONS_PAR, ['annee_scolaire_id' => $this->an2->id, 'classe_id' => $this->cinquiemeA['id'], 'eleve_id' => $this->marie['eleve']])->assertCreated();
    changerPar($this->marie['inscription'], $this->sixiemeA)->assertConflict()
        ->assertExactJson(['message' => 'NGONO Marie est déjà réinscrit(e) pour 2026-2027 : on ne change plus 2025-2026.']);
});

// ─── Suppression d'une fiche ──────────────────────────────────────────────

it('supprime une fiche créée par erreur, avec son motif, une fois le départ enregistré', function () {
    $url = "/api/v1/etoiles/eleves/{$this->luc['eleve']}";

    // Action grave : le mot de passe doit être retapé avant.
    $this->deleteJson($url, ['motif' => 'Doublon'])->assertStatus(423)->assertJsonPath('confirmation_requise', true);
    confirmerMotDePasse();
    $this->deleteJson($url, ['motif' => 'Doublon'])->assertConflict()->assertExactJson([
        'message' => 'NGONO Luc est inscrit(e) en 6e A pour 2025-2026 : enregistrez d\'abord son départ, puis supprimez la fiche.',
    ]);
    departPar($this->luc['inscription'], 'abandon', ['motif_sortie' => 'Fiche en double'])->assertOk();
    $this->deleteJson($url)->assertJsonValidationErrors(['motif' => 'Dites pourquoi vous supprimez cette fiche.']);

    $this->deleteJson($url, ['motif' => 'Doublon de la fiche de Paul'])->assertNoContent();

    $this->getJson($url)->assertNotFound();
    $supprime = Eleve::withTrashed()->find($this->luc['eleve']);
    expect($supprime->trashed())->toBeTrue()
        ->and($supprime->motif_suppression)->toBe('Doublon de la fiche de Paul')
        ->and($supprime->supprime_par)->toBe($this->admin->id)
        ->and(collect($this->getJson(URL_INSCRIPTIONS_PAR)->json('data'))->pluck('eleve.prenom')->all())->toBe(['Marie', 'Paul'])
        ->and(collect($this->getJson('/api/v1/etoiles/eleves')->json('data'))->pluck('prenom')->sort()->values()->all())->toBe(['Marie', 'Paul']);
});

// ─── Droits et séparation des écoles ──────────────────────────────────────

it('réserve le parcours au droit « inscriptions » et la suppression au droit « eleves »', function () {
    $secretaire = membreDe($this->etoiles, 'secretaire');
    enTantQuePar($secretaire);

    changerPar($this->paul['inscription'], $this->sixiemeB)->assertForbidden();
    departPar($this->paul['inscription'], 'abandon')->assertForbidden();
    deciderPar($this->sixiemeA, [$this->paul['inscription'] => 'admis'])->assertForbidden();
    $this->deleteJson("/api/v1/etoiles/eleves/{$this->paul['eleve']}", ['motif' => 'Doublon'])->assertForbidden();
});

it('ne touche pas aux inscriptions ni aux classes d\'une autre école', function () {
    nouvelleDemande();
    enTantQuePar(membreDe($this->lundi, 'administrateur'));

    $this->postJson("/api/v1/lundi/inscriptions/{$this->paul['inscription']}/depart", ['type' => 'abandon', 'motif_sortie' => 'Essai depuis une autre école'])->assertNotFound();
    $this->putJson("/api/v1/lundi/classes/{$this->sixiemeA['id']}/decisions", ['decisions' => [['inscription_id' => $this->paul['inscription'], 'decision' => 'admis']]])->assertNotFound();
    $this->deleteJson("/api/v1/lundi/eleves/{$this->paul['eleve']}", ['motif' => 'Essai depuis une autre école'])->assertNotFound();

    expect(Eleve::withoutGlobalScopes()->find($this->paul['eleve'])->statut)->toBe('actif');
});
