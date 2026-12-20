<?php

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Acces\ReglesMotDePasse;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification;
use Tests\Outils\EcoleAvecCours;

/*
 * Lot 9c (décision 103) : le parent entre avec son téléphone et un code de 6 chiffres.
 * Exemple : la secrétaire clique « Donner l'accès » pour la maman de Luc (677000001),
 * lit le code provisoire au téléphone ; la maman l'utilise une fois, puis choisit
 * son propre code. Numéros inventés.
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

function choisirCode(string $code, ?string $confirmation = null)
{
    return test()->postJson('/api/v1/connexion-parent/choisir-code', ['mot_de_passe' => $code, 'mot_de_passe_confirmation' => $confirmation ?? $code]);
}

it('donne un code provisoire de 6 chiffres, puis le parent choisit son propre code et entre', function () {
    $reponse = donnerAcces($this->tuteurLuc)->assertOk()
        ->assertJsonPath('data.telephone', '+237677000001')
        ->assertJsonPath('data.tuteur.acces.etat', 'code_provisoire');
    $code = $reponse->json('data.code');
    expect($code)->toMatch('/^\d{6}$/')->and(ReglesMotDePasse::codeTropSimple($code))->toBeFalse();

    parentEntre('677 00 00 01', $code)->assertOk()->assertJsonPath('data.doit_choisir_code', true);

    choisirCode('123456')->assertUnprocessable()->assertJsonValidationErrors('mot_de_passe');
    choisirCode('482915', '482916')->assertUnprocessable()->assertJsonPath('errors.mot_de_passe.0', 'Les deux codes ne sont pas identiques.');
    choisirCode($code)->assertUnprocessable()->assertJsonPath('errors.mot_de_passe.0', 'Choisissez un code différent de celui du secrétariat.');
    choisirCode('482915')->assertOk()->assertJsonPath('data.espace', 'parent');

    $compte = Utilisateur::find(DB::table('tuteurs')->where('id', $this->tuteurLuc)->value('utilisateur_id'));
    expect($compte->code_provisoire_expire_le)->toBeNull()->and($compte->mot_de_passe_change_le)->not->toBeNull();

    parentEntre('+237677000001', $code)->assertUnprocessable();
    parentEntre('+237677000001', '482915')->assertOk()->assertJsonPath('data.espace', 'parent');
});

it('refuse le code provisoire après 7 jours', function () {
    $code = donnerAcces($this->tuteurLuc)->json('data.code');

    $this->travel(8)->days();
    parentEntre('677000001', $code)->assertStatus(410);
});

it('ne laisse pas choisir son code sans être passé par le code provisoire', function () {
    app('auth')->forgetGuards();
    test()->withHeader('Referer', 'http://localhost');
    choisirCode('482915')->assertStatus(410);
});

it('bloque le compte 30 minutes après 5 codes faux, même avec le bon code ensuite', function () {
    $code = donnerAcces($this->tuteurLuc)->json('data.code');
    $faux = $code === '000000' ? '111111' : '000000';

    foreach (range(1, 4) as $i) {
        parentEntre('677000001', $faux)->assertUnprocessable()->assertJsonPath('errors.code.0', 'Numéro ou code incorrect.');
    }
    parentEntre('677000001', $faux)->assertStatus(429);
    parentEntre('677000001', $code)->assertStatus(429);

    $this->travel(31)->minutes();
    parentEntre('677000001', $code)->assertOk()->assertJsonPath('data.doit_choisir_code', true);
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
    parentEntre('699111222', $second)->assertOk()->assertJsonPath('data.doit_choisir_code', true);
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

it('annule le code provisoire après 15 codes faux en tout : le secrétariat doit en redonner un', function () {
    $code = donnerAcces($this->tuteurLuc)->json('data.code');
    $faux = $code === '000000' ? '111111' : '000000';

    foreach (range(1, 3) as $tour) {
        foreach (range(1, 5) as $i) {
            parentEntre('677000001', $faux);
        }
        $this->travel(31)->minutes();
    }
    parentEntre('677000001', $code)->assertStatus(410);

    $nouveau = donnerAcces($this->tuteurLuc)->json('data.code');
    parentEntre('677000001', $nouveau)->assertOk()->assertJsonPath('data.doit_choisir_code', true);
});

it('refuse de choisir son code si le secrétariat a donné un autre code entre-temps', function () {
    $code = donnerAcces($this->tuteurLuc)->json('data.code');
    parentEntre('677000001', $code)->assertOk()->assertJsonPath('data.doit_choisir_code', true);
    $session = session()->all();

    $this->travel(2)->seconds();
    donnerAcces($this->tuteurLuc)->assertOk();

    app('auth')->forgetGuards();
    $this->withSession($session);
    choisirCode('482915')->assertStatus(410);
});
