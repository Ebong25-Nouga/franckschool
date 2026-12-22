<?php

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Acces\ReglesMotDePasse;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Tests\Outils\EcoleAvecCours;

/*
 * Lot 9c (décisions 103 et 106) : le parent entre avec son téléphone et un code de 6 chiffres.
 * Exemple : la secrétaire clique « Donner l'accès » pour la maman de Luc (677000001) et
 * lui remet le code. Ce code ne change pas de lui-même ; si la maman l'oublie, la
 * secrétaire le revoit (« Voir le code ») ou en donne un nouveau. Numéros inventés.
 */

uses(EcoleAvecCours::class);

beforeEach(function () {
    $this->preparerEcoleAvecCours();
    $this->tuteurLuc = (int) DB::table('tuteurs')->where('telephone', '+237677000001')->value('id');
    $this->tuteurMarie = (int) DB::table('tuteurs')->where('telephone', '+237699111222')->value('id');
});

function donnerAcces(int $tuteurId)
{
    test()->connecter(test()->admin);

    return test()->postJson("/api/v1/etoiles/tuteurs/{$tuteurId}/acces");
}

/** Le parent arrive sur la page de l'école, sans personne connectée. */
function parentEntre(string $telephone, string $code, string $ecole = 'etoiles')
{
    app('auth')->forgetGuards();
    nouvelleDemande();

    return test()->withHeader('Referer', 'http://localhost')
        ->postJson('/api/v1/connexion-parent', ['ecole' => $ecole, 'telephone' => $telephone, 'code' => $code]);
}

function compteDuTuteur(int $tuteurId): Utilisateur
{
    return Utilisateur::findOrFail(DB::table('tuteurs')->where('id', $tuteurId)->value('utilisateur_id'));
}

it('donne un code de 6 chiffres qui ouvre tout de suite l\'espace parent, sans date de fin', function () {
    $reponse = donnerAcces($this->tuteurLuc)->assertOk()
        ->assertJsonPath('data.telephone', '+237677000001')
        ->assertJsonPath('data.tuteur.acces.etat', 'actif')
        ->assertJsonPath('data.tuteur.acces.code_visible', true);
    $code = $reponse->json('data.code');
    expect($code)->toMatch('/^\d{6}$/')->and(ReglesMotDePasse::codeTropSimple($code))->toBeFalse();

    $compte = compteDuTuteur($this->tuteurLuc);
    expect($compte->code_provisoire_expire_le)->toBeNull()
        ->and($compte->code_parent_chiffre)->toBe($code)
        ->and(DB::table('utilisateurs')->where('id', $compte->id)->value('code_parent_chiffre'))->not->toContain($code)
        ->and($compte->toArray())->not->toHaveKey('code_parent_chiffre');

    $this->travel(60)->days();
    parentEntre('677 00 00 01', $code)->assertOk()->assertJsonPath('data.espace', 'parent');
    expect(DB::table('journal_activites')->where('description', 'like', "%{$code}%")->exists())->toBeFalse();
});

it('refuse un ancien code provisoire de 7 jours déjà passé', function () {
    $code = donnerAcces($this->tuteurLuc)->json('data.code');
    compteDuTuteur($this->tuteurLuc)->forceFill(['code_provisoire_expire_le' => now()->subDay()])->saveQuietly();

    parentEntre('677000001', $code)->assertStatus(410);
});

it('laisse entrer un ancien compte dont le code provisoire est encore valable, sans étape « choisir son code »', function () {
    $code = donnerAcces($this->tuteurLuc)->json('data.code');
    compteDuTuteur($this->tuteurLuc)->forceFill(['code_provisoire_expire_le' => now()->addDay()])->saveQuietly();

    parentEntre('677000001', $code)->assertOk()->assertJsonPath('data.espace', 'parent');
    $this->postJson('/api/v1/connexion-parent/choisir-code', [])->assertNotFound();
});

it('garde la copie quand le même code est redonné, et l\'efface si le mot de passe change autrement', function () {
    $code = donnerAcces($this->tuteurLuc)->json('data.code');
    $compte = compteDuTuteur($this->tuteurLuc);

    $compte->forceFill(['password' => $code, 'code_parent_chiffre' => $code])->save();
    expect($compte->refresh()->code_parent_chiffre)->toBe($code);

    $compte->forceFill(['password' => 'AutreMotDePasse#2026'])->save();
    expect($compte->refresh()->code_parent_chiffre)->toBeNull();
});

it('ne laisse pas le parent changer son code lui-même', function () {
    $code = donnerAcces($this->tuteurLuc)->json('data.code');
    parentEntre('677000001', $code)->assertOk();

    $this->putJson('/api/v1/compte/mot-de-passe', ['actuel' => $code, 'mot_de_passe' => '482915', 'mot_de_passe_confirmation' => '482915'])
        ->assertForbidden();
    expect(compteDuTuteur($this->tuteurLuc)->code_parent_chiffre)->toBe($code);
});

it('« Voir le code » redonne le même code, après le mot de passe redemandé, et l\'écrit au journal sans le code', function () {
    $code = donnerAcces($this->tuteurLuc)->json('data.code');

    $this->postJson("/api/v1/etoiles/tuteurs/{$this->tuteurLuc}/code")->assertStatus(423);

    confirmerMotDePasse();
    $this->postJson("/api/v1/etoiles/tuteurs/{$this->tuteurLuc}/code")->assertOk()
        ->assertJsonPath('data.code', $code)->assertJsonPath('data.telephone', '+237677000001');

    $ligne = DB::table('journal_activites')->where('action', 'consultation')->latest('id')->first();
    expect($ligne->description)->toContain('Code de l\'espace parent affiché')->not->toContain($code)
        ->and($ligne->utilisateur_id)->toBe($this->admin->id);
});

it('ne montre jamais le code dans la liste ni dans la fiche', function () {
    $code = donnerAcces($this->tuteurLuc)->json('data.code');

    expect($this->getJson('/api/v1/etoiles/tuteurs')->assertOk()->getContent())->not->toContain($code)
        ->and($this->getJson("/api/v1/etoiles/tuteurs/{$this->tuteurLuc}")->assertOk()->getContent())->not->toContain($code);
});

it('limite « Voir le code » à 10 fois par heure et par personne', function () {
    donnerAcces($this->tuteurLuc)->assertOk();
    confirmerMotDePasse();

    foreach (range(1, 10) as $i) {
        $this->postJson("/api/v1/etoiles/tuteurs/{$this->tuteurLuc}/code")->assertOk();
    }
    $this->postJson("/api/v1/etoiles/tuteurs/{$this->tuteurLuc}/code")->assertStatus(429);
});

it('« Voir le code » reste dans l\'école : une autre école ne voit pas ce parent', function () {
    donnerAcces($this->tuteurLuc)->assertOk();
    nouvelleDemande();
    $autre = membreDe($this->lundi, 'administrateur');
    $this->connecter($autre);
    confirmerMotDePasse();

    $this->postJson("/api/v1/lundi/tuteurs/{$this->tuteurLuc}/code")->assertNotFound();
    $this->postJson("/api/v1/etoiles/tuteurs/{$this->tuteurLuc}/code")->assertNotFound();
});

it('« Voir le code » est réservé au personnel qui a le droit « parents »', function () {
    donnerAcces($this->tuteurLuc)->assertOk();
    $this->connecter($this->parentMarie);
    confirmerMotDePasse();

    $this->postJson("/api/v1/etoiles/tuteurs/{$this->tuteurLuc}/code")->assertForbidden();
});

it('un ancien compte sans copie du code demande « Nouveau code »', function () {
    donnerAcces($this->tuteurLuc)->assertOk();
    compteDuTuteur($this->tuteurLuc)->forceFill(['code_parent_chiffre' => null])->saveQuietly();

    $this->getJson("/api/v1/etoiles/tuteurs/{$this->tuteurLuc}")->assertJsonPath('data.acces.code_visible', false);
    confirmerMotDePasse();
    $this->postJson("/api/v1/etoiles/tuteurs/{$this->tuteurLuc}/code")->assertUnprocessable()
        ->assertJsonPath('errors.code.0', 'Code pas encore visible : cliquez sur « Nouveau code » pour en donner un.');
});

it('lot 11 : un inconnu qui tape 5 faux codes ne bloque que son appareil, le parent entre depuis le sien', function () {
    $code = donnerAcces($this->tuteurLuc)->json('data.code');
    $faux = $code === '000000' ? '111111' : '000000';

    foreach (range(1, 5) as $i) {
        test()->withServerVariables(['REMOTE_ADDR' => '203.0.113.7']);
        parentEntre('677000001', $faux);
    }
    test()->withServerVariables(['REMOTE_ADDR' => '203.0.113.7']);
    parentEntre('677000001', $code)->assertStatus(429);

    test()->withServerVariables(['REMOTE_ADDR' => '198.51.100.20']);
    parentEntre('677000001', $code)->assertOk()->assertJsonPath('data.espace', 'parent');
});

it('lot 11 : un numéro inconnu est bloqué avec le même message qu\'un numéro de parent', function () {
    $code = donnerAcces($this->tuteurLuc)->json('data.code');
    $faux = $code === '000000' ? '111111' : '000000';

    $reponses = [];
    foreach (['677000001', '655999888'] as $numero) {
        foreach (range(1, 4) as $i) {
            parentEntre($numero, $faux)->assertUnprocessable()->assertJsonPath('errors.code.0', 'Numéro ou code incorrect.');
        }
        $reponses[] = parentEntre($numero, $faux)->assertStatus(429)->json('errors.code.0');
    }

    expect($reponses[0])->toBe($reponses[1])->toContain('Trop d\'essais avec ce numéro');
});

function codeFaux(string $code): string
{
    return $code === '000000' ? '111111' : '000000';
}

/** 5 codes faux, 15 minutes d'attente, encore 5 codes faux : le numéro est bloqué. */
function bloquerParent(string $telephone, string $faux)
{
    foreach (range(1, 5) as $_) {
        parentEntre($telephone, $faux);
    }
    test()->travel(16)->minutes();
    foreach (range(1, 4) as $_) {
        parentEntre($telephone, $faux)->assertUnprocessable();
    }

    return parentEntre($telephone, $faux);
}

const NUMERO_BLOQUE = 'Trop d\'erreurs : ce numéro est bloqué. Demandez un nouveau code au secrétariat de l\'école.';

it('fait attendre 15 minutes après 5 codes faux, même avec le bon code ensuite', function () {
    $code = donnerAcces($this->tuteurLuc)->json('data.code');

    foreach (range(1, 4) as $_) {
        parentEntre('677000001', codeFaux($code))->assertUnprocessable()->assertJsonPath('errors.code.0', 'Numéro ou code incorrect.');
    }
    parentEntre('677000001', codeFaux($code))->assertStatus(429);
    parentEntre('677000001', $code)->assertStatus(429);

    $this->travel(16)->minutes();
    parentEntre('677000001', $code)->assertOk()->assertJsonPath('data.espace', 'parent');
});

it('bloque le numéro sur tous les téléphones après 5 autres codes faux, jusqu\'au nouveau code', function () {
    $code = donnerAcces($this->tuteurLuc)->json('data.code');
    bloquerParent('677000001', codeFaux($code))->assertStatus(429)->assertJsonPath('errors.code.0', NUMERO_BLOQUE);

    test()->withServerVariables(['REMOTE_ADDR' => '198.51.100.30']);
    parentEntre('677000001', $code)->assertStatus(429)->assertJsonPath('errors.code.0', NUMERO_BLOQUE);
    $this->travel(40)->days();
    parentEntre('677000001', $code)->assertStatus(429);

    $this->connecter($this->admin);
    $this->getJson("/api/v1/etoiles/tuteurs/{$this->tuteurLuc}")->assertOk()->assertJsonPath('data.acces', ['etat' => 'bloque', 'code_visible' => false]);
    $nouveau = donnerAcces($this->tuteurLuc)->assertOk()->assertJsonPath('data.tuteur.acces.etat', 'actif')->json('data.code');
    parentEntre('677000001', $nouveau)->assertOk()->assertJsonPath('data.espace', 'parent');
});

it('garde le blocage même si le cache est vidé', function () {
    $code = donnerAcces($this->tuteurLuc)->json('data.code');
    bloquerParent('677000001', codeFaux($code));
    Cache::flush();

    parentEntre('677000001', $code)->assertStatus(410);
});

it('bloque aussi un robot qui change d\'adresse internet à chaque essai', function () {
    $code = donnerAcces($this->tuteurLuc)->json('data.code');
    foreach (range(1, 10) as $i) {
        test()->withServerVariables(['REMOTE_ADDR' => "203.0.113.{$i}"]);
        parentEntre('677000001', codeFaux($code));
    }

    test()->withServerVariables(['REMOTE_ADDR' => '198.51.100.30']);
    parentEntre('677000001', $code)->assertStatus(429)->assertJsonPath('errors.code.0', NUMERO_BLOQUE);
});

it('bloque un numéro inconnu avec le même message : on ne devine pas qui est parent', function () {
    bloquerParent('655999888', '000000')->assertStatus(429)->assertJsonPath('errors.code.0', NUMERO_BLOQUE);
});

it('ne met pas dehors un parent déjà connecté quand un inconnu fait bloquer son numéro', function () {
    $code = donnerAcces($this->tuteurLuc)->json('data.code');
    bloquerParent('677000001', codeFaux($code));

    $this->connecter(compteDuTuteur($this->tuteurLuc));
    $this->getJson('/api/v1/moi')->assertOk()->assertJsonPath('data.espace', 'parent');
});

it('ne gêne pas les autres parents du même Wi-Fi quand un numéro est bloqué', function () {
    $marie = donnerAcces($this->tuteurMarie)->json('data.code');
    bloquerParent('677000001', '000000');

    parentEntre('699111222', $marie)->assertOk();
});

it('laisse entrer 60 fois de suite avec le bon code sur le même Wi-Fi', function () {
    $code = donnerAcces($this->tuteurLuc)->json('data.code');

    foreach (range(1, 60) as $_) {
        parentEntre('677000001', $code)->assertOk();
    }
});

it('fait attendre tout le Wi-Fi 15 minutes après 100 codes faux', function () {
    $code = donnerAcces($this->tuteurLuc)->json('data.code');
    foreach (range(100, 199) as $i) {
        parentEntre("655111{$i}", '000000')->assertUnprocessable();
    }

    parentEntre('677000001', $code)->assertStatus(429)->assertJsonPath('errors.telephone.0', fn (string $m) => str_starts_with($m, 'Trop d\'essais depuis cet appareil.'));
    $this->travel(16)->minutes();
    parentEntre('677000001', $code)->assertOk();
});

it('cherche le numéro seulement parmi les parents de cette école', function () {
    $code = donnerAcces($this->tuteurLuc)->json('data.code');

    parentEntre('677000001', $code, 'lundi')->assertUnprocessable()->assertJsonPath('errors.code.0', 'Numéro ou code incorrect.');
    parentEntre('655999888', $code)->assertUnprocessable()->assertJsonPath('errors.code.0', 'Numéro ou code incorrect.');
});

it('un nouveau code remplace l\'ancien et rattache la fiche au compte parent existant', function () {
    $premier = donnerAcces($this->tuteurMarie)->assertOk()->json('data.code');
    $second = donnerAcces($this->tuteurMarie)->assertOk()->json('data.code');

    expect(DB::table('tuteurs')->where('id', $this->tuteurMarie)->value('utilisateur_id'))->toBe($this->parentMarie->id);
    if ($premier !== $second) {
        parentEntre('699111222', $premier)->assertUnprocessable();
    }
    parentEntre('699111222', $second)->assertOk()->assertJsonPath('data.espace', 'parent');
});

it('réserve « Donner l\'accès » au personnel de l\'école', function () {
    $this->connecter($this->parentMarie);
    $this->postJson("/api/v1/etoiles/tuteurs/{$this->tuteurLuc}/acces")->assertForbidden();
});

it('refuse les codes trop simples', function (string $code) {
    expect(ReglesMotDePasse::codeTropSimple($code))->toBeTrue();
})->with(['111111', '123456', '987654', '121212', '112233', '000000']);

// ─── Accès des enseignants (lot 9b) : un lien par e-mail pour choisir son mot de passe ───

it('envoie à l\'enseignant un lien par e-mail, une seule fois', function () {
    Notification::fake();
    $profId = (int) DB::table('professeurs')->where('utilisateur_id', $this->kamga->id)->value('id');
    $this->connecter($this->admin);

    $this->postJson("/api/v1/etoiles/enseignants/{$profId}/acces")->assertUnprocessable()->assertJsonValidationErrors('email');

    $this->kamga->forceFill(['email' => 'paul.kamga@etoiles.test'])->save();
    $lien = $this->postJson("/api/v1/etoiles/enseignants/{$profId}/acces")->assertOk()
        ->assertJsonPath('data.email_parti', true)->json('data.lien_activation');

    app('auth')->forgetGuards();
    $this->withHeader('Referer', 'http://localhost')
        ->postJson('/api/v1/activer/'.basename($lien), ['mot_de_passe' => 'Maths@2026', 'mot_de_passe_confirmation' => 'Maths@2026'])->assertOk();
    $this->postJson('/api/v1/connexion', ['ecole' => 'etoiles', 'email' => 'paul.kamga@etoiles.test', 'mot_de_passe' => 'Maths@2026'])
        ->assertOk()->assertJsonPath('data.espace', 'prof');

    $this->connecter($this->admin);
    $this->postJson("/api/v1/etoiles/enseignants/{$profId}/acces")->assertUnprocessable()->assertJsonValidationErrors('compte');
});
