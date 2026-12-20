<?php

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Acces\Modeles\ValidationConnexion;
use App\Domaines\Acces\Notifications\AlerteEssaisRates;
use App\Domaines\Acces\Notifications\VerifierConnexion;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Notification;

/*
 * Connexion de l'administration centrale (lot 9a, décision 101) :
 * adresse secrète → e-mail + mot de passe → e-mail « Est-ce bien vous ? »
 * → bon nombre choisi sur la page du lien → l'écran qui attend entre.
 */
beforeEach(function () {
    config(['connexion.adresse_admin' => 'ac-test12345']);
    Notification::fake();
    $this->super = Utilisateur::factory()->superAdmin()->create([
        'email' => 'proprio@plateforme.test',
        'password' => Hash::make('Proprio@2027!x'),
    ]);
    $this->super->forceFill(['two_factor_recovery_codes' => json_encode([Hash::make('11112222'), Hash::make('33334444')])])->save();
    $this->withHeader('Referer', 'http://localhost');
});

function demanderCentrale(array $donnees = [])
{
    return test()->postJson('/api/v1/connexion-centrale', $donnees + [
        'adresse' => 'ac-test12345',
        'email' => 'proprio@plateforme.test',
        'mot_de_passe' => 'Proprio@2027!x',
    ]);
}

function jetonEnvoye(Utilisateur $super): string
{
    $jeton = null;
    Notification::assertSentTo($super, VerifierConnexion::class, function (VerifierConnexion $n) use (&$jeton) {
        $jeton = $n->jeton;

        return true;
    });

    return $jeton;
}

it('dit ce que montre une adresse : administration centrale, école ou rien', function () {
    preparerCatalogue();
    creerEcole(['slug' => 'etoiles', 'code' => 'CBE']);

    $this->getJson('/api/v1/adresse/ac-test12345')->assertOk()->assertJsonPath('data.type', 'plateforme');
    $this->getJson('/api/v1/adresse/etoiles')->assertOk()->assertJsonPath('data.type', 'ecole')->assertJsonPath('data.lien', 'etoiles');
    $this->getJson('/api/v1/adresse/inconnue')->assertNotFound();
});

it('ne connaît aucune adresse secrète si elle a moins de 12 caractères', function () {
    config(['connexion.adresse_admin' => 'admin-fs123']);

    $this->getJson('/api/v1/adresse/admin-fs123')->assertNotFound();
    demanderCentrale(['adresse' => 'admin-fs123'])->assertStatus(422);
    Notification::assertNothingSent();
});

it('ne connecte pas tout de suite : envoie l\'e-mail et montre un nombre', function () {
    $reponse = demanderCentrale()->assertStatus(202)->assertJsonPath('data.etape', 'validation');

    $demande = ValidationConnexion::sole();
    expect($reponse->json('data.nombre'))->toBe($demande->nombre)
        ->and($demande->choix)->toHaveCount(3)->toContain($demande->nombre)
        ->and($demande->jeton)->toBe(hash('sha256', jetonEnvoye($this->super)));
    $this->assertGuest('web');
    $this->getJson('/api/v1/connexion-centrale/attente')->assertStatus(202)->assertJsonPath('data.etape', 'attente');
});

it('entre après le bon nombre choisi sur la page du lien', function () {
    demanderCentrale()->assertStatus(202);
    $jeton = jetonEnvoye($this->super);
    $demande = ValidationConnexion::sole();

    $page = $this->getJson("/api/v1/verification-connexion/{$jeton}")->assertOk();
    expect($page->json('data.choix'))->toHaveCount(3)->and($page->json('data'))->not->toHaveKey('nombre');

    $this->postJson("/api/v1/verification-connexion/{$jeton}", ['nombre' => $demande->nombre])->assertOk()->assertJsonPath('data.valide', true);
    $this->getJson('/api/v1/connexion-centrale/attente')->assertOk()->assertJsonPath('data.espace', 'super');

    $this->assertAuthenticatedAs($this->super, 'web');
    expect($demande->fresh()->statut)->toBe('utilisee')
        ->and(DB::table('journal_connexions')->pluck('resultat')->all())->toBe(['validation_envoyee', 'reussie']);
    // Le lien ne sert qu'une fois.
    $this->getJson("/api/v1/verification-connexion/{$jeton}")->assertStatus(410);
});

it('annule et bloque l\'appareil après un mauvais nombre', function () {
    demanderCentrale()->assertStatus(202);
    $jeton = jetonEnvoye($this->super);
    $demande = ValidationConnexion::sole();
    $faux = collect($demande->choix)->first(fn (int $n) => $n !== $demande->nombre);

    $this->postJson("/api/v1/verification-connexion/{$jeton}", ['nombre' => $faux])->assertOk()->assertJsonPath('data.valide', false);

    expect($demande->fresh()->statut)->toBe('refusee');
    $this->getJson('/api/v1/connexion-centrale/attente')->assertStatus(410);
    demanderCentrale()->assertStatus(429);
    $this->assertGuest('web');
});

it('bloque la connexion avec « Ce n\'est pas moi », pendant une heure', function () {
    demanderCentrale(['mot_de_passe' => 'Mauvais@2027!x'])->assertStatus(422);
    demanderCentrale()->assertStatus(202);
    $jeton = jetonEnvoye($this->super);

    $this->postJson("/api/v1/verification-connexion/{$jeton}", ['refus' => true])->assertOk();

    expect(ValidationConnexion::sole()->statut)->toBe('refusee');
    $this->getJson('/api/v1/connexion-centrale/attente')->assertStatus(410);
    $this->travel(30)->minutes();
    demanderCentrale()->assertStatus(429);
    $this->travel(31)->minutes();
    demanderCentrale()->assertStatus(202);
});

it('refuse un lien de plus de 10 minutes', function () {
    demanderCentrale()->assertStatus(202);
    $jeton = jetonEnvoye($this->super);

    $this->travel(11)->minutes();

    $this->getJson("/api/v1/verification-connexion/{$jeton}")->assertStatus(410);
    $this->getJson('/api/v1/connexion-centrale/attente')->assertStatus(410);
    $this->assertGuest('web');
});

it('entre avec un code de secours, une seule fois', function () {
    demanderCentrale()->assertStatus(202);

    $this->postJson('/api/v1/connexion-centrale/secours', ['code' => '1111-2222'])->assertOk()
        ->assertJsonPath('data.espace', 'super')->assertJsonPath('data.codes_secours_restants', 1);
    $this->assertAuthenticatedAs($this->super, 'web');

    $this->postJson('/api/v1/deconnexion')->assertOk();
    demanderCentrale()->assertStatus(202);
    $this->postJson('/api/v1/connexion-centrale/secours', ['code' => '1111-2222'])->assertStatus(422);
});

it('refuse un mauvais code de secours, compte l\'essai et envoie une alerte', function () {
    demanderCentrale()->assertStatus(202);

    foreach (range(1, 5) as $_) {
        $this->postJson('/api/v1/connexion-centrale/secours', ['code' => '9999-9999'])->assertStatus(422);
    }

    $this->postJson('/api/v1/connexion-centrale/secours', ['code' => '1111-2222'])->assertStatus(429);
    $this->assertGuest('web');
    Notification::assertSentToTimes($this->super, AlerteEssaisRates::class, 5);
});

it('limite les codes de secours pour le compte, même en changeant d\'IP et en redonnant le mot de passe', function () {
    foreach (range(1, 5) as $i) {
        $this->withServerVariables(['REMOTE_ADDR' => "10.0.2.{$i}"]);
        demanderCentrale()->assertStatus(202);
        $this->postJson('/api/v1/connexion-centrale/secours', ['code' => '9999-9999'])->assertStatus(422);
    }

    $this->withServerVariables(['REMOTE_ADDR' => '10.0.3.1']);
    demanderCentrale()->assertStatus(202);
    $this->postJson('/api/v1/connexion-centrale/secours', ['code' => '1111-2222'])->assertStatus(429);
    $this->assertGuest('web');
});

it('n\'entre plus si l\'écran revient longtemps après la validation', function () {
    demanderCentrale()->assertStatus(202);
    $jeton = jetonEnvoye($this->super);
    $this->postJson("/api/v1/verification-connexion/{$jeton}", ['nombre' => ValidationConnexion::sole()->nombre])->assertOk();

    $this->travel(13)->minutes();

    $this->getJson('/api/v1/connexion-centrale/attente')->assertStatus(410);
    $this->assertGuest('web');
});

it('ne bloque pas le compte avec seulement son e-mail, sans l\'adresse secrète', function () {
    foreach (range(1, 25) as $i) {
        $this->withServerVariables(['REMOTE_ADDR' => "10.0.4.{$i}"]);
        demanderCentrale(['adresse' => 'ac-autre9999', 'mot_de_passe' => 'Mauvais@2027!x'])->assertStatus(422);
    }

    $this->withServerVariables(['REMOTE_ADDR' => '10.0.5.1']);
    demanderCentrale()->assertStatus(202);
});

it('donne le même message pour une mauvaise adresse, un e-mail inconnu ou un mauvais mot de passe', function () {
    $messages = collect([
        demanderCentrale(['adresse' => 'ac-autre9999']),
        demanderCentrale(['email' => 'personne@plateforme.test']),
        demanderCentrale(['mot_de_passe' => 'Mauvais@2027!x']),
    ])->map(fn ($r) => $r->assertStatus(422)->json('errors.email.0'));

    expect($messages->unique()->values()->all())->toBe(['E-mail ou mot de passe incorrect.']);
    Notification::assertNotSentTo($this->super, VerifierConnexion::class);
});

it('bloque l\'adresse IP après 5 essais ratés et envoie une alerte', function () {
    foreach (range(1, 5) as $_) {
        demanderCentrale(['mot_de_passe' => 'Mauvais@2027!x'])->assertStatus(422);
    }

    demanderCentrale()->assertStatus(429);
    Notification::assertSentTo($this->super, AlerteEssaisRates::class);
    Notification::assertNotSentTo($this->super, VerifierConnexion::class);
});

it('bloque le compte après 20 essais ratés, même depuis des adresses IP différentes', function () {
    foreach (range(1, 20) as $i) {
        $this->withServerVariables(['REMOTE_ADDR' => "10.0.0.{$i}"]);
        demanderCentrale(['mot_de_passe' => 'Mauvais@2027!x'])->assertStatus(422);
    }

    $this->withServerVariables(['REMOTE_ADDR' => '10.0.1.1']);
    demanderCentrale()->assertStatus(429);
    Notification::assertSentToTimes($this->super, AlerteEssaisRates::class, 4);
});

it('ferme la session du Super Admin après 30 minutes sans activité', function () {
    demanderCentrale()->assertStatus(202);
    $this->postJson('/api/v1/connexion-centrale/secours', ['code' => '3333-4444'])->assertOk();

    $this->travel(29)->minutes();
    $this->getJson('/api/v1/moi')->assertOk();
    $this->travel(31)->minutes();
    $this->getJson('/api/v1/moi')->assertUnauthorized();
});

it('laisse entrer avec un code de secours quand l\'e-mail ne peut pas partir', function () {
    Notification::shouldReceive('send')->andThrow(new RuntimeException('serveur e-mail en panne'));

    demanderCentrale()->assertStatus(202)->assertJsonPath('data.email_parti', false);
    $this->getJson('/api/v1/connexion-centrale/attente')->assertStatus(202);
    $this->assertGuest('web');

    $this->postJson('/api/v1/connexion-centrale/secours', ['code' => '1111-2222'])->assertOk();
    $this->assertAuthenticatedAs($this->super, 'web');
});
