<?php

use App\Domaines\Acces\Actions\AjouterMembre;
use App\Domaines\Acces\Modeles\Role;
use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Domaines\Etablissement\NomCourt;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;
use Laravel\Sanctum\Sanctum;

/*
 * Étape B — socle de l'API :
 * - /api/v1/{ecole}/... : l'école vient du lien (franckschool.cm/etoiles) ;
 *   sans compte valide dans cette école → 404 ;
 * - /api/v1/plateforme/... : Super Admin seulement ;
 * - erreurs en français, sans nom interne ; JSON forcé ; CORS limité au site React.
 *
 * Les routes d'essai reprennent exactement la structure de routes/api.php.
 */

function membreDe(Etablissement $ecole, string $type, array $attributs = []): Utilisateur
{
    $utilisateur = Utilisateur::factory()->create($attributs);
    ecole()->dans($ecole->id, fn () => app(AjouterMembre::class)->executer($utilisateur, $type));

    // Relu en entier, comme Laravel le fait pour la personne connectée.
    return $utilisateur->fresh();
}

/** Chaque appel HTTP part d'une mémoire vide, comme une vraie demande. */
function nouvelleDemande(): void
{
    app()->forgetScopedInstances();
}

beforeEach(function () {
    preparerCatalogue();
    $this->etoiles = creerEcole(['nom' => 'Collège Les Étoiles', 'slug' => 'etoiles']);
    $this->lundi = creerEcole(['nom' => 'Lycée du Lundi', 'slug' => 'lundi']);

    Route::prefix('api/v1')->middleware('api')->group(function () {
        Route::prefix('plateforme')->middleware(['auth:sanctum', 'plateforme'])->group(function () {
            Route::get('essai', fn () => ['ecole' => ecole()->id(), 'roles_visibles' => Role::count()]);
        });

        Route::prefix('{ecole}')->where(['ecole' => NomCourt::MOTIF_ROUTE])->middleware(['auth:sanctum', 'ecole'])->group(function () {
            Route::get('essai', fn (Request $requete) => ['ecole' => ecole()->id(), 'parametres' => $requete->route()->parameters()]);
            Route::get('roles/{role}', fn (Role $role) => ['id' => $role->id]);
            Route::post('saisie', fn (Request $requete) => $requete->validate(['nom' => 'required']));
            Route::get('conflit', fn () => abort(409, 'Ce reçu a déjà été annulé.'));
            Route::get('interdit', fn () => abort(403));
            Route::get('introuvable', fn () => Role::findOrFail(999999));
            Route::get('panne', fn () => throw new RuntimeException('Mot de passe MySQL : secret'));
            Route::get('format', fn (Request $requete) => ['json_attendu' => $requete->expectsJson()]);
        });
    });
});

// ─── L'école vient du lien ─────────────────────────────────────────────────

it('fait entrer un professeur des Étoiles par le lien des Étoiles', function () {
    Sanctum::actingAs(membreDe($this->etoiles, 'professeur'));

    $this->getJson('/api/v1/etoiles/essai')
        ->assertOk()
        ->assertExactJson(['ecole' => $this->etoiles->id, 'parametres' => []]);
});

it('répond « introuvable » à un professeur des Étoiles qui essaie le lien d\'une autre école', function () {
    Sanctum::actingAs(membreDe($this->etoiles, 'professeur'));

    $this->getJson('/api/v1/lundi/essai')->assertNotFound()->assertExactJson(['message' => 'Élément introuvable.']);
});

it('répond « introuvable » pour un lien qui ne correspond à aucune école', function () {
    Sanctum::actingAs(membreDe($this->etoiles, 'professeur'));

    $this->getJson('/api/v1/inconnue/essai')->assertNotFound();
});

it('répond « introuvable » quand le compte de la personne dans l\'école est désactivé', function () {
    $prof = membreDe($this->etoiles, 'professeur');
    DB::table('etablissement_utilisateurs')->where('utilisateur_id', $prof->id)->update(['statut' => 'desactive']);
    Sanctum::actingAs($prof->fresh());

    $this->getJson('/api/v1/etoiles/essai')->assertNotFound();
});

it('répond « introuvable » quand l\'école est suspendue', function () {
    Sanctum::actingAs(membreDe($this->etoiles, 'secretaire'));
    $this->etoiles->update(['statut' => 'suspendu']);

    $this->getJson('/api/v1/etoiles/essai')->assertNotFound();
});

it('répond « introuvable » quand le compte de la personne est bloqué', function () {
    Sanctum::actingAs(membreDe($this->etoiles, 'parent', ['bloque_jusqu_au' => now()->addHour()]));

    $this->getJson('/api/v1/etoiles/essai')->assertNotFound();
});

it('demande d\'être connecté avant tout', function () {
    $this->getJson('/api/v1/etoiles/essai')->assertUnauthorized()->assertExactJson(['message' => 'Vous devez être connecté.']);
});

it('ne fait pas entrer le Super Admin dans une école où il n\'a pas de compte', function () {
    $super = Utilisateur::factory()->create();
    $super->forceFill(['est_super_admin' => true])->save();
    Sanctum::actingAs($super->fresh());

    $this->getJson('/api/v1/etoiles/essai')->assertNotFound();
});

it('cherche un élément de l\'adresse seulement dans l\'école du lien', function () {
    Sanctum::actingAs(membreDe($this->etoiles, 'administrateur'));
    $roleEtoiles = DB::table('roles')->where('etablissement_id', $this->etoiles->id)->value('id');
    $roleLundi = DB::table('roles')->where('etablissement_id', $this->lundi->id)->value('id');

    $this->getJson("/api/v1/etoiles/roles/{$roleEtoiles}")->assertOk()->assertExactJson(['id' => $roleEtoiles]);

    nouvelleDemande();
    $this->getJson("/api/v1/etoiles/roles/{$roleLundi}")->assertNotFound()->assertExactJson(['message' => 'Élément introuvable.']);
});

it('sert deux personnes de deux écoles l\'une après l\'autre sans les mélanger', function () {
    $profEtoiles = membreDe($this->etoiles, 'professeur');
    $profLundi = membreDe($this->lundi, 'professeur');

    Sanctum::actingAs($profEtoiles);
    $this->getJson('/api/v1/etoiles/essai')->assertJsonPath('ecole', $this->etoiles->id);

    nouvelleDemande();
    Sanctum::actingAs($profLundi);
    $this->getJson('/api/v1/lundi/essai')->assertJsonPath('ecole', $this->lundi->id);
});

// ─── Espace plateforme ─────────────────────────────────────────────────────

it('ouvre l\'espace plateforme au Super Admin, sans aucune donnée d\'école', function () {
    $super = Utilisateur::factory()->create();
    $super->forceFill(['est_super_admin' => true])->save();
    Sanctum::actingAs($super->fresh());

    $this->getJson('/api/v1/plateforme/essai')->assertOk()->assertExactJson(['ecole' => null, 'roles_visibles' => 0]);
});

it('refuse l\'espace plateforme à un administrateur d\'école', function () {
    Sanctum::actingAs(membreDe($this->etoiles, 'administrateur'));

    $this->getJson('/api/v1/plateforme/essai')
        ->assertForbidden()
        ->assertExactJson(['message' => 'Vous n\'avez pas le droit de faire cette action.']);
});

it('refuse l\'espace plateforme à un Super Admin dont le compte est bloqué', function () {
    $super = Utilisateur::factory()->create(['bloque_jusqu_au' => now()->addHour()]);
    $super->forceFill(['est_super_admin' => true])->save();
    Sanctum::actingAs($super->fresh());

    $this->getJson('/api/v1/plateforme/essai')->assertForbidden();
});

it('demande d\'être connecté pour l\'espace plateforme', function () {
    $this->getJson('/api/v1/plateforme/essai')->assertUnauthorized();
});

// ─── Erreurs en français ───────────────────────────────────────────────────

it('garde le message métier en français donné par le code', function () {
    Sanctum::actingAs(membreDe($this->etoiles, 'secretaire'));

    $this->getJson('/api/v1/etoiles/conflit')->assertStatus(409)->assertExactJson(['message' => 'Ce reçu a déjà été annulé.']);
});

it('traduit un refus sans message', function () {
    Sanctum::actingAs(membreDe($this->etoiles, 'secretaire'));

    $this->getJson('/api/v1/etoiles/interdit')->assertForbidden()->assertExactJson(['message' => 'Vous n\'avez pas le droit de faire cette action.']);
});

it('ne dévoile jamais le nom interne d\'un modèle introuvable', function () {
    Sanctum::actingAs(membreDe($this->etoiles, 'secretaire'));

    $reponse = $this->getJson('/api/v1/etoiles/introuvable')->assertNotFound()->assertExactJson(['message' => 'Élément introuvable.']);

    expect($reponse->getContent())->not->toContain('App')->not->toContain('Role');
});

it('répond en français à une adresse qui n\'existe pas', function () {
    $this->getJson('/api/v1/plateforme/rien/du/tout')->assertNotFound()->assertExactJson(['message' => 'Élément introuvable.']);
});

it('répond en français à une mauvaise méthode', function () {
    Sanctum::actingAs(membreDe($this->etoiles, 'secretaire'));

    $this->postJson('/api/v1/etoiles/essai')->assertStatus(405)->assertExactJson(['message' => 'Méthode non autorisée.']);
});

it('renvoie les erreurs de saisie en français, champ par champ', function () {
    Sanctum::actingAs(membreDe($this->etoiles, 'secretaire'));

    $this->postJson('/api/v1/etoiles/saisie', [])
        ->assertUnprocessable()
        ->assertJsonPath('errors.nom.0', 'Le champ nom est obligatoire.');
});

it('ne montre en production qu\'un message simple en cas de panne, sans détail', function () {
    config(['app.debug' => false]);
    Sanctum::actingAs(membreDe($this->etoiles, 'secretaire'));

    $reponse = $this->getJson('/api/v1/etoiles/panne')
        ->assertStatus(500)
        ->assertExactJson(['message' => 'Une erreur est survenue. Réessayez plus tard.']);

    expect($reponse->getContent())->not->toContain('secret');
});

it('répond en JSON même quand l\'application oublie de le demander', function () {
    Sanctum::actingAs(membreDe($this->etoiles, 'secretaire'));

    // post() et non postJson() : pas d'en-tête « Accept: application/json ».
    $this->post('/api/v1/etoiles/saisie', [])
        ->assertUnprocessable()
        ->assertHeader('Content-Type', 'application/json')
        ->assertJsonPath('errors.nom.0', 'Le champ nom est obligatoire.');
});

it('traite toute demande /api comme une demande JSON', function () {
    Sanctum::actingAs(membreDe($this->etoiles, 'secretaire'));

    // get() et non getJson() : l'application a « oublié » de demander du JSON.
    $this->get('/api/v1/etoiles/format')->assertExactJson(['json_attendu' => true]);
});

// ─── Site React (CORS) ─────────────────────────────────────────────────────

it('autorise le site React à appeler l\'API avec son cookie', function () {
    $siteReact = config('cors.allowed_origins')[0];

    $this->call('OPTIONS', '/api/v1/etoiles/essai', server: [
        'HTTP_ORIGIN' => $siteReact,
        'HTTP_ACCESS_CONTROL_REQUEST_METHOD' => 'GET',
    ])
        ->assertHeader('Access-Control-Allow-Origin', $siteReact)
        ->assertHeader('Access-Control-Allow-Credentials', 'true');
});

it('n\'autorise pas un autre site à appeler l\'API', function () {
    $reponse = $this->call('OPTIONS', '/api/v1/etoiles/essai', server: [
        'HTTP_ORIGIN' => 'https://site-pirate.example',
        'HTTP_ACCESS_CONTROL_REQUEST_METHOD' => 'GET',
    ]);

    // La réponse ne nomme que le site React : le navigateur du site pirate bloque l'appel.
    expect($reponse->headers->get('Access-Control-Allow-Origin'))->toBe(config('cors.allowed_origins')[0])
        ->not->toBe('https://site-pirate.example');
});

it('prend le site React dans FRONTEND_URL', function () {
    $siteReact = config('cors.allowed_origins')[0];
    $hote = parse_url($siteReact, PHP_URL_HOST).(parse_url($siteReact, PHP_URL_PORT) ? ':'.parse_url($siteReact, PHP_URL_PORT) : '');

    expect(config('cors.allowed_origins'))->toBe([rtrim((string) env('FRONTEND_URL', 'http://localhost:5173'), '/')])
        ->and(config('sanctum.stateful'))->toContain($hote);
});

// ─── Nettoyage ─────────────────────────────────────────────────────────────

it('n\'a plus les exemples de l\'installation de Laravel', function () {
    $this->getJson('/api/user')->assertNotFound();
    $this->get('/')->assertNotFound();

    expect(Artisan::all())->not->toHaveKey('inspire');
});
