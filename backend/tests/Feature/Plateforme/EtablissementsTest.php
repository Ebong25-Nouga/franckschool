<?php

use App\Domaines\Acces\Modeles\LienActivation;
use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Domaines\Journal\Modeles\JournalActivite;
use App\Domaines\Plateforme\Modeles\Abonnement;
use App\Domaines\Plateforme\Modeles\HistoriqueAbonnement;
use App\Domaines\Plateforme\Modeles\PlanAbonnement;
use App\Http\Controllers\Compte\ConnexionController;
use Database\Seeders\FormulesSeeder;
use Illuminate\Database\QueryException;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\Sanctum;

/*
 * Lot 7b — écoles et administrateurs (décision 091).
 * Exemple : le Super Admin ouvre « Collège La Réussite » à Douala ; l'école
 * reçoit 30 jours d'essai ; M. Kamga reçoit par WhatsApp un lien de 72 h et
 * choisit lui-même son mot de passe.
 */

const URL_ECOLES = '/api/v1/plateforme/etablissements';

beforeEach(function () {
    preparerCatalogue();
    $this->seed(FormulesSeeder::class);
    $this->super = Utilisateur::factory()->superAdmin()->create()->fresh();
});

function envoiEcole(array $changements = []): array
{
    return array_merge([
        'nom' => 'Collège La Réussite',
        'type' => 'secondaire_general',
        'sous_systeme' => 'francophone',
        'ville' => 'Douala',
        'region' => 'Littoral',
        'adresse' => 'Bonamoussadi',
        'telephone' => '699111222',
        'email' => 'contact@lareussite.cm',
        'plan_id' => PlanAbonnement::where('code', 'etablissement')->value('id'),
        'admin_prenom' => 'Paul',
        'admin_nom' => 'Kamga',
        'admin_email' => 'Paul.Kamga@lareussite.cm',
        'admin_telephone' => '677123456',
    ], $changements);
}

/** Ouvre l'école et renvoie [réponse, jeton du lien]. */
function ouvrirEcole(array $changements = []): array
{
    Sanctum::actingAs(test()->super);
    $reponse = test()->postJson(URL_ECOLES, envoiEcole($changements))->assertCreated();
    nouvelleDemande();

    return [$reponse, basename($reponse->json('data.lien_activation'))];
}

function activerLien(string $jeton, string $mdp = 'Reussite@2026'): TestResponse
{
    return test()->postJson("/api/v1/activer/{$jeton}", ['mot_de_passe' => $mdp, 'mot_de_passe_confirmation' => $mdp]);
}

function connexionAEcole(string $ecole, string $email, string $mdp = 'Reussite@2026'): TestResponse
{
    nouvelleDemande();
    auth()->forgetGuards();

    return test()->withHeader('Referer', 'http://localhost')
        ->postJson('/api/v1/connexion', ['ecole' => $ecole, 'email' => $email, 'mot_de_passe' => $mdp]);
}

// ─── Ouvrir une école ──────────────────────────────────────────────────────

it('ouvre une école : essai de 30 jours, administrateur en attente, lien de 72 h, journal', function () {
    [$reponse, $jeton] = ouvrirEcole();

    $ecole = Etablissement::where('nom', 'Collège La Réussite')->firstOrFail();
    expect($ecole->statut)->toBe('actif')
        ->and($ecole->code)->toStartWith('ETB-')
        ->and($reponse->json('data.lien'))->toBe($ecole->slug)
        ->and($reponse->json('data.lien_activation'))->toEndWith("/activer/{$jeton}")
        ->and(strlen($jeton))->toBe(48);

    $essai = Abonnement::where('etablissement_id', $ecole->id)->sole();
    expect($essai->statut)->toBe('essai')
        ->and($essai->est_essai)->toBeTrue()
        ->and($essai->montant)->toBe(0)
        ->and((int) $essai->date_debut->diffInDays($essai->date_fin))->toBe(29);

    $admin = Utilisateur::where('etablissement_id', $ecole->id)->sole();
    expect($admin->statut)->toBe('en_attente')
        ->and($admin->email)->toBe('paul.kamga@lareussite.cm')
        ->and($admin->telephone)->toBe('+237677123456')
        ->and($reponse->json('data.administrateur.statut'))->toBe('en_attente');

    $lien = LienActivation::where('utilisateur_id', $admin->id)->sole();
    // Seule l'empreinte est gardée : le jeton lui-même n'est jamais en base.
    expect($lien->jeton_hash)->toBe(hash('sha256', $jeton))->not->toBe($jeton)
        ->and((int) round(now()->diffInHours($lien->expire_le)))->toBe(72);

    expect(HistoriqueAbonnement::where('etablissement_id', $ecole->id)->sole()->nouveau_statut)->toBe('essai')
        ->and(JournalActivite::where('sujet_type', 'etablissement')->where('sujet_id', $ecole->id)->value('description'))
        ->toContain('Collège La Réussite')->toContain('Paul Kamga');
});

it('refuse l\'ouverture à un compte d\'école et sans connexion', function () {
    $this->postJson(URL_ECOLES, envoiEcole())->assertUnauthorized();

    $autre = creerEcole();
    Sanctum::actingAs(membreDe($autre, 'administrateur'));
    $this->postJson(URL_ECOLES, envoiEcole())->assertForbidden();
    $this->getJson(URL_ECOLES)->assertForbidden();

    expect(Etablissement::where('nom', 'Collège La Réussite')->exists())->toBeFalse();
});

it('vérifie le formulaire : nom déjà pris, type inconnu, téléphone faux, formule retirée', function () {
    ouvrirEcole();
    PlanAbonnement::where('code', 'premium')->update(['actif' => false]);
    Sanctum::actingAs($this->super);

    $this->postJson(URL_ECOLES, envoiEcole([
        'type' => 'universite',
        'telephone' => '12',
        'plan_id' => PlanAbonnement::where('code', 'premium')->value('id'),
    ]))->assertUnprocessable()
        ->assertJsonValidationErrors(['nom', 'type', 'telephone', 'plan_id'])
        ->assertJsonPath('errors.nom.0', 'Une école porte déjà ce nom.');
});

it('n\'accorde qu\'un seul essai par école (contrôlé par la base)', function () {
    ouvrirEcole();
    $essai = Abonnement::sole();

    expect(fn () => Abonnement::create($essai->only(['etablissement_id', 'plan_id', 'statut']) + [
        'date_debut' => '2027-02-01', 'date_fin' => '2027-02-28', 'est_essai' => true,
    ]))->toThrow(QueryException::class);
});

// ─── Activer le compte (7b-2) ──────────────────────────────────────────────

it('active le compte : la personne choisit son mot de passe, puis se connecte par le lien de son école', function () {
    [$reponse, $jeton] = ouvrirEcole();
    $slug = $reponse->json('data.lien');

    $this->getJson("/api/v1/activer/{$jeton}")->assertOk()
        ->assertJsonPath('data.prenom', 'Paul')
        ->assertJsonPath('data.ecole', 'Collège La Réussite')
        ->assertJsonPath('data.lien_ecole', $slug);

    activerLien($jeton)->assertOk()->assertJsonPath('data.lien_ecole', $slug);

    $admin = Utilisateur::where('email', 'paul.kamga@lareussite.cm')->sole();
    expect($admin->statut)->toBe('actif')->and($admin->mot_de_passe_change_le)->not->toBeNull();
    expect(LienActivation::sole()->utilise_le)->not->toBeNull();

    connexionAEcole($slug, 'paul.kamga@lareussite.cm')->assertOk()->assertJsonPath('data.espace', 'admin');
});

it('refuse un lien déjà utilisé, inconnu ou de plus de 72 h', function () {
    [, $jeton] = ouvrirEcole();
    activerLien($jeton)->assertOk();
    activerLien($jeton, 'Autre@2026x')->assertStatus(410);
    $this->getJson("/api/v1/activer/{$jeton}")->assertStatus(410);
    $this->getJson('/api/v1/activer/'.str_repeat('a', 48))->assertStatus(410);

    [, $jeton2] = ouvrirEcole(['nom' => 'École Les Bourgeons', 'admin_email' => 'b@bourgeons.cm', 'admin_telephone' => '655000111']);
    $this->travel(73)->hours();
    activerLien($jeton2)->assertStatus(410);
    expect(Utilisateur::where('email', 'b@bourgeons.cm')->value('statut'))->toBe('en_attente');
});

it('exige un mot de passe d\'au moins 8 caractères, avec lettres, chiffres et symbole, tapé deux fois pareil', function () {
    [, $jeton] = ouvrirEcole();

    activerLien($jeton, 'court1')->assertUnprocessable()->assertJsonValidationErrors('mot_de_passe');
    activerLien($jeton, 'seulementdeslettres')->assertUnprocessable();
    activerLien($jeton, 'SansSymbole2026')->assertUnprocessable()->assertJsonValidationErrors('mot_de_passe');
    $this->postJson("/api/v1/activer/{$jeton}", ['mot_de_passe' => 'Reussite@2026', 'mot_de_passe_confirmation' => 'Reussite@2025'])
        ->assertUnprocessable()->assertJsonPath('errors.mot_de_passe.0', 'Les deux mots de passe ne sont pas identiques.');

    expect(LienActivation::sole()->utilise_le)->toBeNull();
});

it('un compte en attente ne peut pas se connecter', function () {
    [$reponse] = ouvrirEcole();

    connexionAEcole($reponse->json('data.lien'), 'paul.kamga@lareussite.cm', 'nimportequoi1')->assertUnprocessable();
});

// ─── Renvoyer et annuler le lien ───────────────────────────────────────────

it('renvoie un nouveau lien : l\'ancien ne marche plus, le nouveau oui', function () {
    [$reponse, $ancien] = ouvrirEcole();
    $adminId = $reponse->json('data.administrateur.id');

    Sanctum::actingAs($this->super);
    $nouveau = basename($this->postJson("/api/v1/plateforme/administrateurs/{$adminId}/lien")->assertOk()->json('data.lien_activation'));
    nouvelleDemande();

    expect($nouveau)->not->toBe($ancien);
    $this->getJson("/api/v1/activer/{$ancien}")->assertStatus(410);
    activerLien($nouveau)->assertOk();

    // Compte activé : plus de lien possible.
    nouvelleDemande();
    Sanctum::actingAs($this->super);
    $this->postJson("/api/v1/plateforme/administrateurs/{$adminId}/lien")->assertUnprocessable();
});

it('annule l\'invitation avec un motif : le lien ne marche plus, le compte est fermé, rien n\'est supprimé', function () {
    [$reponse, $jeton] = ouvrirEcole();
    $adminId = $reponse->json('data.administrateur.id');
    Sanctum::actingAs($this->super);

    $this->postJson("/api/v1/plateforme/administrateurs/{$adminId}/annuler", [])->assertUnprocessable()->assertJsonValidationErrors('motif');
    $this->postJson("/api/v1/plateforme/administrateurs/{$adminId}/annuler", ['motif' => 'Mauvaise adresse e-mail'])
        ->assertOk()->assertJsonPath('data.statut', 'desactive');
    nouvelleDemande();

    $this->getJson("/api/v1/activer/{$jeton}")->assertStatus(410);
    expect(Utilisateur::find($adminId))->not->toBeNull();
});

it('invite un autre administrateur dans une école existante', function () {
    [$reponse] = ouvrirEcole();
    $url = URL_ECOLES.'/'.$reponse->json('data.id').'/administrateurs';
    Sanctum::actingAs($this->super);

    $r = $this->postJson($url, [
        'admin_prenom' => 'Odile', 'admin_nom' => 'Mbarga', 'admin_email' => 'o.mbarga@lareussite.cm', 'admin_telephone' => '655000111',
    ])->assertCreated()->assertJsonPath('data.statut', 'en_attente');
    expect($r->json('data.lien_activation'))->toContain('/activer/');
    nouvelleDemande();

    // La même adresse deux fois dans la même école : refusée.
    Sanctum::actingAs($this->super);
    $this->postJson($url, [
        'admin_prenom' => 'Odile', 'admin_nom' => 'Mbarga', 'admin_email' => 'o.mbarga@lareussite.cm', 'admin_telephone' => '699111222',
    ])->assertUnprocessable()->assertJsonValidationErrors('admin_email');

    $this->getJson('/api/v1/plateforme/administrateurs')->assertOk()->assertJsonCount(2, 'data');
});

// ─── Suspendre et réactiver (7b-3) ─────────────────────────────────────────

it('suspend une école : tout le monde est bloqué avec un message clair ; la réactivation rouvre l\'accès', function () {
    [$reponse, $jeton] = ouvrirEcole();
    activerLien($jeton)->assertOk();
    $id = $reponse->json('data.id');
    $slug = $reponse->json('data.lien');
    $parent = membreDe(Etablissement::findOrFail($id), 'parent', ['email' => 'parent@lareussite.cm', 'password' => 'Parent2026']);

    nouvelleDemande();
    Sanctum::actingAs($this->super);
    confirmerMotDePasse();
    $this->postJson(URL_ECOLES."/{$id}/suspendre", ['motif' => 'abc'])->assertUnprocessable();
    $this->postJson(URL_ECOLES."/{$id}/suspendre", ['motif' => 'Retard de paiement'])->assertOk()->assertJsonPath('data.statut', 'suspendu');
    $this->postJson(URL_ECOLES."/{$id}/suspendre", ['motif' => 'Retard de paiement'])->assertUnprocessable();

    connexionAEcole($slug, 'paul.kamga@lareussite.cm')->assertForbidden()->assertJsonPath('message', ConnexionController::MESSAGE_SUSPENDUE);
    connexionAEcole($slug, $parent->email, 'Parent2026')->assertForbidden()->assertJsonPath('message', ConnexionController::MESSAGE_SUSPENDUE);

    nouvelleDemande();
    Sanctum::actingAs($this->super);
    confirmerMotDePasse();
    $this->postJson(URL_ECOLES."/{$id}/reactiver", ['motif' => 'Paiement reçu'])->assertOk()->assertJsonPath('data.statut', 'actif');
    connexionAEcole($slug, 'paul.kamga@lareussite.cm')->assertOk();

    expect(HistoriqueAbonnement::where('etablissement_id', $id)->orderBy('id')->pluck('nouveau_statut')->all())
        ->toBe(['essai', 'suspendue', 'active']);
    nouvelleDemande();
    Sanctum::actingAs($this->super);
    $this->getJson(URL_ECOLES."/{$id}")->assertOk()
        ->assertJsonPath('data.historique.1.motif', 'Retard de paiement')
        ->assertJsonPath('data.abonnement.statut', 'essai');
});

it('une personne déjà connectée est coupée de toutes les pages de l\'école dès la suspension', function () {
    [$reponse, $jeton] = ouvrirEcole();
    activerLien($jeton)->assertOk();
    $id = $reponse->json('data.id');
    $slug = $reponse->json('data.lien');
    $admin = Utilisateur::where('email', 'paul.kamga@lareussite.cm')->firstOrFail();

    nouvelleDemande();
    Sanctum::actingAs($admin);
    $this->getJson("/api/v1/{$slug}/annees")->assertOk();

    nouvelleDemande();
    Sanctum::actingAs($this->super);
    confirmerMotDePasse();
    $this->postJson(URL_ECOLES."/{$id}/suspendre", ['motif' => 'Retard de paiement'])->assertOk();

    nouvelleDemande();
    Sanctum::actingAs($admin->fresh());
    $this->getJson("/api/v1/{$slug}/annees")->assertNotFound();

    nouvelleDemande();
    Sanctum::actingAs($this->super);
    confirmerMotDePasse();
    $this->postJson(URL_ECOLES."/{$id}/reactiver", ['motif' => 'Paiement reçu'])->assertOk();

    nouvelleDemande();
    Sanctum::actingAs($admin->fresh());
    $this->getJson("/api/v1/{$slug}/annees")->assertOk();
});

it('liste les écoles avec leur abonnement et leurs administrateurs, sans aucun lien', function () {
    ouvrirEcole();
    Sanctum::actingAs($this->super);

    $this->getJson(URL_ECOLES)->assertOk()
        ->assertJsonPath('data.0.nom', 'Collège La Réussite')
        ->assertJsonPath('data.0.abonnement.formule', 'Établissement')
        ->assertJsonPath('data.0.administrateurs.0.nom', 'Kamga')
        ->assertJsonMissingPath('data.0.lien_activation')
        ->assertJsonMissingPath('data.0.administrateurs.0.lien_activation');
});

// ─── Corrections de fin (B67, B72) ─────────────────────────────────────────

it('suspendre, réactiver et télécharger l\'archive demandent le mot de passe retapé', function () {
    [$reponse] = ouvrirEcole();
    $id = $reponse->json('data.id');
    Sanctum::actingAs($this->super);

    $this->postJson(URL_ECOLES."/{$id}/suspendre", ['motif' => 'Retard de paiement'])->assertStatus(423);
    $this->postJson(URL_ECOLES."/{$id}/reactiver", ['motif' => 'Paiement reçu'])->assertStatus(423);
    $this->getJson(URL_ECOLES."/{$id}/archive")->assertStatus(423);
    expect(Etablissement::findOrFail($id)->statut)->toBe('actif');
});

it('deux ouvertures au même moment : la seconde réessaie au lieu d\'une erreur 500', function () {
    $deja = false;
    // Une autre ouverture prend le même code ETB juste avant l'enregistrement.
    Etablissement::creating(function (Etablissement $e) use (&$deja) {
        if ($deja || ! str_starts_with((string) $e->code, 'ETB-')) {
            return;
        }
        $deja = true;
        Etablissement::factory()->create(['code' => $e->code]);
    });

    [$reponse] = ouvrirEcole();

    expect($deja)->toBeTrue()
        ->and($reponse->json('data.code'))->toStartWith('ETB-');
});

it('modifier une école : rien n\'est gardé si le journal ne peut pas être écrit', function () {
    [$reponse] = ouvrirEcole();
    $id = $reponse->json('data.id');
    JournalActivite::creating(fn () => throw new RuntimeException('Journal en panne'));
    Sanctum::actingAs($this->super);

    $this->putJson(URL_ECOLES."/{$id}", array_merge(envoiEcole(), ['nom' => 'Collège Nouveau Nom', 'motif' => 'Changement de nom']))
        ->assertServerError();

    expect(Etablissement::findOrFail($id)->nom)->toBe('Collège La Réussite');
});

// ─── Numéro WhatsApp des demandes ──────────────────────────────────────────

it('garde le numéro WhatsApp saisi dans Paramètres et le donne au site public', function () {
    $this->getJson('/api/v1/contact')->assertOk()->assertJsonPath('data.whatsapp', null);

    Sanctum::actingAs($this->super);
    $this->putJson('/api/v1/plateforme/contact', ['whatsapp' => '6 99 11 12 22'])->assertOk()->assertJsonPath('data.whatsapp', '+237699111222');
    $this->putJson('/api/v1/plateforme/contact', ['whatsapp' => '123'])->assertUnprocessable();
    nouvelleDemande();
    auth()->forgetGuards();

    $this->getJson('/api/v1/contact')->assertOk()->assertJsonPath('data.whatsapp', '+237699111222');

    $autre = creerEcole();
    Sanctum::actingAs(membreDe($autre, 'administrateur'));
    $this->putJson('/api/v1/plateforme/contact', ['whatsapp' => '655000111'])->assertForbidden();
});

it('compte les limites anti-abus route par route : beaucoup de visites ne bloquent pas l\'activation', function () {
    [, $jeton] = ouvrirEcole();

    // 15 visites des pages publiques depuis la même adresse (une école derrière une seule box internet).
    foreach (range(1, 15) as $i) {
        test()->getJson('/api/v1/tarifs')->assertOk();
    }

    activerLien($jeton)->assertOk();
});
