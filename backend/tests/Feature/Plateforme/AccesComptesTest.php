<?php

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Acces\Notifications\MessageCompte;
use App\Domaines\Plateforme\Modeles\PlanAbonnement;
use Database\Seeders\FormulesSeeder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Notification;

/*
 * Lots 9b et 9d, côté administration centrale :
 *  - le lien d'activation part aussi par e-mail ;
 *  - le Super Admin suspend / réactive un administrateur d'école (mot de passe retapé) ;
 *  - il change le lien d'une école (ex. etoiles-k7m → etoiles-p3x) : l'ancien ne marche plus.
 * Numéros inventés.
 */
beforeEach(function () {
    preparerCatalogue();
    $this->seed(FormulesSeeder::class);
    Notification::fake();
    $this->super = Utilisateur::factory()->superAdmin()->create()->fresh();
    $this->etoiles = creerEcole(['slug' => 'etoiles-k7m', 'code' => 'CBE', 'nom' => 'Collège Les Étoiles']);
    $this->directrice = membreDe($this->etoiles, 'administrateur', ['email' => 'direction@etoiles.test', 'password' => Hash::make('Secret-2026'), 'mot_de_passe_change_le' => now()]);
    $this->withHeader('Referer', 'http://localhost');
});

function enCentrale(): void
{
    test()->actingAs(test()->super, 'web');
    nouvelleDemande();
}

function directriceEntre(string $ecole = 'etoiles-k7m')
{
    return test()->postJson('/api/v1/connexion', ['ecole' => $ecole, 'email' => 'direction@etoiles.test', 'mot_de_passe' => 'Secret-2026']);
}

it('envoie aussi le lien d\'activation par e-mail à l\'administrateur d\'une nouvelle école', function () {
    enCentrale();
    $reponse = $this->postJson('/api/v1/plateforme/etablissements', [
        'nom' => 'Collège La Réussite', 'type' => 'secondaire_general', 'sous_systeme' => 'francophone',
        'ville' => 'Douala', 'region' => 'Littoral', 'adresse' => 'Bonamoussadi', 'telephone' => '699111222',
        'email' => 'contact@lareussite.cm', 'plan_id' => PlanAbonnement::where('code', 'etablissement')->value('id'),
        'admin_prenom' => 'Paul', 'admin_nom' => 'Kamga', 'admin_email' => 'paul.kamga@lareussite.cm', 'admin_telephone' => '677123456',
    ])->assertCreated()->assertJsonPath('data.email_parti', true);

    $admin = Utilisateur::where('email', 'paul.kamga@lareussite.cm')->sole();
    Notification::assertSentTo($admin, MessageCompte::class, fn (MessageCompte $m) => $m->lien === $reponse->json('data.lien_activation'));
    expect($reponse->json('data.lien'))->toMatch('/^[a-z0-9-]+-[a-z2-9]{3}$/');
});

it('suspend un administrateur (mot de passe retapé), le coupe, puis le réactive', function () {
    DB::table('sessions')->insert(['id' => 'bureau-direction', 'user_id' => $this->directrice->id, 'payload' => '', 'last_activity' => time()]);
    enCentrale();
    $url = "/api/v1/plateforme/administrateurs/{$this->directrice->id}";

    $this->postJson("{$url}/suspendre", ['motif' => 'Départ de l\'école'])->assertStatus(423);

    confirmerMotDePasse();
    $this->postJson("{$url}/suspendre", ['motif' => 'Départ de l\'école'])->assertOk()->assertJsonPath('data.statut', 'suspendu');
    expect(DB::table('sessions')->where('id', 'bureau-direction')->exists())->toBeFalse();
    $this->postJson("{$url}/suspendre", ['motif' => 'Encore'])->assertUnprocessable();
    directriceEntre()->assertForbidden();

    enCentrale();
    $this->postJson("{$url}/reactiver")->assertOk()->assertJsonPath('data.statut', 'actif');
    directriceEntre()->assertOk();
});

it('ne suspend par cette route que des administrateurs d\'école', function () {
    $prof = membreDe($this->etoiles, 'professeur', ['email' => 'prof@etoiles.test']);
    enCentrale();
    confirmerMotDePasse();

    $this->postJson("/api/v1/plateforme/administrateurs/{$prof->id}/suspendre", ['motif' => 'Essai'])->assertNotFound();
    $this->postJson("/api/v1/plateforme/administrateurs/{$this->super->id}/suspendre", ['motif' => 'Essai'])->assertNotFound();
});

it('change le lien d\'une école : nouveau petit code, ou lien choisi ; l\'ancien ne marche plus', function () {
    enCentrale();
    $url = "/api/v1/plateforme/etablissements/{$this->etoiles->id}/lien";

    $nouveau = $this->putJson($url)->assertOk()->json('data.lien');
    expect($nouveau)->toMatch('/^etoiles-[a-z2-9]{3}$/')->not->toBe('etoiles-k7m');

    $this->putJson($url, ['lien' => 'cbe-yaounde'])->assertOk()->assertJsonPath('data.lien', 'cbe-yaounde');
    $this->putJson($url, ['lien' => 'connexion'])->assertUnprocessable()->assertJsonValidationErrors('lien');
    $this->putJson($url, ['lien' => 'Les Étoiles'])->assertUnprocessable();
    creerEcole(['slug' => 'lundi-abc', 'code' => 'LDL']);
    $this->putJson($url, ['lien' => 'lundi-abc'])->assertUnprocessable()->assertJsonPath('errors.lien.0', 'Ce lien est déjà pris par une autre école.');

    directriceEntre('etoiles-k7m')->assertUnprocessable();
    directriceEntre('cbe-yaounde')->assertOk();
    expect(DB::table('journal_activites')->where('description', 'like', '%cbe-yaounde%')->exists())->toBeTrue();
});

it('réserve le changement de lien à l\'administration centrale', function () {
    $this->actingAs($this->directrice, 'web');
    $this->putJson("/api/v1/plateforme/etablissements/{$this->etoiles->id}/lien")->assertForbidden();
});
