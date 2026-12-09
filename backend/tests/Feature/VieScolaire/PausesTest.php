<?php

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Structure\Actions\CreerAnneeScolaire;
use App\Domaines\Structure\Modeles\Niveau;
use App\Domaines\VieScolaire\Modeles\Cours;
use App\Domaines\VieScolaire\Modeles\Pause;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\Sanctum;

/*
 * Pauses de l'école et « vider une journée » (décision 073).
 * Exemple : au Collège Les Étoiles, la récréation est de 10:15 à 10:30 pour
 * toutes les classes ; la secrétaire la règle dans l'espace Emplois du temps.
 */

const URL_PAU = '/api/v1/etoiles/emplois-du-temps';

beforeEach(function () {
    preparerCatalogue();
    $this->travelTo('2026-09-14 10:00:00');
    $this->etoiles = creerEcole(['nom' => 'Collège Les Étoiles', 'slug' => 'etoiles', 'type' => 'secondaire_general', 'sous_systeme' => 'francophone']);
    $this->lundi = creerEcole(['nom' => 'Lycée du Lundi', 'slug' => 'lundi', 'type' => 'secondaire_general', 'sous_systeme' => 'francophone']);
    $this->annee = ecole()->dans($this->etoiles->id, fn () => app(CreerAnneeScolaire::class)->executer('2026-2027', [
        ['debut' => '2026-09-07', 'fin' => '2026-10-16'], ['debut' => '2026-10-19', 'fin' => '2026-12-11'],
        ['debut' => '2027-01-04', 'fin' => '2027-02-12'], ['debut' => '2027-02-15', 'fin' => '2027-03-26'],
        ['debut' => '2027-04-12', 'fin' => '2027-05-14'], ['debut' => '2027-05-17', 'fin' => '2027-06-18'],
    ]));

    $this->admin = membreDe($this->etoiles, 'administrateur');
    Sanctum::actingAs($this->admin);
    $this->quatriemeA = classePau('4e A', '4e');
    $this->troisiemeB = classePau('3e B', '3e');
    $this->mathsA = matierePau($this->quatriemeA, 'MATH', 'Mathématiques');
    $this->anglaisA = matierePau($this->quatriemeA, 'ANG', 'Anglais');
    $this->mathsB = matierePau($this->troisiemeB, 'MATH', 'Mathématiques');

    $this->secretaire = membreDe($this->etoiles, 'secretaire');
    DB::table('utilisateur_permissions')->insert([
        'etablissement_id' => $this->etoiles->id, 'utilisateur_id' => $this->secretaire->id,
        'permission_id' => DB::table('permissions')->where('code', 'emplois')->value('id'),
    ]);
    enTantQuePau($this->secretaire);
});

function enTantQuePau(Utilisateur $u): void
{
    Sanctum::actingAs($u);
    nouvelleDemande();
}

function classePau(string $nom, string $niveau): array
{
    $niveauId = Niveau::where(['libelle' => $niveau, 'sous_systeme' => 'francophone', 'enseignement' => 'secondaire_general'])->value('id');

    return test()->postJson('/api/v1/etoiles/classes', [
        'annee_scolaire_id' => test()->annee->id, 'niveau_id' => $niveauId, 'nom' => $nom, 'capacite' => 50,
    ])->assertCreated()->json('data');
}

function matierePau(array $classe, string $code, string $nom): array
{
    return test()->postJson("/api/v1/etoiles/classes/{$classe['id']}/matieres", [
        'code' => $code, 'nom' => $nom, 'coefficient' => 4, 'groupe' => 1,
    ])->assertCreated()->json('data');
}

function coursPau(array $matiere, int $jour, string $debut, string $fin): TestResponse
{
    return test()->postJson(URL_PAU, ['matiere_id' => $matiere['id'], 'jour_semaine' => $jour, 'heure_debut' => $debut, 'heure_fin' => $fin]);
}

function pausePau(array $jours, string $debut = '10:15', string $fin = '10:30', ?string $libelle = 'Récréation'): TestResponse
{
    return test()->postJson(URL_PAU.'/pauses', ['jours' => $jours, 'heure_debut' => $debut, 'heure_fin' => $fin, 'libelle' => $libelle]);
}

// ─── Pauses ───────────────────────────────────────────────────────────────

it('ajoute la récréation 10:15 – 10:30 tous les jours, pour toutes les classes de l\'école', function () {
    $reponse = pausePau([1, 2, 3, 4, 5, 6])->assertCreated();

    expect($reponse->json('data'))->toHaveCount(6)
        ->and($reponse->json('data.0'))->toMatchArray(['jour_semaine' => 1, 'jour' => 'lundi', 'heure_debut' => '10:15', 'heure_fin' => '10:30', 'libelle' => 'Récréation']);

    // Elle apparaît sur la grille de chaque classe, et sur la page des pauses.
    foreach ([$this->quatriemeA, $this->troisiemeB] as $classe) {
        expect($this->getJson(URL_PAU."?classe_id={$classe['id']}")->assertOk()->json('pauses'))->toHaveCount(6);
    }
    expect($this->getJson(URL_PAU.'/pauses')->assertOk()->json('data.5.jour'))->toBe('samedi');

    // Sans nom, elle s'appelle « Pause ».
    pausePau([1], '12:30', '13:30', null)->assertCreated()->assertJsonPath('data.0.libelle', 'Pause');
});

it('refuse un cours pendant la pause, mais accepte un cours qui la touche', function () {
    pausePau([1])->assertCreated();

    coursPau($this->mathsA, 1, '09:30', '10:30')->assertConflict()
        ->assertExactJson(['message' => 'C\'est la pause « Récréation » (lundi 10:15 – 10:30) : aucun cours à ce moment.']);
    coursPau($this->mathsB, 1, '10:20', '10:25')->assertConflict();

    coursPau($this->mathsA, 1, '07:30', '10:15')->assertCreated();
    $anglais = coursPau($this->anglaisA, 1, '10:30', '12:00')->assertCreated()->json('data');
    coursPau($this->mathsA, 2, '09:30', '10:30')->assertCreated(); // mardi : pas de pause

    // Déplacer un cours dans la pause est refusé aussi.
    $this->putJson(URL_PAU."/{$anglais['id']}", ['matiere_id' => $this->anglaisA['id'], 'jour_semaine' => 1, 'heure_debut' => '10:00', 'heure_fin' => '11:00'])
        ->assertConflict();

    expect(Cours::count())->toBe(3);
});

it('refuse une pause qui tombe sur des cours déjà placés ou sur une autre pause', function () {
    coursPau($this->mathsA, 1, '09:30', '10:30')->assertCreated();
    coursPau($this->mathsB, 1, '10:00', '11:00')->assertCreated();

    pausePau([1])->assertConflict()->assertExactJson([
        'message' => 'Des cours tombent pendant cette pause (lundi 10:15 – 10:30) : 4e A Mathématiques 09:30 – 10:30, 3e B Mathématiques 10:00 – 11:00. Déplacez-les d\'abord.',
    ]);
    // Tout ou rien : le samedi a un cours à 10:00, donc la pause du mardi
    // n'est pas créée non plus.
    coursPau($this->mathsA, 6, '10:00', '11:00')->assertCreated();
    pausePau([2, 6])->assertConflict();
    expect(Pause::count())->toBe(0);

    pausePau([2])->assertCreated();
    pausePau([2], '10:20', '10:40')->assertConflict()
        ->assertExactJson(['message' => 'Il y a déjà une pause à ce moment : Récréation, mardi 10:15 – 10:30.']);

    // Les cours d'une année archivée ne gênent plus.
    DB::table('annees_scolaires')->where('id', $this->annee->id)->update(['statut' => 'archivee']);
    pausePau([1])->assertCreated();
});

it('déplace, renomme ou retire une pause', function () {
    $pause = pausePau([1])->assertCreated()->json('data.0');
    coursPau($this->mathsA, 1, '10:30', '11:30')->assertCreated();

    $this->putJson(URL_PAU."/pauses/{$pause['id']}", ['jour_semaine' => 1, 'heure_debut' => '10:00', 'heure_fin' => '10:20', 'libelle' => 'Grande récréation'])
        ->assertOk()->assertJson(['data' => ['heure_debut' => '10:00', 'heure_fin' => '10:20', 'libelle' => 'Grande récréation']]);
    $this->putJson(URL_PAU."/pauses/{$pause['id']}", ['jour_semaine' => 1, 'heure_debut' => '10:30', 'heure_fin' => '10:45'])
        ->assertConflict();

    coursPau($this->anglaisA, 1, '10:00', '10:20')->assertConflict();
    $this->deleteJson(URL_PAU."/pauses/{$pause['id']}")->assertNoContent();
    coursPau($this->anglaisA, 1, '10:00', '10:20')->assertCreated();
});

it('refuse une pause mal remplie', function () {
    pausePau([])->assertJsonValidationErrors(['jours' => 'Choisissez au moins un jour.']);
    pausePau([7])->assertJsonValidationErrors(['jours.0' => 'Jour : du lundi au samedi.']);
    pausePau([1, 1])->assertJsonValidationErrors(['jours.1']);
    pausePau([1], '10:30', '10:15')->assertJsonValidationErrors(['heure_fin' => 'L\'heure de fin doit venir après l\'heure de début.']);
    pausePau([1], '05:30', '06:30')->assertJsonValidationErrors(['heure_debut' => 'Les pauses ont lieu entre 06:00 et 20:00.']);
    pausePau([1], '10h15', '10:30')->assertJsonValidationErrors(['heure_debut']);

    expect(Pause::count())->toBe(0);
});

// ─── Vider une journée ────────────────────────────────────────────────────

it('vide le lundi de la 4e A d\'un coup, sans toucher aux autres jours ni aux autres classes', function () {
    coursPau($this->mathsA, 1, '07:30', '09:30')->assertCreated();
    coursPau($this->anglaisA, 1, '09:30', '10:30')->assertCreated();
    coursPau($this->mathsA, 2, '07:30', '09:30')->assertCreated();
    coursPau($this->mathsB, 1, '07:30', '09:30')->assertCreated();

    $this->postJson(URL_PAU.'/vider-journee', ['classe_id' => $this->quatriemeA['id'], 'jour_semaine' => 1])
        ->assertOk()->assertExactJson(['supprimes' => 2]);

    $grille = $this->getJson(URL_PAU."?classe_id={$this->quatriemeA['id']}")->json('data');
    expect(collect($grille)->pluck('jour')->all())->toBe(['mardi'])
        ->and(Cours::onlyTrashed()->count())->toBe(2)
        ->and(Cours::where('classe_id', $this->troisiemeB['id'])->count())->toBe(1);

    // La secrétaire remet les cours du lundi aux heures qu'elle veut.
    coursPau($this->anglaisA, 1, '07:30', '08:30')->assertCreated();

    $this->postJson(URL_PAU.'/vider-journee', ['classe_id' => $this->quatriemeA['id'], 'jour_semaine' => 7])->assertJsonValidationErrors(['jour_semaine']);
    $this->postJson(URL_PAU.'/vider-journee', ['classe_id' => 999999, 'jour_semaine' => 1])
        ->assertJsonValidationErrors(['classe_id' => 'Cette classe n\'existe pas dans votre école.']);

    DB::table('annees_scolaires')->where('id', $this->annee->id)->update(['statut' => 'archivee']);
    $this->postJson(URL_PAU.'/vider-journee', ['classe_id' => $this->quatriemeA['id'], 'jour_semaine' => 1])->assertConflict();
});

// ─── Droits et séparation des écoles ──────────────────────────────────────

it('réserve les pauses et « vider une journée » au droit « emplois » ; tout le monde les voit', function () {
    pausePau([1])->assertCreated();

    foreach ([membreDe($this->etoiles, 'secretaire'), $this->admin] as $sansDroit) {
        enTantQuePau($sansDroit);
        pausePau([2])->assertForbidden();
        $this->postJson(URL_PAU.'/vider-journee', ['classe_id' => $this->quatriemeA['id'], 'jour_semaine' => 1])->assertForbidden();
        $this->getJson(URL_PAU.'/pauses')->assertOk()->assertJsonCount(1, 'data');
    }
});

it('chaque école a ses propres pauses', function () {
    $pause = pausePau([1])->assertCreated()->json('data.0');

    nouvelleDemande();
    $secretaireLundi = membreDe($this->lundi, 'secretaire');
    DB::table('utilisateur_permissions')->insert([
        'etablissement_id' => $this->lundi->id, 'utilisateur_id' => $secretaireLundi->id,
        'permission_id' => DB::table('permissions')->where('code', 'emplois')->value('id'),
    ]);
    enTantQuePau($secretaireLundi);

    $this->getJson('/api/v1/lundi/emplois-du-temps/pauses')->assertOk()->assertJsonCount(0, 'data');
    $this->putJson("/api/v1/lundi/emplois-du-temps/pauses/{$pause['id']}", ['jour_semaine' => 2, 'heure_debut' => '10:00', 'heure_fin' => '10:15'])->assertNotFound();
    $this->deleteJson("/api/v1/lundi/emplois-du-temps/pauses/{$pause['id']}")->assertNotFound();
    $this->postJson('/api/v1/lundi/emplois-du-temps/pauses', ['jours' => [1], 'heure_debut' => '09:00', 'heure_fin' => '09:15'])->assertCreated();
    $this->postJson('/api/v1/lundi/emplois-du-temps/vider-journee', ['classe_id' => $this->quatriemeA['id'], 'jour_semaine' => 1])->assertJsonValidationErrors(['classe_id']);

    // La pause du Lycée du Lundi ne gêne pas le Collège Les Étoiles.
    enTantQuePau($this->secretaire);
    coursPau($this->mathsA, 1, '09:00', '09:15')->assertCreated();
    expect(Pause::withoutGlobalScopes()->where('etablissement_id', $this->etoiles->id)->first()->heure_debut)->toBe('10:15');
});
