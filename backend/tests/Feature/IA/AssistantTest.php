<?php

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Eleves\Modeles\Eleve;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\IA\NomsCaches;
use App\Domaines\Journal\Modeles\JournalActivite;
use App\Domaines\Structure\Modeles\Niveau;
use Illuminate\Http\Client\Request as Demande;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use Tests\Outils\EcoleAvecCours;

/*
 * Assistant IA de la secrétaire (décision 112), avec un FAUX Gemini : aucun
 * appel ne sort. Collège Les Étoiles, 4e A : Luc, Marie, Paul. Numéros inventés.
 */
uses(EcoleAvecCours::class);

const URL_IA = '/api/v1/etoiles/assistant';

beforeEach(function () {
    $this->preparerEcoleAvecCours();
    config(['gemini.cle' => 'fausse-cle-de-test']);
    $this->super = Utilisateur::factory()->superAdmin()->create()->fresh();
    $this->secretaire = membreDe($this->etoiles, 'secretaire', ['nom' => 'EKOTTO', 'prenom' => 'Nadine']);
    Http::preventStrayRequests();
    ouvrirIA($this->etoiles->id);
    $this->connecter($this->secretaire);
});

/** Le Super Admin allume l'assistant et l'ouvre à une école. */
function ouvrirIA(int $ecoleId, int $quota = 15, string $periode = 'jour', bool $actif = true): void
{
    test()->connecter(test()->super);
    test()->putJson('/api/v1/plateforme/ia', ['active' => true])->assertOk();
    test()->putJson("/api/v1/plateforme/ia/ecoles/{$ecoleId}", ['actif' => $actif, 'quota' => $quota, 'periode' => $periode])->assertOk();
}

/** @param  array<string, mixed>  $donnees */
function fauxGemini(array $donnees, string $fin = 'STOP'): void
{
    Http::fake(['generativelanguage.googleapis.com/*' => Http::response([
        'candidates' => [['content' => ['parts' => [['text' => 'je réfléchis', 'thought' => true], ['text' => json_encode($donnees)]]], 'finishReason' => $fin]],
        'usageMetadata' => ['promptTokenCount' => 100, 'candidatesTokenCount' => 20, 'thoughtsTokenCount' => 5],
    ])]);
}

function fauxChoix(string $type, string $classe = '', string $periode = 'annee', string $texte = ''): void
{
    fauxGemini(['type' => $type, 'classe' => $classe, 'periode' => $periode, 'texte' => $texte]);
}

/** @return array<string, mixed> */
function eleveLu(array $plus = []): array
{
    return [
        'nom' => 'FOTSO', 'prenom' => 'Aline', 'sexe' => 'F', 'date_naissance' => '2013-05-02', 'classe' => '4ème A',
        'parents' => [['nom' => 'FOTSO', 'prenom' => 'Rose', 'telephone' => '655 00 01 11', 'lien' => 'mere']], 'a_verifier' => [], ...$plus,
    ];
}

function photo(): UploadedFile
{
    return UploadedFile::fake()->image('fiche.jpg', 300, 400);
}

/** @return array<string, mixed> */
function ligneValidee(int $classeId, array $eleve = []): array
{
    return ['classe_id' => $classeId, 'eleve' => [
        'nom' => 'FOTSO', 'prenom' => 'Aline', 'sexe' => 'F', 'date_naissance' => '2013-05-02',
        'tuteurs' => [['nom' => 'FOTSO', 'prenom' => 'Rose', 'telephone' => '655000111', 'lien' => 'mere']], ...$eleve,
    ]];
}

function poserFrais(): void
{
    $niveau = Niveau::where(['libelle' => '4e', 'sous_systeme' => 'francophone', 'enseignement' => 'secondaire_general'])->value('id');
    test()->connecter(test()->admin);
    test()->putJson("/api/v1/etoiles/frais/{$niveau}", ['annee_scolaire_id' => test()->annee->id, 'total' => 150000, 'tranches' => [
        ['libelle' => 'Inscription', 'montant' => 150000, 'date_limite' => '2026-09-30'],
    ]])->assertOk();
    test()->donnerDroit(test()->secretaire, 'caisse');
    test()->connecter(test()->secretaire);
    test()->postJson('/api/v1/etoiles/caisse/inscriptions/'.test()->inscriptions['Marie'].'/paiements', [
        'montant' => 40000, 'mode' => 'especes', 'payeur_nom' => 'NGONO Pauline', 'payeur_telephone' => '699111222', 'cle_idempotence' => (string) Str::uuid(),
    ])->assertCreated();
}

// ——— Accès ———

it('est éteint sans clé, sans interrupteur ou sans école choisie', function () {
    $this->getJson(URL_IA)->assertOk()->assertJsonPath('data.ouvert', true)->assertJsonPath('data.restantes', 15);

    config(['gemini.cle' => '']);
    $this->getJson(URL_IA)->assertJsonPath('data.ouvert', false);
    $this->postJson(URL_IA.'/question', ['texte' => 'Bonjour'])->assertForbidden();

    config(['gemini.cle' => 'fausse-cle-de-test']);
    ouvrirIA($this->etoiles->id, actif: false);
    $this->connecter($this->secretaire);
    $this->postJson(URL_IA.'/question', ['texte' => 'Bonjour'])->assertForbidden();
    Http::assertNothingSent();
});

it('est réservé aux secrétaires', function () {
    foreach ([$this->admin, $this->kamga, $this->parentMarie] as $autre) {
        $this->connecter($autre);
        $this->getJson(URL_IA)->assertOk()->assertJsonPath('data.ouvert', false);
        $this->postJson(URL_IA.'/question', ['texte' => 'Bonjour'])->assertForbidden();
    }
    nouvelleDemande();
    $this->connecter(membreDe($this->lundi, 'secretaire'));
    $this->getJson(URL_IA)->assertNotFound();
});

// ——— Compteur ———

it('compte les demandes réussies de toute l’école et s’arrête au quota', function () {
    ouvrirIA($this->etoiles->id, 2);
    fauxChoix('autre');
    $this->connecter($this->secretaire);
    $this->postJson(URL_IA.'/question', ['texte' => 'Bonjour'])->assertOk()->assertJsonPath('compteur.restantes', 1);
    $this->connecter(membreDe($this->etoiles, 'secretaire'));
    $this->postJson(URL_IA.'/question', ['texte' => 'Bonjour'])->assertOk()->assertJsonPath('compteur.restantes', 0);
    $this->postJson(URL_IA.'/question', ['texte' => 'Bonjour'])->assertStatus(429)
        ->assertJsonPath('message', 'Votre école a utilisé toutes ses demandes d\'aujourd\'hui. Le compteur repart demain.');
    Http::assertSentCount(2);

    $this->alHeureDeDouala('00:01', '2026-09-15');
    $this->getJson(URL_IA)->assertJsonPath('data.restantes', 2);
});

it('repart le lundi quand le quota est par semaine', function () {
    ouvrirIA($this->etoiles->id, 1, 'semaine');
    fauxChoix('autre');
    $this->connecter($this->secretaire);
    $this->postJson(URL_IA.'/question', ['texte' => 'Bonjour'])->assertOk();
    $this->alHeureDeDouala('23:30', '2026-09-20');
    $this->getJson(URL_IA)->assertJsonPath('data.restantes', 0);
    $this->alHeureDeDouala('00:10', '2026-09-21');
    $this->getJson(URL_IA)->assertJsonPath('data.restantes', 1);
});

it('ne compte pas une demande ratée et ne montre jamais la clé', function (int $statut, int $attendu) {
    Log::spy();
    Http::fake(['*' => Http::response(['error' => ['message' => 'API key fausse-cle-de-test not valid']], $statut)]);
    $r = $this->postJson(URL_IA.'/question', ['texte' => 'Bonjour'])->assertStatus($attendu);
    expect($r->getContent())->not->toContain('fausse-cle')->and($r->json('message'))->toContain('cette demande n\'est pas comptée');
    Log::shouldHaveReceived('warning')->withArgs(fn (string $m, array $c) => ! str_contains($m.json_encode($c), 'fausse-cle'));
    $this->getJson(URL_IA)->assertJsonPath('data.restantes', 15);
    expect(DB::table('ia_demandes')->value('statut'))->toBe('echouee');
})->with([[400, 502], [429, 502], [500, 502]]);

it('ne compte pas une réponse coupée ou bloquée', function () {
    fauxGemini(['type' => 'texte'], 'MAX_TOKENS');
    $this->postJson(URL_IA.'/question', ['texte' => 'Bonjour'])->assertStatus(502);
    $this->getJson(URL_IA)->assertJsonPath('data.restantes', 15);
});

it('s’arrête après 20 échecs dans la journée', function () {
    DB::table('ia_demandes')->insert(array_fill(0, 20, ['etablissement_id' => $this->etoiles->id, 'utilisateur_id' => $this->secretaire->id, 'genre' => 'question', 'statut' => 'echouee', 'modele' => 'x', 'created_at' => now()]));
    $this->postJson(URL_IA.'/question', ['texte' => 'Bonjour'])->assertStatus(429);
    Http::assertNothingSent();
});

// ——— Noms cachés ———

it('cache les noms, téléphones et e-mails avant Google et les remet après', function () {
    fauxChoix('texte', texte: 'Chère [PERSONNE_1], appelez le [TELEPHONE_1]. Votre enfant [PERSONNE_2] vous attend.');
    $r = $this->postJson(URL_IA.'/question', ['texte' => 'Écris à Mme Parent Ngono (699 11 12 22, maman@exemple.cm) pour marie : réunion'])->assertOk();

    expect($r->json('data.brouillon'))->toBe('Chère Ngono, appelez le 699 11 12 22. Votre enfant marie vous attend.');
    Http::assertSent(function (Demande $d) {
        $envoi = json_encode($d->data(), JSON_UNESCAPED_UNICODE);

        return $d->hasHeader('x-goog-api-key', 'fausse-cle-de-test') && ! str_contains($d->url(), 'fausse-cle')
            && ! preg_match('/ngono|marie|699|exemple\.cm|NGONO/i', $envoi)
            && str_contains($envoi, 'pour [PERSONNE_2] : réunion') && $d['store'] === false;
    });
});

it('cache aussi les noms du texte précédent', function () {
    fauxChoix('texte', texte: 'Bonjour [PERSONNE_1].');
    $this->postJson(URL_IA.'/question', ['texte' => 'Plus court', 'precedent' => 'Bonjour ABENA Luc, comment allez-vous ?'])
        ->assertOk()->assertJsonPath('data.brouillon', 'Bonjour ABENA Luc.');
    Http::assertSent(fn (Demande $d) => ! preg_match('/abena/i', json_encode($d->data())));
});

it('cache aussi un élève mis à la corbeille', function () {
    ecole()->dans($this->etoiles->id, function () {
        DB::table('eleves')->where('nom', 'ABENA')->update(['deleted_at' => now()]);
        expect(NomsCaches::deLEcole(ecole())->cacher('Dossier Abena'))->toBe('Dossier [PERSONNE_1]');
    });
});

it('laisse les mots courants et les noms des autres écoles', function () {
    ecole()->dans($this->etoiles->id, function () {
        $noms = NomsCaches::deLEcole(ecole());
        expect($noms->cacher('Écris un rappel de paiement pour la classe de 4e A'))->toBe('Écris un rappel de paiement pour la classe de 4e A')
            ->and($noms->cacher('Jean NGONO-Abena et Paul'))->toBe('Jean [PERSONNE_1] et [PERSONNE_2]')
            ->and($noms->remettre('PERSONNE_2 et [PERSONNE_9]'))->toBe('Paul et [PERSONNE_9]');
    });
});

it('ne garde ni la question ni la réponse dans la base', function () {
    fauxChoix('texte', texte: 'Un texte très reconnaissable');
    $this->postJson(URL_IA.'/question', ['texte' => 'Question très reconnaissable'])->assertOk();
    expect(json_encode(DB::table('ia_demandes')->get()).json_encode(DB::table('journal_activites')->get()))->not->toContain('reconnaissable');
});

// ——— Questions sur les chiffres ———

it('montre les restes à payer lus dans la base, sans les envoyer à Google', function () {
    poserFrais();
    fauxChoix('reste_a_payer');
    $r = $this->postJson(URL_IA.'/question', ['texte' => 'Qui doit encore payer ?'])->assertOk();
    expect($r->json('data.tableau.lignes'))->toBe([['4e A', '3', '410 000 FCFA']])
        ->and($r->json('data.tableau.total'))->toBe('Total : 410 000 FCFA');

    Http::assertSent(fn (Demande $d) => ! str_contains(json_encode($d->data()), '410'));
});

it('montre le détail d’une classe, puis l’argent reçu', function () {
    poserFrais();
    Http::fake(['generativelanguage.googleapis.com/*' => Http::sequence()
        ->push(reponseBrute(['type' => 'reste_a_payer', 'classe' => '4e A', 'periode' => 'annee', 'texte' => '']))
        ->push(reponseBrute(['type' => 'encaissements', 'classe' => '', 'periode' => 'mois', 'texte' => '']))]);

    $lignes = $this->postJson(URL_IA.'/question', ['texte' => 'Et en 4e A ?'])->assertOk()->json('data.tableau.lignes');
    expect($lignes)->toHaveCount(3)->and($lignes[1])->toBe(['NGONO Marie', '40 000 FCFA', '110 000 FCFA']);

    $r = $this->postJson(URL_IA.'/question', ['texte' => 'Argent reçu ce mois ?'])->assertOk();
    expect($r->json('data.tableau.lignes'))->toBe([['Espèces', '1', '40 000 FCFA']]);
});

/** @param  array<string, mixed>  $donnees */
function reponseBrute(array $donnees): array
{
    return ['candidates' => [['content' => ['parts' => [['text' => json_encode($donnees)]]], 'finishReason' => 'STOP']]];
}

it('ne montre pas toute l’école à la place d’une classe introuvable', function () {
    poserFrais();
    Http::fake(['generativelanguage.googleapis.com/*' => Http::sequence()
        ->push(reponseBrute(['type' => 'reste_a_payer', 'classe' => '4ème a', 'periode' => 'annee', 'texte' => '']))
        ->push(reponseBrute(['type' => 'reste_a_payer', 'classe' => 'Terminale Z', 'periode' => 'annee', 'texte' => '']))]);
    expect($this->postJson(URL_IA.'/question', ['texte' => 'En 4ème a ?'])->json('data.tableau.lignes'))->toHaveCount(3);
    $this->postJson(URL_IA.'/question', ['texte' => 'En Terminale Z ?'])->assertOk()->assertJsonPath('data.tableau', null)
        ->assertJsonPath('data.intro', 'Je ne trouve pas la classe « Terminale Z » cette année. Écrivez son nom comme dans la page Classes.');
});

it('dit que les frais ne sont pas fixés au lieu de « rien à payer »', function () {
    $this->donnerDroit($this->secretaire, 'caisse');
    $this->connecter($this->secretaire);
    fauxChoix('reste_a_payer');
    expect($this->postJson(URL_IA.'/question', ['texte' => 'Qui doit ?'])->json('data.intro'))->toContain('pas encore fixés pour : 4e A');
});

it('compte l’argent du jour à l’heure de Douala', function () {
    poserFrais();
    fauxChoix('encaissements', periode: 'jour');
    $this->alHeureDeDouala('00:10', '2026-09-20');
    // 00 h 05 à Douala, le 20.
    DB::table('transactions')->update(['created_at' => '2026-09-19 23:05:00']);
    expect($this->postJson(URL_IA.'/question', ['texte' => 'Aujourd’hui ?'])->json('data.tableau.total'))->toBe('Total : 40 000 FCFA');
    // 23 h 55, la veille.
    DB::table('transactions')->update(['created_at' => '2026-09-19 22:55:00']);
    $this->postJson(URL_IA.'/question', ['texte' => 'Aujourd’hui ?'])->assertOk()->assertJsonPath('data.tableau', null);
});

it('refuse les chiffres sans le droit qui va avec', function (string $type) {
    fauxChoix($type);
    $this->postJson(URL_IA.'/question', ['texte' => 'Combien ?'])->assertOk()
        ->assertJsonPath('data.type', 'refus')->assertJsonPath('data.tableau', null);
})->with(['reste_a_payer', 'encaissements', 'absences']);

it('compte les absences non justifiées par classe', function () {
    $this->donnerDroit($this->secretaire, 'absences');
    $this->connecter($this->secretaire);
    $this->postJson('/api/v1/etoiles/absences', ['inscription_id' => $this->inscriptions['Luc'], 'type' => 'absence', 'date_absence' => '2026-09-14'])->assertCreated();
    fauxChoix('absences', periode: 'semaine');
    $r = $this->postJson(URL_IA.'/question', ['texte' => 'Absences ?'])->assertOk();
    expect($r->json('data.tableau.lignes'))->toBe([['4e A', '1', '0']]);
});

it('ne modifie et ne supprime rien, même si on le demande', function () {
    $avant = [Eleve::withoutGlobalScopes()->count(), DB::table('inscriptions')->count(), DB::table('journal_activites')->count()];
    fauxChoix('action');
    $this->postJson(URL_IA.'/question', ['texte' => 'Supprime Luc ABENA'])->assertOk()->assertJsonPath('data.type', 'action');
    expect([Eleve::withoutGlobalScopes()->count(), DB::table('inscriptions')->count(), DB::table('journal_activites')->count()])->toBe($avant);
});

// ——— Fiche papier ———

it('lit une fiche papier et rend seulement un brouillon', function () {
    $this->donnerDroit($this->secretaire, 'inscriptions');
    $this->connecter($this->secretaire);
    $avant = DB::table('eleves')->count();
    fauxGemini(['eleves' => [
        eleveLu(),
        eleveLu(['nom' => 'Ngono', 'prenom' => 'MARIE', 'sexe' => 'X', 'date_naissance' => '2013-02-31', 'classe' => 'Terminale Z',
            'parents' => [['nom' => 'NGONO', 'prenom' => '', 'telephone' => '12', 'lien' => 'voisin']], 'a_verifier' => ['nom', 'pirate']]),
    ]]);

    $r = $this->post(URL_IA.'/fiche', ['fiche' => photo()], ['Accept' => 'application/json'])->assertOk()->assertJsonPath('compteur.restantes', 14);
    expect($r->json('data.eleves.0'))->toMatchArray(['nom' => 'FOTSO', 'classe_id' => $this->quatriemeA['id'], 'a_verifier' => [], 'existe' => null])
        ->and($r->json('data.eleves.0.parents.0'))->toMatchArray(['telephone_valide' => true, 'lien' => 'mere'])
        ->and($r->json('data.eleves.1'))->toMatchArray(['sexe' => '', 'date_naissance' => '', 'classe_id' => null, 'a_verifier' => ['nom', 'sexe', 'date_naissance', 'classe']])
        ->and($r->json('data.eleves.1.existe.date_naissance'))->toBe('2013-03-12')
        ->and($r->json('data.eleves.1.parents.0'))->toMatchArray(['telephone_valide' => false, 'lien' => ''])
        ->and(DB::table('eleves')->count())->toBe($avant);
    Http::assertSent(fn (Demande $d) => $d['contents'][0]['parts'][0]['inlineData']['mimeType'] === 'image/jpeg');
});

it('demande le droit inscriptions et un vrai fichier image', function () {
    $this->post(URL_IA.'/fiche', ['fiche' => photo()], ['Accept' => 'application/json'])->assertForbidden();
    $this->donnerDroit($this->secretaire, 'inscriptions');
    $this->connecter($this->secretaire);
    // Un programme renommé en .jpg : le contenu est vérifié, pas le nom.
    $faux = (string) tempnam(sys_get_temp_dir(), 'ia');
    file_put_contents($faux, '<?php echo 1;');
    $this->post(URL_IA.'/fiche', ['fiche' => new UploadedFile($faux, 'fiche.jpg', 'image/jpeg', test: true)], ['Accept' => 'application/json'])->assertUnprocessable();
    unlink($faux);
    Http::assertNothingSent();
});

/** Une fiche lue par la secrétaire connectée ; rend le numéro de la demande. */
function ficheLue(): int
{
    test()->donnerDroit(test()->secretaire, 'inscriptions');
    test()->connecter(test()->secretaire);
    fauxGemini(['eleves' => [eleveLu()]]);

    return test()->post(URL_IA.'/fiche', ['fiche' => photo()], ['Accept' => 'application/json'])->assertOk()->json('data.demande_id');
}

it('enregistre les lignes relues par la secrétaire et garde sa signature', function () {
    $id = ficheLue();
    $lignes = [ligneValidee($this->quatriemeA['id']), ligneValidee($this->quatriemeA['id'], ['prenom' => 'Boris', 'sexe' => 'M'])];
    $this->postJson(URL_IA."/fiche/{$id}/enregistrer", ['lignes' => $lignes])->assertCreated()->assertJsonPath('data.enregistres', 2);

    $ligne = JournalActivite::where('module', 'Assistant IA')->where('sujet_type', 'ia_demande')->sole();
    expect($ligne->utilisateur_id)->toBe($this->secretaire->id)
        ->and($ligne->description)->toContain('2 élève(s)')->toContain('EKOTTO')
        ->and($ligne->proprietes['eleves'])->toBe(['FOTSO Aline (4e A)', 'FOTSO Boris (4e A)'])
        ->and(Inscription::withoutGlobalScopes()->where('inscrit_par', $this->secretaire->id)->count())->toBe(2);

    // Double clic : rien en double.
    $this->postJson(URL_IA."/fiche/{$id}/enregistrer", ['lignes' => $lignes])->assertStatus(409);
});

it('n’enregistre rien si une seule ligne est fausse', function () {
    $id = ficheLue();
    $avant = DB::table('eleves')->count();
    $deja = ['nom' => 'NGONO', 'prenom' => 'Marie', 'date_naissance' => '2013-03-12'];
    $r = $this->postJson(URL_IA."/fiche/{$id}/enregistrer", ['lignes' => [ligneValidee($this->quatriemeA['id']), ligneValidee($this->quatriemeA['id'], $deja)]])->assertUnprocessable();
    expect(array_key_first($r->json('errors')))->toStartWith('lignes.1');
    $this->postJson(URL_IA."/fiche/{$id}/enregistrer", ['lignes' => [ligneValidee($this->quatriemeA['id'], ['tuteurs' => []])]])
        ->assertUnprocessable()->assertJsonValidationErrors('lignes.0.eleve.tuteurs');
    expect(DB::table('eleves')->count())->toBe($avant);

    // Corrigée, la même fiche passe.
    $this->postJson(URL_IA."/fiche/{$id}/enregistrer", ['lignes' => [ligneValidee($this->quatriemeA['id'])]])->assertCreated();
});

it('refuse la fiche d’une autre personne ou la classe d’une autre école', function () {
    $id = ficheLue();
    $autre = membreDe($this->etoiles, 'secretaire');
    $this->donnerDroit($autre, 'inscriptions');
    $this->connecter($autre);
    $this->postJson(URL_IA."/fiche/{$id}/enregistrer", ['lignes' => [ligneValidee($this->quatriemeA['id'])]])->assertNotFound();

    $this->connecter($this->secretaire);
    $this->postJson(URL_IA."/fiche/{$id}/enregistrer", ['lignes' => [ligneValidee(999999)]])->assertStatus(422);
    $question = DB::table('ia_demandes')->insertGetId(['etablissement_id' => $this->etoiles->id, 'utilisateur_id' => $this->secretaire->id, 'genre' => 'question', 'statut' => 'reussie', 'modele' => 'x']);
    $this->postJson(URL_IA."/fiche/{$question}/enregistrer", ['lignes' => [ligneValidee($this->quatriemeA['id'])]])->assertNotFound();
});

it('signale un élève écrit deux fois et une classe pleine, sans rien enregistrer', function () {
    $id = ficheLue();
    $avant = DB::table('eleves')->count();
    $a = $this->quatriemeA['id'];
    $this->postJson(URL_IA."/fiche/{$id}/enregistrer", ['lignes' => [ligneValidee($a), ligneValidee($a, ['nom' => 'Fotso', 'prenom' => 'ALINE'])]])
        ->assertUnprocessable()->assertJsonPath('errors', ['lignes.1' => ['Cet élève est écrit deux fois sur la fiche. Décochez une des deux lignes.']]);

    // Luc, Marie, Paul + 1 place : la 2e ligne ne tient plus.
    DB::table('classes')->where('id', $a)->update(['capacite' => 4]);
    $r = $this->postJson(URL_IA."/fiche/{$id}/enregistrer", ['lignes' => [ligneValidee($a), ligneValidee($a, ['prenom' => 'Boris'])]])->assertUnprocessable();
    expect(array_key_first($r->json('errors')))->toStartWith('lignes.1')->and(DB::table('eleves')->count())->toBe($avant);
});

it('refuse l’enregistrement sans le droit inscriptions, même pour sa propre fiche', function () {
    $id = ficheLue();
    $autre = membreDe($this->etoiles, 'secretaire');
    DB::table('ia_demandes')->where('id', $id)->update(['utilisateur_id' => $autre->id]);
    $this->connecter($autre);
    $this->postJson(URL_IA."/fiche/{$id}/enregistrer", ['lignes' => [ligneValidee($this->quatriemeA['id'])]])->assertForbidden();
});

it('prévient quand la feuille a plus de 40 élèves', function () {
    $this->donnerDroit($this->secretaire, 'inscriptions');
    $this->connecter($this->secretaire);
    fauxGemini(['il_en_reste' => false, 'eleves' => array_fill(0, 41, eleveLu())]);
    $r = $this->post(URL_IA.'/fiche', ['fiche' => photo()], ['Accept' => 'application/json'])->assertOk()->assertJsonPath('data.il_en_reste', true);
    expect($r->json('data.eleves'))->toHaveCount(40);
});

// ——— Super Admin ———

it('montre au Super Admin le nombre de demandes, jamais la clé', function () {
    fauxChoix('autre');
    $this->postJson(URL_IA.'/question', ['texte' => 'Bonjour'])->assertOk();
    $this->connecter($this->super);
    $r = $this->getJson('/api/v1/plateforme/ia')->assertOk()->assertJsonPath('data.cle_presente', true)->assertJsonPath('data.active', true);
    expect(collect($r->json('data.ecoles'))->firstWhere('id', $this->etoiles->id))->toMatchArray(['actif' => true, 'quota' => 15, 'utilisees' => 1, 'mois' => 1])
        ->and($r->getContent())->not->toContain('fausse-cle')
        ->and(JournalActivite::where('module', 'Assistant IA')->count())->toBe(2);

    $this->putJson("/api/v1/plateforme/ia/ecoles/{$this->etoiles->id}", ['actif' => true, 'quota' => 0, 'periode' => 'mois'])->assertJsonValidationErrors(['quota', 'periode']);
    $this->connecter($this->admin);
    $this->getJson('/api/v1/plateforme/ia')->assertForbidden();
});
