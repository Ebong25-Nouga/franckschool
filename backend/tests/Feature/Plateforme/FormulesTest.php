<?php

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Journal\Modeles\JournalActivite;
use App\Domaines\Plateforme\Modeles\PlanAbonnement;
use App\Domaines\Plateforme\Tarifs;
use Database\Seeders\FormulesSeeder;
use Laravel\Sanctum\Sanctum;

/*
 * Lot 7a — formules et réglages des prix (décision 090, remplace 045).
 * Exemple : Établissement à 40 000 FCFA par mois ; pour 12 mois, 2 mois offerts
 * puis −20 % : 40 000 × 10 × 0,80 = 320 000 FCFA.
 */

const URL_FORMULES = '/api/v1/plateforme/formules';

beforeEach(function () {
    $this->seed(FormulesSeeder::class);
    $this->super = Utilisateur::factory()->superAdmin()->create()->fresh();
});

function formule(string $code): PlanAbonnement
{
    return PlanAbonnement::where('code', $code)->firstOrFail();
}

/** Ce que l'écran envoie : la formule entière, avec un motif. */
function envoiFormule(PlanAbonnement $plan, array $changements = []): array
{
    return array_merge($plan->only(['nom', 'prix_mensuel', 'base_interne_devis', 'personnes_min', 'personnes_max', 'modules', 'actif']),
        ['motif' => 'Ajustement des prix pour la rentrée'], $changements);
}

function envoiReglages(array $changements = []): array
{
    return array_merge(Tarifs::reglages(), ['motif' => 'Nouvelle politique de prix'], $changements);
}

// ─── Le calcul du prix ────────────────────────────────────────────────────

it('calcule le prix selon la durée : −10 %, −15 %, et pour 12 mois 2 mois offerts puis −20 %', function () {
    $r = Tarifs::reglages();

    expect(array_map(fn ($m) => Tarifs::prix(25000, $m, $r), [1, 3, 6, 12]))->toBe([25000, 67500, 127500, 200000])
        ->and(array_map(fn ($m) => Tarifs::prix(40000, $m, $r), [1, 3, 6, 12]))->toBe([40000, 108000, 204000, 320000]);
});

it('refuse une durée qui n\'existe pas (2 mois)', function () {
    Tarifs::prix(40000, 2, Tarifs::reglages());
})->throws(InvalidArgumentException::class);

// ─── Les formules de départ ───────────────────────────────────────────────

it('pose les 3 formules de départ, Établissement à 40 000 FCFA, sans écraser un prix changé ensuite', function () {
    expect(PlanAbonnement::orderBy('ordre')->pluck('prix_mensuel', 'code')->all())
        ->toBe(['essentiel' => 25000, 'etablissement' => 40000, 'premium' => null])
        ->and(formule('premium')->base_interne_devis)->toBe(100000);

    formule('etablissement')->update(['prix_mensuel' => 45000]);
    $this->seed(FormulesSeeder::class);

    expect(formule('etablissement')->prix_mensuel)->toBe(45000)
        ->and(PlanAbonnement::count())->toBe(3);
});

// ─── Qui peut voir et modifier ────────────────────────────────────────────

it('réserve la page au Super Admin : une personne non connectée ou d\'une école est refusée', function () {
    $this->getJson(URL_FORMULES)->assertUnauthorized();

    preparerCatalogue();
    $ecole = creerEcole();
    Sanctum::actingAs(Utilisateur::factory()->deLEcole($ecole)->create()->fresh());
    $this->getJson(URL_FORMULES)->assertForbidden();
    $this->putJson(URL_FORMULES.'/'.formule('essentiel')->id, envoiFormule(formule('essentiel'), ['prix_mensuel' => 1000]))->assertForbidden();
    $this->postJson(URL_FORMULES, envoiFormule(formule('essentiel'), ['nom' => 'Pirate']))->assertForbidden();
    $this->putJson(URL_FORMULES.'/reglages', envoiReglages(['reduction_12_mois' => 50]))->assertForbidden();

    expect(formule('essentiel')->prix_mensuel)->toBe(25000);
});

it('montre au Super Admin les formules, la base interne des devis et les réglages', function () {
    Sanctum::actingAs($this->super);

    $data = $this->getJson(URL_FORMULES)->assertOk()->json('data');

    expect(collect($data['formules'])->pluck('nom')->all())->toBe(['Essentiel', 'Établissement', 'Premium'])
        ->and($data['formules'][2]['base_interne_devis'])->toBe(100000)
        ->and($data['reglages'])->toMatchArray(['reduction_3_mois' => 10, 'reduction_6_mois' => 15, 'reduction_12_mois' => 20,
            'mois_offerts_12_mois' => 2, 'duree_essai_jours' => 30, 'rappels_avant_echeance_jours' => [15, 7, 1], 'delai_grace_jours' => 15,
            'rappels_autres_durees_jours' => [7, 1], 'delai_grace_6_mois_jours' => 5]);
});

// ─── Modifier une formule ─────────────────────────────────────────────────

it('change le prix d\'une formule avec un motif, et le note au journal avec l\'avant et l\'après', function () {
    Sanctum::actingAs($this->super);
    $plan = formule('etablissement');

    $this->putJson(URL_FORMULES."/{$plan->id}", envoiFormule($plan, ['prix_mensuel' => 35000]))
        ->assertOk()->assertJsonPath('data.prix_mensuel', 35000);

    $ligne = JournalActivite::where('sujet_type', 'plan_abonnement')->sole();
    expect($ligne->etablissement_id)->toBeNull()
        ->and($ligne->utilisateur_id)->toBe($this->super->id)
        ->and($ligne->description)->toContain('prix par mois : 40 000 → 35 000')->toContain('Ajustement des prix')
        ->and($ligne->proprietes['avant']['prix_mensuel'])->toBe(40000)
        ->and($ligne->proprietes['apres']['prix_mensuel'])->toBe(35000);
});

it('refuse une modification sans motif, avec une tranche à l\'envers, ou un devis sans base', function () {
    Sanctum::actingAs($this->super);
    $plan = formule('etablissement');
    $url = URL_FORMULES."/{$plan->id}";

    $this->putJson($url, envoiFormule($plan, ['motif' => '']))->assertJsonValidationErrors('motif');
    $this->putJson($url, envoiFormule($plan, ['personnes_max' => 100]))->assertJsonValidationErrors('personnes_max');
    $this->putJson($url, envoiFormule($plan, ['prix_mensuel' => null, 'base_interne_devis' => null]))->assertJsonValidationErrors('base_interne_devis');
    $this->putJson($url, envoiFormule($plan, ['modules' => ['base', 'piscine']]))->assertJsonValidationErrors('modules.1');
    $this->putJson($url, envoiFormule($plan, ['nom' => 'Essentiel']))->assertJsonValidationErrors('nom');

    expect(formule('etablissement')->prix_mensuel)->toBe(40000)
        ->and(JournalActivite::count())->toBe(0);
});

it('retire une formule sans la supprimer, et ne propose aucune suppression', function () {
    Sanctum::actingAs($this->super);
    $plan = formule('premium');

    $this->putJson(URL_FORMULES."/{$plan->id}", envoiFormule($plan, ['actif' => false]))->assertOk();
    $this->deleteJson(URL_FORMULES."/{$plan->id}")->assertStatus(405);

    expect(formule('premium')->actif)->toBeFalse();
});

it('crée une nouvelle formule avec un code tiré de son nom', function () {
    Sanctum::actingAs($this->super);

    $this->postJson(URL_FORMULES, ['nom' => 'Petite école', 'prix_mensuel' => 15000, 'base_interne_devis' => null, 'personnes_min' => 1, 'personnes_max' => 150,
        'modules' => ['base'], 'actif' => true, 'motif' => 'Offre pour les petites écoles'])
        ->assertCreated()->assertJsonPath('data.code', 'petite_ecole')->assertJsonPath('data.ordre', 4);

    expect(JournalActivite::where('action', 'creation')->sole()->description)->toContain('15 000 FCFA par mois');
});

// ─── Modifier les réglages ────────────────────────────────────────────────

it('change les réductions avec un motif : le prix de 12 mois suit, et seul ce qui a changé est noté', function () {
    Sanctum::actingAs($this->super);

    $this->putJson(URL_FORMULES.'/reglages', envoiReglages(['reduction_12_mois' => 25, 'rappels_avant_echeance_jours' => [7, 15, 1]]))
        ->assertOk()->assertJsonPath('data.reduction_12_mois', 25)
        ->assertJsonPath('data.rappels_avant_echeance_jours', [15, 7, 1]);

    // 40 000 × 10 × 0,75 = 300 000
    expect(Tarifs::prix(40000, 12, Tarifs::reglages()))->toBe(300000);
    $ligne = JournalActivite::where('sujet_type', 'configuration_plateforme')->sole();
    expect($ligne->proprietes['avant'])->toBe(['reduction_12_mois' => 20])
        ->and($ligne->proprietes['apres'])->toBe(['reduction_12_mois' => 25])
        ->and($ligne->description)->toContain('réduction 12 mois (%) : 20 → 25');
});

it('refuse une réduction trop forte, deux rappels le même jour, ou des réglages sans motif', function () {
    Sanctum::actingAs($this->super);

    $this->putJson(URL_FORMULES.'/reglages', envoiReglages(['reduction_3_mois' => 60]))->assertJsonValidationErrors('reduction_3_mois');
    $this->putJson(URL_FORMULES.'/reglages', envoiReglages(['rappels_avant_echeance_jours' => [7, 7]]))->assertJsonValidationErrors('rappels_avant_echeance_jours.0');
    $this->putJson(URL_FORMULES.'/reglages', envoiReglages(['motif' => null]))->assertJsonValidationErrors('motif');

    expect(Tarifs::reglages()['reduction_3_mois'])->toBe(10)
        ->and(JournalActivite::count())->toBe(0);
});

it('n\'écrit rien au journal quand rien n\'a changé', function () {
    Sanctum::actingAs($this->super);

    $this->putJson(URL_FORMULES.'/reglages', envoiReglages())->assertOk();
    $this->putJson(URL_FORMULES.'/'.formule('essentiel')->id, envoiFormule(formule('essentiel')))->assertOk();

    expect(JournalActivite::count())->toBe(0);
});

// ─── Le site public ───────────────────────────────────────────────────────

it('donne les prix au site public sans connexion, sans la base interne des devis ni les formules retirées', function () {
    formule('essentiel')->update(['actif' => false]);

    $data = $this->getJson('/api/v1/tarifs')->assertOk()->json('data');

    expect(collect($data['formules'])->pluck('code')->all())->toBe(['etablissement', 'premium'])
        ->and($data['formules'][1])->not->toHaveKey('base_interne_devis')
        ->and($data['formules'][0]['prix_mensuel'])->toBe(40000)
        ->and(array_keys($data['reglages']))->toBe(['reduction_3_mois', 'reduction_6_mois', 'reduction_12_mois', 'mois_offerts_12_mois', 'duree_essai_jours']);
});

// ─── Relecture : envois incomplets ou mal formés, dernière formule active ───

it('refuse un envoi où il manque un champ (au lieu de planter sur la règle de la base)', function () {
    $plan = formule('essentiel');
    $envoi = envoiFormule($plan, ['personnes_min' => 800]);
    unset($envoi['personnes_max']);

    $this->actingAs($this->super)->putJson(URL_FORMULES.'/'.$plan->id, $envoi)
        ->assertUnprocessable()->assertJsonValidationErrors('personnes_max');
    expect(formule('essentiel')->personnes_min)->toBe(1);
});

it('refuse des fonctions envoyées comme un objet au lieu d\'une liste', function () {
    $plan = formule('essentiel');

    $this->actingAs($this->super)->putJson(URL_FORMULES.'/'.$plan->id, envoiFormule($plan, ['modules' => ['x' => 'base']]))
        ->assertUnprocessable()->assertJsonValidationErrors('modules');
});

it('garde toujours au moins une formule active', function () {
    formule('essentiel')->update(['actif' => false]);
    formule('premium')->update(['actif' => false]);
    $plan = formule('etablissement');

    $this->actingAs($this->super)->putJson(URL_FORMULES.'/'.$plan->id, envoiFormule($plan, ['actif' => false]))
        ->assertUnprocessable()->assertJsonValidationErrors('actif');
    expect(formule('etablissement')->actif)->toBeTrue();
});

it('met le motif en tête de la ligne du journal, pour qu\'il ne soit jamais coupé', function () {
    $plan = formule('etablissement');
    $this->actingAs($this->super)->putJson(URL_FORMULES.'/'.$plan->id, envoiFormule($plan, ['prix_mensuel' => 35000]))->assertOk();

    expect(JournalActivite::sole()->description)->toStartWith('Formule Établissement modifiée (motif : Ajustement des prix pour la rentrée) :');
});
