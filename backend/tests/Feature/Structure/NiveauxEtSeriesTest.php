<?php

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Structure\Modeles\Niveau;
use App\Domaines\Structure\Modeles\Serie;
use Database\Seeders\NiveauxEtSeriesSeeder;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\Sanctum;

/*
 * Lot 1b — liste des niveaux et des séries (décision 067) : commune à la
 * plateforme, modifiée seulement par le Super Admin ; chaque école ne voit
 * que sa section et son enseignement.
 */

beforeEach(function () {
    preparerCatalogue();
    $this->super = Utilisateur::factory()->superAdmin()->create()->fresh();
});

function libellesDesNiveaux(array $reponse, string $sousSysteme, string $enseignement): array
{
    return collect($reponse['niveaux'])
        ->where('sous_systeme', $sousSysteme)->where('enseignement', $enseignement)
        ->pluck('libelle')->values()->all();
}

// ─── Liste remplie dès l'installation ──────────────────────────────────────

it('remplit les niveaux camerounais, francophones et anglophones, dans l\'ordre', function () {
    Sanctum::actingAs($this->super);

    $liste = $this->getJson('/api/v1/plateforme/niveaux-et-series')->assertOk()->json('data');

    expect(libellesDesNiveaux($liste, 'francophone', 'secondaire_general'))->toBe(['6e', '5e', '4e', '3e', '2nde', '1ère', 'Tle'])
        ->and(libellesDesNiveaux($liste, 'anglophone', 'secondaire_general'))->toBe(['Form 1', 'Form 2', 'Form 3', 'Form 4', 'Form 5', 'Lower Sixth', 'Upper Sixth'])
        ->and(libellesDesNiveaux($liste, 'francophone', 'primaire'))->toBe(['SIL', 'CP', 'CE1', 'CE2', 'CM1', 'CM2'])
        ->and(collect($liste['series'])->where('sous_systeme', 'anglophone')->pluck('libelle')->all())->toBe(['Arts', 'Commercial', 'Science']);

    $quatrieme = Niveau::where('libelle', '4e')->where('enseignement', 'secondaire_general')->first();
    expect($quatrieme->cycle)->toBe('premier');
});

it('ne crée aucun doublon et n\'écrase pas les changements du Super Admin quand on relance le remplissage', function () {
    Niveau::where('libelle', 'Tle')->where('enseignement', 'secondaire_general')->update(['libelle' => 'Terminale']);
    $avant = [Niveau::count(), Serie::count()];

    test()->seed(NiveauxEtSeriesSeeder::class);

    // « Tle » revient comme nouveau niveau ? Non : seul ce qui manque est ajouté,
    // et « Terminale » (renommé) reste tel quel.
    expect(Niveau::where('libelle', 'Terminale')->exists())->toBeTrue()
        ->and(Serie::count())->toBe($avant[1])
        ->and(Niveau::count())->toBe($avant[0] + 1);
});

// ─── Le Super Admin modifie ────────────────────────────────────────────────

it('laisse le Super Admin ajouter une série du technique, visible aussitôt par les écoles techniques', function () {
    Sanctum::actingAs($this->super);

    $this->postJson('/api/v1/plateforme/series', ['sous_systeme' => 'francophone', 'enseignement' => 'secondaire_technique', 'libelle' => 'F4'])
        ->assertCreated()->assertJsonPath('data.libelle', 'F4')->assertJsonPath('data.actif', true);

    $technique = creerEcole(['slug' => 'technique', 'type' => 'secondaire_technique', 'sous_systeme' => 'francophone']);
    nouvelleDemande();
    Sanctum::actingAs(membreDe($technique, 'secretaire'));

    $this->getJson('/api/v1/technique/niveaux')->assertOk()->assertJsonPath('data.series.0.libelle', 'F4');
});

it('laisse le Super Admin renommer, ranger et désactiver un niveau, sans changer sa section', function () {
    Sanctum::actingAs($this->super);
    $niveau = Niveau::where('libelle', 'Form 1')->where('enseignement', 'secondaire_general')->first();

    $this->putJson("/api/v1/plateforme/niveaux/{$niveau->id}", ['libelle' => 'Form One', 'ordre' => 1, 'actif' => false])
        ->assertOk()->assertJsonPath('data.libelle', 'Form One')->assertJsonPath('data.actif', false);

    $this->putJson("/api/v1/plateforme/niveaux/{$niveau->id}", ['sous_systeme' => 'francophone'])->assertOk();
    expect($niveau->fresh()->sous_systeme)->toBe('anglophone');
});

it('refuse deux fois le même niveau dans la même section et le même enseignement', function () {
    Sanctum::actingAs($this->super);

    $this->postJson('/api/v1/plateforme/niveaux', [
        'sous_systeme' => 'francophone', 'enseignement' => 'secondaire_general', 'libelle' => '4e', 'cycle' => 'premier', 'ordre' => 3,
    ])->assertUnprocessable()->assertJsonValidationErrors(['libelle' => 'Ce libellé existe déjà dans cette section et cet enseignement.']);

    // Le même libellé dans le technique est permis.
    $this->postJson('/api/v1/plateforme/niveaux', [
        'sous_systeme' => 'francophone', 'enseignement' => 'secondaire_technique', 'libelle' => '4e', 'cycle' => 'premier', 'ordre' => 8,
    ])->assertCreated();
});

it('refuse une section, un enseignement ou un cycle inconnus', function () {
    Sanctum::actingAs($this->super);

    $this->postJson('/api/v1/plateforme/niveaux', ['sous_systeme' => 'espagnol', 'enseignement' => 'lycee', 'libelle' => 'X', 'cycle' => 'troisieme', 'ordre' => 1])
        ->assertUnprocessable()->assertJsonValidationErrors(['sous_systeme', 'enseignement', 'cycle']);
});

it('ne propose aucune suppression : un niveau se désactive', function () {
    Sanctum::actingAs($this->super);
    $niveau = Niveau::first();

    $this->deleteJson("/api/v1/plateforme/niveaux/{$niveau->id}")->assertStatus(405);
    expect(Niveau::find($niveau->id))->not->toBeNull();
});

it('réserve la modification au Super Admin', function () {
    $ecole = creerEcole(['slug' => 'etoiles']);
    Sanctum::actingAs(membreDe($ecole, 'administrateur'));

    $this->postJson('/api/v1/plateforme/series', ['sous_systeme' => 'francophone', 'enseignement' => 'secondaire_general', 'libelle' => 'Z'])
        ->assertForbidden();
    expect(Serie::where('libelle', 'Z')->exists())->toBeFalse();
});

it('laisse MySQL refuser une section inconnue', function () {
    DB::table('niveaux')->insert(['sous_systeme' => 'espagnol', 'enseignement' => 'primaire', 'libelle' => 'X', 'ordre' => 1]);
})->throws(QueryException::class, 'chk_niveaux_sous_systeme');

// ─── Ce que voit chaque école ──────────────────────────────────────────────

it('montre à chaque école seulement les niveaux de sa section et de son enseignement', function (string $type, string $sousSysteme, array $attendus) {
    $ecole = creerEcole(['slug' => 'ecole', 'type' => $type, 'sous_systeme' => $sousSysteme]);
    Sanctum::actingAs(membreDe($ecole, 'secretaire'));

    $niveaux = $this->getJson('/api/v1/ecole/niveaux')->assertOk()->json('data.niveaux');

    expect(collect($niveaux)->map(fn ($n) => $n['sous_systeme'].'/'.$n['enseignement'])->unique()->sort()->values()->all())->toBe($attendus);
})->with([
    'collège francophone' => ['secondaire_general', 'francophone', ['francophone/secondaire_general']],
    'collège anglophone' => ['secondaire_general', 'anglophone', ['anglophone/secondaire_general']],
    'collège bilingue' => ['secondaire_general', 'bilingue', ['anglophone/secondaire_general', 'francophone/secondaire_general']],
    'école primaire francophone' => ['primaire', 'francophone', ['francophone/primaire']],
    'complexe francophone' => ['complexe', 'francophone', ['francophone/maternelle', 'francophone/primaire', 'francophone/secondaire_general', 'francophone/secondaire_technique']],
]);

it('ne montre plus aux écoles un niveau désactivé', function () {
    Niveau::where('libelle', '6e')->where('enseignement', 'secondaire_general')->update(['actif' => false]);
    $ecole = creerEcole(['slug' => 'etoiles', 'type' => 'secondaire_general', 'sous_systeme' => 'francophone']);
    Sanctum::actingAs(membreDe($ecole, 'professeur'));

    $libelles = collect($this->getJson('/api/v1/etoiles/niveaux')->json('data.niveaux'))->pluck('libelle')->all();

    expect($libelles)->toBe(['5e', '4e', '3e', '2nde', '1ère', 'Tle']);
});
