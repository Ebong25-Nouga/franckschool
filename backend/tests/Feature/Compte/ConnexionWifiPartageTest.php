<?php

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Notification;

/*
 * Tout le personnel d'une école partage l'adresse IP du Wi-Fi : une personne qui se trompe
 * ne bloque pas les autres, mais un pirate qui essaie beaucoup de comptes est arrêté (décision 111).
 */
beforeEach(function () {
    preparerCatalogue();
    Notification::fake();
    $this->etoiles = creerEcole(['slug' => 'etoiles', 'code' => 'CBE']);
    foreach (['administrateur' => 'directeur', 'secretaire' => 'secretaire'] as $type => $nom) {
        membreDe($this->etoiles, $type, ['email' => $nom.'@etoiles.test', 'password' => Hash::make('Secret-2026')]);
    }
    $this->withHeader('Referer', 'http://localhost');
});

function depuisWifi(string $email, string $motDePasse, string $ip = '41.202.10.5')
{
    test()->withServerVariables(['REMOTE_ADDR' => $ip]);

    return test()->postJson('/api/v1/connexion', ['ecole' => 'etoiles', 'email' => $email, 'mot_de_passe' => $motDePasse]);
}

it('bloque la personne qui se trompe 5 fois et laisse entrer les autres sur le même Wi-Fi', function () {
    foreach (range(1, 5) as $_) {
        depuisWifi('secretaire@etoiles.test', 'mauvais')->assertUnprocessable();
    }

    depuisWifi('secretaire@etoiles.test', 'Secret-2026')->assertStatus(429);
    depuisWifi('directeur@etoiles.test', 'Secret-2026')->assertOk()->assertJsonPath('data.espace', 'admin');
});

it('débloque la personne après 15 minutes, avec un code par e-mail', function () {
    foreach (range(1, 5) as $_) {
        depuisWifi('secretaire@etoiles.test', 'mauvais')->assertUnprocessable();
    }
    $this->travel(16)->minutes();

    depuisWifi('secretaire@etoiles.test', 'Secret-2026')->assertStatus(202);
});

it('bloque tout le Wi-Fi après 30 essais faux, même avec une bonne connexion au milieu', function () {
    foreach (range(1, 30) as $i) {
        // Le site accepte 20 demandes par minute et par adresse : on laisse passer la minute.
        if ($i % 15 === 0) {
            $this->travel(61)->seconds();
        }
        if ($i === 20) {
            depuisWifi('directeur@etoiles.test', 'Secret-2026')->assertOk();
            $this->postJson('/api/v1/deconnexion')->assertOk();
            app('auth')->forgetGuards();
        }
        depuisWifi("inconnu{$i}@etoiles.test", 'mauvais')->assertUnprocessable();
    }
    $this->travel(61)->seconds();

    depuisWifi('directeur@etoiles.test', 'Secret-2026')->assertStatus(429)
        ->assertJsonPath('errors.email.0', fn (string $message) => str_starts_with($message, 'Trop d\'essais.'));
    depuisWifi('directeur@etoiles.test', 'Secret-2026', '41.202.99.9')->assertOk();
});

it('compte ensemble les essais faux quand l\'e-mail est écrit autrement', function () {
    foreach (['secretaire@etoiles.test', 'SECRETAIRE@etoiles.test', 'secrétaire@etoiles.test', 'sécretaire@etoiles.test', 'secretairé@etoiles.test'] as $email) {
        depuisWifi($email, 'mauvais')->assertUnprocessable();
    }

    depuisWifi('secretaire@etoiles.test', 'Secret-2026')->assertStatus(429);
    depuisWifi('sècretaire@etoiles.test', 'Secret-2026')->assertStatus(429);
});

it('compte un e-mail inconnu comme un compte qui existe : le blocage ne révèle rien', function (string $nom) {
    foreach (["{$nom}@etoiles.test", "{$nom}é@etoiles.test", "{$nom}è@etoiles.test", "{$nom}e@etoiles.test", "{$nom}\u{FE0F}e@etoiles.test", "{$nom}\u{034F}e@etoiles.test"] as $email) {
        depuisWifi($email, 'mauvais')->assertUnprocessable();
    }

    depuisWifi("{$nom}é@etoiles.test", 'mauvais')->assertStatus(429);
})->with(['compte qui existe' => 'secretair', 'e-mail inconnu' => 'inconnu']);

it('laisse entrer tout de suite la personne qui vient de changer son mot de passe oublié', function () {
    foreach (range(1, 5) as $_) {
        depuisWifi('secretaire@etoiles.test', 'mauvais')->assertUnprocessable();
    }
    $jeton = str_repeat('j', 48);
    DB::table('reinitialisations_mot_de_passe')->insert([
        'utilisateur_id' => DB::table('utilisateurs')->where('email', 'secretaire@etoiles.test')->value('id'),
        'jeton' => hash('sha256', $jeton), 'ip' => '41.202.10.5', 'expire_le' => now()->addHour(), 'created_at' => now(), 'updated_at' => now(),
    ]);

    $this->postJson("/api/v1/reinitialiser/{$jeton}", ['mot_de_passe' => 'Nouveau@2027', 'mot_de_passe_confirmation' => 'Nouveau@2027'])->assertOk();

    depuisWifi('secretaire@etoiles.test', 'Nouveau@2027')->assertOk();
});

it('ne mélange pas un compte avec une adresse qui lui ressemble (faux « e » russe)', function () {
    foreach (range(1, 5) as $_) {
        depuisWifi("s\u{0435}cretaire@etoiles.test", 'mauvais')->assertUnprocessable();
    }

    depuisWifi('secretaire@etoiles.test', 'Secret-2026')->assertOk();
});
