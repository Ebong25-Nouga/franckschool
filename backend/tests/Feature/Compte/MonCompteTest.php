<?php

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Acces\Notifications\MessageCompte;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Notification;

/*
 * Lot 9d (décision 104) : « Mon compte » et « Mot de passe oublié ».
 * Exemple : Mme la directrice change son mot de passe ; la tablette oubliée au
 * secrétariat est déconnectée. Un enseignant qui a oublié le sien reçoit un lien
 * d'une heure par e-mail.
 */
beforeEach(function () {
    preparerCatalogue();
    Notification::fake();
    $this->etoiles = creerEcole(['slug' => 'etoiles', 'code' => 'CBE']);
    $this->admin = membreDe($this->etoiles, 'administrateur', ['email' => 'admin@etoiles.test', 'password' => Hash::make('Secret-2026')]);
    $this->withHeader('Referer', 'http://localhost');
});

function connecterAdmin(): void
{
    test()->postJson('/api/v1/connexion', ['ecole' => 'etoiles', 'email' => 'admin@etoiles.test', 'mot_de_passe' => 'Secret-2026'])->assertOk();
}

/** Le lien de réinitialisation envoyé par e-mail : son jeton (48 caractères). */
function jetonRecu(): string
{
    $jeton = null;
    Notification::assertSentTo(test()->admin, MessageCompte::class, function (MessageCompte $m) use (&$jeton) {
        $jeton = basename((string) $m->lien);

        return true;
    });

    return (string) $jeton;
}

// ─── Mon compte ─────────────────────────────────────────────────────────────

it('montre le compte, les dernières connexions, sans mot de passe', function () {
    connecterAdmin();

    $reponse = $this->getJson('/api/v1/compte')->assertOk()
        ->assertJsonPath('data.espace', 'admin')
        ->assertJsonPath('data.connexions.0.resultat', 'reussie')
        ->assertJsonPath('data.codes_secours_restants', null);
    expect($reponse->getContent())->not->toContain('password');
});

it('change le mot de passe et déconnecte les autres appareils', function () {
    connecterAdmin();
    DB::table('sessions')->insert(['id' => 'tablette-secretariat', 'user_id' => $this->admin->id, 'payload' => '', 'last_activity' => time()]);

    $this->putJson('/api/v1/compte/mot-de-passe', ['actuel' => 'Secret-2026', 'mot_de_passe' => 'Nouveau@2027', 'mot_de_passe_confirmation' => 'Nouveau@2027'])
        ->assertOk();

    expect(DB::table('sessions')->where('id', 'tablette-secretariat')->exists())->toBeFalse()
        ->and(Hash::check('Nouveau@2027', $this->admin->fresh()->password))->toBeTrue();
    $this->getJson('/api/v1/compte')->assertOk();
});

it('refuse un nouveau mot de passe faible, identique ou un ancien mot de passe faux', function () {
    connecterAdmin();

    $this->putJson('/api/v1/compte/mot-de-passe', ['actuel' => 'Mauvais-1', 'mot_de_passe' => 'Nouveau@2027', 'mot_de_passe_confirmation' => 'Nouveau@2027'])
        ->assertUnprocessable()->assertJsonValidationErrors('actuel');
    $this->putJson('/api/v1/compte/mot-de-passe', ['actuel' => 'Secret-2026', 'mot_de_passe' => 'Nouveau2027', 'mot_de_passe_confirmation' => 'Nouveau2027'])
        ->assertUnprocessable()->assertJsonValidationErrors('mot_de_passe');
    $this->putJson('/api/v1/compte/mot-de-passe', ['actuel' => 'Secret-2026', 'mot_de_passe' => 'Secret-2026', 'mot_de_passe_confirmation' => 'Secret-2026'])
        ->assertUnprocessable()->assertJsonValidationErrors('mot_de_passe');
});

it('ferme la session après 5 mots de passe faux sur « Mon compte »', function () {
    connecterAdmin();

    foreach (range(1, 4) as $i) {
        $this->postJson('/api/v1/compte/confirmer', ['mot_de_passe' => 'Mauvais-1'])->assertUnprocessable();
    }
    $this->postJson('/api/v1/compte/confirmer', ['mot_de_passe' => 'Mauvais-1'])->assertUnauthorized();
    $this->assertGuest('web');
});

it('demande le mot de passe avant une action grave, puis la laisse passer 10 minutes', function () {
    connecterAdmin();
    $cles = ['cle_secrete' => 'sk_test_'.str_repeat('a', 24).'5678', 'secret_webhook' => 'whsec_'.str_repeat('b', 24)];

    $this->putJson('/api/v1/etoiles/parametres/paiement-en-ligne', $cles)->assertStatus(423)->assertJsonPath('confirmation_requise', true);

    $this->postJson('/api/v1/compte/confirmer', ['mot_de_passe' => 'Secret-2026'])->assertOk();
    $this->putJson('/api/v1/etoiles/parametres/paiement-en-ligne', $cles)->assertOk();

    $this->travel(11)->minutes();
    $this->deleteJson('/api/v1/etoiles/parametres/paiement-en-ligne')->assertStatus(423);
});

it('recrée les 10 codes de secours du Super Admin, seulement après confirmation', function () {
    $super = Utilisateur::factory()->superAdmin()->create(['email' => 'super@plateforme.test', 'password' => Hash::make('Proprio@2027!x')])->fresh();
    $this->actingAs($super, 'web');

    $this->postJson('/api/v1/compte/codes-secours')->assertStatus(423);
    $this->postJson('/api/v1/compte/confirmer', ['mot_de_passe' => 'Proprio@2027!x'])->assertOk();
    $codes = $this->postJson('/api/v1/compte/codes-secours')->assertOk()->json('data.codes');

    expect($codes)->toHaveCount(10)->and($super->fresh()->codesDeSecoursRestants())->toBe(10);
});

it('refuse les codes de secours à une école', function () {
    connecterAdmin();
    $this->postJson('/api/v1/compte/confirmer', ['mot_de_passe' => 'Secret-2026'])->assertOk();
    $this->postJson('/api/v1/compte/codes-secours')->assertForbidden();
});

// ─── Mot de passe oublié ───────────────────────────────────────────────────

it('envoie un lien d\'une heure, change le mot de passe et ferme les sessions', function () {
    DB::table('sessions')->insert(['id' => 'ancienne', 'user_id' => $this->admin->id, 'payload' => '', 'last_activity' => time()]);

    $this->postJson('/api/v1/mot-de-passe-oublie', ['ecole' => 'etoiles', 'email' => 'Admin@Etoiles.test'])->assertOk();
    $jeton = jetonRecu();
    expect($jeton)->toMatch('/^[A-Za-z0-9]{48}$/')
        ->and(DB::table('reinitialisations_mot_de_passe')->value('jeton'))->not->toBe($jeton);

    $this->getJson("/api/v1/reinitialiser/{$jeton}")->assertOk()->assertJsonPath('data.lien_ecole', 'etoiles');
    $this->postJson("/api/v1/reinitialiser/{$jeton}", ['mot_de_passe' => 'faible', 'mot_de_passe_confirmation' => 'faible'])->assertUnprocessable();
    $this->postJson("/api/v1/reinitialiser/{$jeton}", ['mot_de_passe' => 'Nouveau@2027', 'mot_de_passe_confirmation' => 'Nouveau@2027'])
        ->assertOk()->assertJsonPath('data.lien_ecole', 'etoiles');

    expect(DB::table('sessions')->where('id', 'ancienne')->exists())->toBeFalse();
    $this->postJson("/api/v1/reinitialiser/{$jeton}", ['mot_de_passe' => 'Autre@2027x', 'mot_de_passe_confirmation' => 'Autre@2027x'])->assertStatus(410);
    $this->postJson('/api/v1/connexion', ['ecole' => 'etoiles', 'email' => 'admin@etoiles.test', 'mot_de_passe' => 'Nouveau@2027'])->assertOk();
});

it('refuse le lien après une heure', function () {
    $this->postJson('/api/v1/mot-de-passe-oublie', ['ecole' => 'etoiles', 'email' => 'admin@etoiles.test'])->assertOk();
    $jeton = jetonRecu();

    $this->travel(61)->minutes();
    $this->getJson("/api/v1/reinitialiser/{$jeton}")->assertStatus(410);
});

it('répond pareil pour un e-mail inconnu, un parent ou une autre école, sans rien envoyer', function () {
    $parent = membreDe($this->etoiles, 'parent', ['email' => 'parent@etoiles.test', 'telephone' => '+237655000111']);

    $reponses = [
        $this->postJson('/api/v1/mot-de-passe-oublie', ['ecole' => 'etoiles', 'email' => 'personne@etoiles.test'])->assertOk()->json('message'),
        $this->postJson('/api/v1/mot-de-passe-oublie', ['ecole' => 'etoiles', 'email' => $parent->email])->assertOk()->json('message'),
        $this->postJson('/api/v1/mot-de-passe-oublie', ['ecole' => 'autre-ecole', 'email' => 'admin@etoiles.test'])->assertOk()->json('message'),
    ];

    expect(array_unique($reponses))->toHaveCount(1);
    Notification::assertNothingSent();
});

it('n\'envoie pas plus de 3 liens par heure au même compte', function () {
    foreach (range(1, 5) as $i) {
        $this->postJson('/api/v1/mot-de-passe-oublie', ['ecole' => 'etoiles', 'email' => 'admin@etoiles.test'])->assertOk();
    }

    Notification::assertSentToTimes($this->admin, MessageCompte::class, 3);
});
