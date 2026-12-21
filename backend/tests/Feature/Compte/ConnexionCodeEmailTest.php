<?php

use App\Domaines\Acces\Notifications\AlerteEssaisRates;
use App\Domaines\Acces\Notifications\MessageCompte;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Notification;

/*
 * Lot 9b (décision 102) : connexion du personnel.
 *  - 5 essais faux depuis une adresse IP : cette adresse est bloquée 15 minutes.
 *  - Tous les 5 essais faux sur le compte : e-mail d'alerte.
 *  - Ensuite, même le bon mot de passe ne suffit plus : un code de 6 chiffres part par e-mail.
 */
beforeEach(function () {
    preparerCatalogue();
    Notification::fake();
    $this->etoiles = creerEcole(['slug' => 'etoiles', 'code' => 'CBE']);
    $this->admin = membreDe($this->etoiles, 'administrateur', ['email' => 'admin@etoiles.test', 'password' => Hash::make('Secret-2026')]);
    $this->withHeader('Referer', 'http://localhost');
});

function entrer(string $motDePasse, string $ip = '10.0.0.1')
{
    test()->withServerVariables(['REMOTE_ADDR' => $ip]);

    return test()->postJson('/api/v1/connexion', ['ecole' => 'etoiles', 'email' => 'admin@etoiles.test', 'mot_de_passe' => $motDePasse]);
}

/** Le dernier code envoyé par e-mail à l'administrateur. */
function codeRecu(): string
{
    $code = null;
    Notification::assertSentTo(test()->admin, MessageCompte::class, function (MessageCompte $message) use (&$code) {
        preg_match('/\b(\d{6})\b/', implode(' ', $message->lignes), $trouve);
        $code = $trouve[1] ?? null;

        return $code !== null;
    });

    return (string) $code;
}

function cinqEssaisFaux(): void
{
    foreach (range(1, 5) as $i) {
        entrer('mauvais')->assertUnprocessable();
    }
}

it('bloque le compte sur cette adresse IP après 5 essais faux, même avec le bon mot de passe', function () {
    cinqEssaisFaux();

    entrer('Secret-2026')->assertStatus(429);
});

it('envoie une alerte par e-mail au 5e essai faux', function () {
    cinqEssaisFaux();

    Notification::assertSentToTimes($this->admin, AlerteEssaisRates::class, 1);
});

it('après 5 essais faux, demande un code reçu par e-mail avant d\'ouvrir la session', function () {
    cinqEssaisFaux();

    entrer('Secret-2026', '10.0.0.2')->assertStatus(202)
        ->assertJsonPath('data.code_requis', true)
        ->assertJsonPath('data.email', fn (string $email) => ! str_contains($email, 'admin@etoiles.test'));
    $this->getJson('/api/v1/moi')->assertUnauthorized();

    $code = codeRecu();
    $faux = $code === '000000' ? '111111' : '000000';
    $this->postJson('/api/v1/connexion/code', ['code' => $faux])->assertUnprocessable()->assertJsonPath('errors.code.0', 'Code incorrect.');
    $this->postJson('/api/v1/connexion/code', ['code' => $code])->assertOk()->assertJsonPath('data.espace', 'admin');

    expect(DB::table('journal_connexions')->where('utilisateur_id', $this->admin->id)->pluck('resultat')->all())
        ->toContain('code_envoye')->toContain('code_refuse');
});

it('refuse le code après 10 minutes ou après 5 codes faux', function () {
    cinqEssaisFaux();
    entrer('Secret-2026', '10.0.0.2')->assertStatus(202);
    $code = codeRecu();
    $faux = $code === '000000' ? '111111' : '000000';

    foreach (range(1, 4) as $i) {
        $this->postJson('/api/v1/connexion/code', ['code' => $faux])->assertUnprocessable();
    }
    $this->postJson('/api/v1/connexion/code', ['code' => $faux])->assertStatus(410);
    $this->postJson('/api/v1/connexion/code', ['code' => $code])->assertStatus(410);

    entrer('Secret-2026', '10.0.0.3')->assertStatus(202);
    $this->travel(11)->minutes();
    $this->postJson('/api/v1/connexion/code', ['code' => codeRecu()])->assertStatus(410);
});

it('sans essai faux, le bon mot de passe suffit (pas de code)', function () {
    entrer('Secret-2026')->assertOk()->assertJsonPath('data.espace', 'admin');
    Notification::assertNothingSent();
});

it('oublie le téléphone du compte à la déconnexion', function () {
    $this->admin->updatePushSubscription('https://push.exemple.test/abc');
    entrer('Secret-2026')->assertOk();

    $this->postJson('/api/v1/deconnexion', ['endpoint' => 'https://push.exemple.test/abc'])->assertOk();

    expect(DB::table('push_subscriptions')->count())->toBe(0);
});

it('ne remet pas les essais d\'un compte à zéro quand un autre compte entre avec le bon mot de passe', function () {
    membreDe($this->etoiles, 'secretaire', ['email' => 'secretaire@etoiles.test', 'password' => Hash::make('Autre-2026!')]);
    foreach (range(1, 4) as $i) {
        entrer('mauvais')->assertUnprocessable();
    }
    $this->postJson('/api/v1/connexion', ['ecole' => 'etoiles', 'email' => 'secretaire@etoiles.test', 'mot_de_passe' => 'Autre-2026!'])->assertOk();
    $this->postJson('/api/v1/deconnexion');
    app('auth')->forgetGuards();

    entrer('mauvais')->assertUnprocessable();
    entrer('Secret-2026')->assertStatus(429);
});

it('envoie au plus 3 codes par heure au même compte', function () {
    cinqEssaisFaux();

    foreach (range(1, 3) as $i) {
        entrer('Secret-2026', "10.0.1.{$i}")->assertStatus(202);
    }
    entrer('Secret-2026', '10.0.1.9')->assertStatus(429);
    Notification::assertSentToTimes($this->admin, MessageCompte::class, 3);

    $this->travel(61)->minutes();
    entrer('Secret-2026', '10.0.1.10')->assertStatus(202);
});
