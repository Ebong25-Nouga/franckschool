<?php

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Structure\Modeles\Niveau;
use Illuminate\Http\Client\Request as RequeteHttp;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Str;
use Tests\Outils\EcoleAvecCours;

/*
 * Lot 8a (décision 098) : les parents paient la scolarité en ligne avec Nelsius.
 * Nelsius est simulé (Http::fake) : aucune vraie clé, aucun vrai argent.
 * 4e = 150 000 FCFA. Avant chaque test, Marie a déjà payé 140 000 au guichet : reste 10 000.
 */
uses(EcoleAvecCours::class);

const CLE_TEST = 'sk_test_fauxcle12345678';
const SECRET_WEBHOOK = 'whsec_fauxsecret123';

beforeEach(function () {
    $this->preparerEcoleAvecCours();
    $niveau = Niveau::where(['libelle' => '4e', 'sous_systeme' => 'francophone', 'enseignement' => 'secondaire_general'])->value('id');
    $this->putJson("/api/v1/etoiles/frais/{$niveau}", ['annee_scolaire_id' => $this->annee->id, 'total' => 150000, 'tranches' => [
        ['libelle' => 'Inscription', 'montant' => 25000, 'date_limite' => '2026-09-05'],
        ['libelle' => 'Tranche 1', 'montant' => 125000, 'date_limite' => '2026-09-30'],
    ]])->assertOk();

    $this->caissiere = membreDe($this->etoiles, 'secretaire');
    $this->donnerDroit($this->caissiere, 'caisse');
    $this->connecter($this->caissiere);
    $this->postJson("/api/v1/etoiles/caisse/inscriptions/{$this->inscriptions['Marie']}/paiements", [
        'montant' => 140000, 'mode' => 'especes', 'payeur_nom' => 'NGONO Pauline', 'payeur_telephone' => '699111222',
        'cle_idempotence' => (string) Str::uuid(),
    ])->assertCreated();

    $this->nelsius = ['status' => 'pending', 'amount' => null, 'echec_ouverture' => false];
    Http::fake(function (RequeteHttp $requete) {
        if (str_ends_with($requete->url(), '/checkout/initiate')) {
            return $this->nelsius['echec_ouverture']
                ? Http::response(['message' => 'erreur'], 500)
                : Http::response(['success' => true, 'data' => ['checkout_url' => 'https://pay.nelsiuspay.com/c/essai']]);
        }

        $reference = basename(parse_url($requete->url(), PHP_URL_PATH));

        return Http::response(['data' => ['reference' => $reference, 'status' => $this->nelsius['status'],
            'amount' => $this->nelsius['amount'] ?? (int) DB::table('paiements_en_ligne')->where('reference', $reference)->value('montant'), 'transaction_code' => 'TXN-ESSAI', 'operator' => 'MTN_MOMO_CMR']]);
    });
});

function activerNelsius(): void
{
    test()->connecter(test()->admin);
    confirmerMotDePasse();
    test()->putJson('/api/v1/etoiles/parametres/paiement-en-ligne', ['cle_secrete' => CLE_TEST, 'secret_webhook' => SECRET_WEBHOOK])->assertOk();
    test()->connecter(test()->parentMarie);
}

function payerEnLigne(int $montant, string $prenom = 'Marie')
{
    return test()->postJson('/api/v1/etoiles/parent/eleves/'.test()->eleves[$prenom].'/paiement-en-ligne', ['montant' => $montant]);
}

function avisNelsius(string $reference, string $secret = SECRET_WEBHOOK, string $ecole = 'etoiles')
{
    $corps = json_encode(['event' => 'payment.success', 'data' => ['reference' => $reference, 'status' => 'completed', 'amount' => 999999]]);
    nouvelleDemande();

    return test()->call('POST', "/api/v1/webhooks/nelsius/{$ecole}", [], [], [], [
        'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json',
        'HTTP_X_NELSIUS_SIGNATURE' => hash_hmac('sha256', (string) $corps, $secret),
    ], $corps);
}

function etatEnLigne()
{
    return test()->getJson('/api/v1/etoiles/parent/eleves/'.test()->eleves['Marie'].'/paiement-en-ligne')->assertOk();
}

it('reste fermé tant que l\'école n\'a pas collé sa clé Nelsius', function () {
    $this->connecter($this->parentMarie);

    etatEnLigne()->assertJsonPath('data.actif', false);
    payerEnLigne(5000)->assertStatus(409)->assertJsonPath('message', 'Le paiement en ligne n\'est pas encore disponible pour cette école. Vous pouvez payer à la caisse.');

    Http::assertNothingSent();
    expect(DB::table('paiements_en_ligne')->count())->toBe(0);
});

it('ouvre la page Nelsius avec la clé de l\'école, frais payés par le parent', function () {
    activerNelsius();

    $reponse = payerEnLigne(10000)->assertCreated()->assertJsonPath('data.adresse', 'https://pay.nelsiuspay.com/c/essai');
    $reference = $reponse->json('data.reference');

    expect($reference)->toMatch('/^FS-[0-9A-Z]{26}$/')
        ->and(DB::table('paiements_en_ligne')->where('reference', $reference)->value('statut'))->toBe('en_attente');
    Http::assertSent(fn (RequeteHttp $r) => str_ends_with($r->url(), '/checkout/initiate')
        && $r->header('X-Api-Key')[0] === CLE_TEST
        && $r['amount'] === 10000 && $r['currency'] === 'XAF' && $r['fee_bearer'] === 'customer' && $r['reference'] === $reference
        && str_contains($r['return_url'], '/parent/paiements/retour?reference='.$reference));
});

it('laisse payer un parent qui a déjà beaucoup consulté son espace (un compteur de limite par adresse)', function () {
    activerNelsius();
    foreach (range(1, 15) as $i) {
        test()->getJson('/api/v1/etoiles/parent/eleves/'.test()->eleves['Marie'].'/scolarite')->assertOk();
    }

    payerEnLigne(5000)->assertCreated();
});

it('réserve le montant en cours : le second paiement est limité au reste, puis bloqué', function () {
    activerNelsius();
    payerEnLigne(6000)->assertCreated();

    etatEnLigne()->assertJsonPath('data.scolarite.reste', 10000)->assertJsonPath('data.scolarite.reserve', 6000)
        ->assertJsonPath('data.scolarite.maximum', 4000)->assertJsonPath('data.en_cours.0.mien', true);
    payerEnLigne(5000)->assertStatus(422)->assertJsonPath('errors.montant.0', 'Vous pouvez payer au plus 4 000 FCFA.');
    payerEnLigne(4000)->assertCreated();
    payerEnLigne(1000)->assertStatus(422)->assertJsonPath('errors.montant.0', 'Un paiement de 10 000 FCFA est déjà en cours pour cet enfant. Réessayez dans quelques minutes.');
});

it('libère la réservation après 15 minutes', function () {
    activerNelsius();
    payerEnLigne(10000)->assertCreated();
    payerEnLigne(1000)->assertStatus(422);

    $this->travel(16)->minutes();
    nouvelleDemande();

    etatEnLigne()->assertJsonPath('data.scolarite.maximum', 10000)->assertJsonPath('data.en_cours', []);
    payerEnLigne(10000)->assertCreated();
});

it('refuse un montant sous le minimum, et la scolarité déjà soldée', function () {
    activerNelsius();
    payerEnLigne(500)->assertStatus(422)->assertJsonPath('errors.montant.0', 'Montant minimum : 1 000 FCFA.');

    $this->connecter($this->caissiere);
    $this->postJson("/api/v1/etoiles/caisse/inscriptions/{$this->inscriptions['Marie']}/paiements", [
        'montant' => 10000, 'mode' => 'especes', 'payeur_nom' => 'NGONO Pauline', 'cle_idempotence' => (string) Str::uuid(),
    ])->assertCreated();
    $this->connecter($this->parentMarie);

    payerEnLigne(1000)->assertStatus(422)->assertJsonPath('errors.montant.0', 'La scolarité est déjà soldée.');
});

it('libère la réservation si la page Nelsius ne s\'ouvre pas', function () {
    activerNelsius();
    $this->nelsius['echec_ouverture'] = true;

    payerEnLigne(10000)->assertStatus(502);

    expect(DB::table('paiements_en_ligne')->value('statut'))->toBe('echoue');
    etatEnLigne()->assertJsonPath('data.scolarite.maximum', 10000);
});

it('avis Nelsius signé : l\'argent entre une seule fois dans la caisse, avec reçu et notifications', function () {
    activerNelsius();
    $reference = payerEnLigne(10000)->assertCreated()->json('data.reference');
    $this->nelsius['status'] = 'completed';

    avisNelsius($reference)->assertOk();
    avisNelsius($reference)->assertOk();

    $paiement = DB::table('paiements_en_ligne')->where('reference', $reference)->first();
    $transaction = DB::table('transactions')->where('reference_externe', $reference)->first();
    expect($paiement->statut)->toBe('reussi')->and($paiement->montant_en_trop)->toBe(0)
        ->and($paiement->operateur)->toBe('MTN_MOMO_CMR')->and($paiement->code_transaction)->toBe('TXN-ESSAI')
        ->and(DB::table('paiements')->count())->toBe(2)
        ->and($transaction->montant)->toBe(10000)
        ->and(DB::table('modes_paiement')->where('id', $transaction->mode_paiement_id)->value('code'))->toBe('en_ligne')
        ->and(DB::table('paiements')->where('id', $paiement->paiement_id)->value('reste_apres'))->toBe(0)
        ->and(DB::table('recus')->count())->toBe(2)
        ->and(DB::table('notifications')->where(['utilisateur_id' => $this->caissiere->id, 'type' => 'paiement_en_ligne'])->count())->toBe(1)
        ->and(DB::table('notifications')->where(['utilisateur_id' => $this->parentMarie->id, 'type' => 'paiement_recu'])->count())->toBe(2);

    // Le contenu de l'avis (montant 999 999) n'est jamais cru : c'est l'état relu chez Nelsius qui compte.
    Http::assertSent(fn (RequeteHttp $r) => str_ends_with($r->url(), '/payments/'.$reference) && $r->method() === 'GET');
    etatEnLigne()->assertJsonPath('data.scolarite.reste', 0);
});

it('refuse un avis mal signé, d\'une autre école ou d\'une école sans clé', function () {
    activerNelsius();
    $reference = payerEnLigne(10000)->assertCreated()->json('data.reference');
    $this->nelsius['status'] = 'completed';

    avisNelsius($reference, 'mauvais-secret')->assertStatus(401);
    avisNelsius($reference, SECRET_WEBHOOK, 'lundi')->assertNotFound();
    avisNelsius($reference, SECRET_WEBHOOK, 'inconnue')->assertNotFound();

    expect(DB::table('paiements_en_ligne')->value('statut'))->toBe('en_attente')
        ->and(DB::table('paiements')->count())->toBe(1);
});

it('ne crédite pas si Nelsius donne un autre montant', function () {
    activerNelsius();
    $reference = payerEnLigne(10000)->assertCreated()->json('data.reference');
    $this->nelsius = ['status' => 'completed', 'amount' => 5000, 'echec_ouverture' => false];

    avisNelsius($reference)->assertOk();

    expect(DB::table('paiements_en_ligne')->value('statut'))->toBe('en_attente')
        ->and(DB::table('paiements')->count())->toBe(1);
});

it('plan B : la page de retour redemande l\'état et range le paiement', function () {
    activerNelsius();
    $reference = payerEnLigne(10000)->assertCreated()->json('data.reference');

    $this->getJson("/api/v1/etoiles/parent/paiements-en-ligne/{$reference}")->assertOk()
        ->assertJsonPath('data.statut', 'en_attente')->assertJsonPath('data.recu', null);

    $this->nelsius['status'] = 'completed';
    nouvelleDemande();
    $this->getJson("/api/v1/etoiles/parent/paiements-en-ligne/{$reference}")->assertOk()
        ->assertJsonPath('data.statut', 'reussi')->assertJsonPath('data.recu.numero', 'REC-2026-00002')
        ->assertJsonPath('data.eleve.prenom', 'Marie');
});

it('paiement échoué : rien en caisse et la réservation est libérée', function () {
    activerNelsius();
    $reference = payerEnLigne(10000)->assertCreated()->json('data.reference');
    $this->nelsius['status'] = 'failed';

    avisNelsius($reference)->assertOk();

    expect(DB::table('paiements_en_ligne')->value('statut'))->toBe('echoue')->and(DB::table('paiements')->count())->toBe(1);
    etatEnLigne()->assertJsonPath('data.scolarite.maximum', 10000);
});

it('crédite quand même un paiement validé en retard (après « expiré » ou « échoué »)', function () {
    activerNelsius();
    $lent = payerEnLigne(4000)->assertCreated()->json('data.reference');

    // Le parent tarde : la page de retour voit « pending » après 15 minutes → expiré.
    $this->travel(16)->minutes();
    nouvelleDemande();
    $this->getJson("/api/v1/etoiles/parent/paiements-en-ligne/{$lent}")->assertOk()->assertJsonPath('data.statut', 'expire');

    // Il valide enfin son code : Nelsius dit « payé », l'avis arrive.
    $this->nelsius['status'] = 'completed';
    avisNelsius($lent)->assertOk();
    expect(DB::table('paiements_en_ligne')->where('reference', $lent)->value('statut'))->toBe('reussi');

    // Premier essai refusé, puis réussi sur la même page Nelsius.
    $this->nelsius['status'] = 'failed';
    $reessai = payerEnLigne(6000)->assertCreated()->json('data.reference');
    avisNelsius($reessai)->assertOk();
    expect(DB::table('paiements_en_ligne')->where('reference', $reessai)->value('statut'))->toBe('echoue');
    $this->nelsius['status'] = 'completed';
    avisNelsius($reessai)->assertOk();

    expect(DB::table('paiements_en_ligne')->where('reference', $reessai)->value('statut'))->toBe('reussi')
        ->and(DB::table('transactions')->whereIn('reference_externe', [$lent, $reessai])->count())->toBe(2);
    etatEnLigne()->assertJsonPath('data.scolarite.reste', 0);
});

it('argent arrivé en trop : crédité jusqu\'au solde, le reste noté et la caisse prévenue', function () {
    activerNelsius();
    $reference = payerEnLigne(10000)->assertCreated()->json('data.reference');

    // Le parent valide son code très tard : après 15 minutes, la part est libérée et 4 000 sont payés au guichet.
    $this->travel(16)->minutes();
    $this->connecter($this->caissiere);
    $this->postJson("/api/v1/etoiles/caisse/inscriptions/{$this->inscriptions['Marie']}/paiements", [
        'montant' => 4000, 'mode' => 'especes', 'payeur_nom' => 'NGONO Pauline', 'cle_idempotence' => (string) Str::uuid(),
    ])->assertCreated();

    $this->nelsius['status'] = 'completed';
    avisNelsius($reference)->assertOk();

    $paiement = DB::table('paiements_en_ligne')->first();
    expect($paiement->statut)->toBe('reussi')->and($paiement->montant_en_trop)->toBe(4000)
        ->and(DB::table('paiements')->where('id', $paiement->paiement_id)->value('montant'))->toBe(6000)
        ->and(DB::table('notifications')->where(['utilisateur_id' => $this->caissiere->id, 'type' => 'paiement_en_ligne'])->value('texte'))
        ->toContain('4 000 FCFA en trop');
});

it('un parent ne paie et ne voit que pour SES enfants', function () {
    activerNelsius();
    payerEnLigne(5000, 'Luc')->assertNotFound();
    $this->getJson("/api/v1/etoiles/parent/eleves/{$this->eleves['Luc']}/paiement-en-ligne")->assertNotFound();

    $reference = payerEnLigne(5000)->assertCreated()->json('data.reference');
    $autreParent = membreDe($this->etoiles, 'parent');
    $this->connecter($autreParent);
    $this->getJson("/api/v1/etoiles/parent/paiements-en-ligne/{$reference}")->assertNotFound();
});

it('garde la clé chiffrée, ne la renvoie jamais et la réserve à l\'administration', function () {
    confirmerMotDePasse();
    $this->connecter($this->caissiere);
    $this->putJson('/api/v1/etoiles/parametres/paiement-en-ligne', ['cle_secrete' => CLE_TEST, 'secret_webhook' => SECRET_WEBHOOK])->assertForbidden();

    $this->connecter($this->admin);
    $this->putJson('/api/v1/etoiles/parametres/paiement-en-ligne', ['cle_secrete' => 'pk_live_123', 'secret_webhook' => 'a b'])
        ->assertStatus(422)->assertJsonValidationErrors(['cle_secrete', 'secret_webhook']);

    $reponse = $this->putJson('/api/v1/etoiles/parametres/paiement-en-ligne', ['cle_secrete' => CLE_TEST, 'secret_webhook' => SECRET_WEBHOOK])
        ->assertOk()->assertJsonPath('data.actif', true)->assertJsonPath('data.mode', 'test')->assertJsonPath('data.fin_cle', '5678')
        ->assertJsonPath('data.adresse_webhook', rtrim((string) config('app.url'), '/').'/api/v1/webhooks/nelsius/etoiles');

    $brut = DB::table('parametres_etablissements')->where('etablissement_id', $this->etoiles->id)->first();
    expect($reponse->getContent())->not->toContain(CLE_TEST)->not->toContain(SECRET_WEBHOOK)
        ->and($brut->nelsius_cle_secrete)->not->toContain('sk_test')
        ->and($this->getJson('/api/v1/etoiles/parametres')->getContent())->not->toContain('nelsius');

    $this->deleteJson('/api/v1/etoiles/parametres/paiement-en-ligne')->assertOk()->assertJsonPath('data.actif', false);
});

it('ne propose jamais le mode « en ligne » au guichet', function () {
    $this->connecter($this->caissiere);

    expect(collect($this->getJson('/api/v1/etoiles/caisse/modes')->assertOk()->json('data'))->pluck('code'))->not->toContain('en_ligne');
    $this->postJson("/api/v1/etoiles/caisse/inscriptions/{$this->inscriptions['Marie']}/paiements", [
        'montant' => 1000, 'mode' => 'en_ligne', 'reference_externe' => 'X1', 'payeur_nom' => 'X', 'cle_idempotence' => (string) Str::uuid(),
    ])->assertStatus(422)->assertJsonValidationErrors('mode');
});

/*
 * Décision 099 : Franck School met en pause le paiement en ligne (une école ou toutes).
 */
function superAdminPaiements(): Utilisateur
{
    $super = Utilisateur::factory()->superAdmin()->create()->fresh();
    test()->connecter($super);

    return $super;
}

it('met en pause une école : le parent ne peut plus lancer de paiement, les clés restent', function () {
    activerNelsius();
    superAdminPaiements();

    $this->postJson("/api/v1/plateforme/paiements-en-ligne/{$this->etoiles->id}/bloquer")->assertOk()
        ->assertJsonPath('data.bloque', true)->assertJsonPath('data.configure', true)->assertJsonPath('data.fin_cle', '5678');
    expect(DB::table('journal_activites')->where('module', 'Paiement en ligne')->whereNull('etablissement_id')->count())->toBe(1);

    $this->connecter($this->parentMarie);
    etatEnLigne()->assertJsonPath('data.actif', false)->assertJsonPath('data.en_pause', true);
    payerEnLigne(5000)->assertStatus(409)->assertJsonPath('message', 'Le paiement en ligne est en pause pour le moment. Réessayez plus tard ou payez à la caisse.');

    $this->connecter($this->admin);
    $this->getJson('/api/v1/etoiles/parametres/paiement-en-ligne')->assertOk()
        ->assertJsonPath('data.actif', true)->assertJsonPath('data.bloque', true);
    expect(DB::table('parametres_etablissements')->where('etablissement_id', $this->etoiles->id)->value('nelsius_cle_secrete'))->not->toBeNull();

    superAdminPaiements();
    $this->postJson("/api/v1/plateforme/paiements-en-ligne/{$this->etoiles->id}/debloquer")->assertOk()->assertJsonPath('data.bloque', false);
    $this->connecter($this->parentMarie);
    payerEnLigne(5000)->assertCreated();
});

it('confirme quand même un paiement déjà lancé pendant la pause (avis Nelsius et page retour)', function () {
    activerNelsius();
    $avis = payerEnLigne(4000)->assertCreated()->json('data.reference');
    $retour = payerEnLigne(3000)->assertCreated()->json('data.reference');

    superAdminPaiements();
    $this->postJson("/api/v1/plateforme/paiements-en-ligne/{$this->etoiles->id}/bloquer")->assertOk();

    $this->nelsius['status'] = 'completed';
    avisNelsius($avis)->assertOk();
    expect(DB::table('paiements_en_ligne')->where('reference', $avis)->value('statut'))->toBe('reussi');

    $this->connecter($this->parentMarie);
    $this->getJson("/api/v1/etoiles/parent/paiements-en-ligne/{$retour}")->assertOk();
    expect(DB::table('paiements_en_ligne')->where('reference', $retour)->value('statut'))->toBe('reussi');
});

it('met en pause puis reprend toutes les écoles d\'un coup, et liste leur état', function () {
    activerNelsius();
    superAdminPaiements();

    $this->postJson('/api/v1/plateforme/paiements-en-ligne/bloquer-tout')->assertOk();
    $liste = collect($this->getJson('/api/v1/plateforme/paiements-en-ligne')->assertOk()->json('data'));
    expect($liste->every(fn ($e) => $e['bloque'] === true))->toBeTrue()
        ->and($liste->firstWhere('id', $this->etoiles->id))->toMatchArray(['configure' => true, 'mode' => 'test', 'fin_cle' => '5678'])
        ->and(json_encode($liste))->not->toContain(CLE_TEST)->not->toContain(SECRET_WEBHOOK);

    $this->postJson('/api/v1/plateforme/paiements-en-ligne/bloquer-tout')->assertOk()->assertJsonPath('data.changees', 0);
    $this->postJson('/api/v1/plateforme/paiements-en-ligne/debloquer-tout')->assertOk();
    expect(DB::table('parametres_etablissements')->whereNotNull('nelsius_bloque_a')->count())->toBe(0)
        ->and(DB::table('journal_activites')->where('module', 'Paiement en ligne')->count())->toBe(2);
});

it('réserve la pause à Franck School : l\'école et les parents ne peuvent pas la lever', function () {
    activerNelsius();
    $this->postJson("/api/v1/plateforme/paiements-en-ligne/{$this->etoiles->id}/bloquer")->assertForbidden();

    $this->connecter($this->admin);
    $this->getJson('/api/v1/plateforme/paiements-en-ligne')->assertForbidden();
    $this->postJson('/api/v1/plateforme/paiements-en-ligne/debloquer-tout')->assertForbidden();
});

/*
 * B70 : le guichet respecte un paiement en ligne en cours ; vérification automatique toutes les heures.
 */
function encaisserAuGuichet(int $montant)
{
    test()->connecter(test()->caissiere);

    return test()->postJson('/api/v1/etoiles/caisse/inscriptions/'.test()->inscriptions['Marie'].'/paiements', [
        'montant' => $montant, 'mode' => 'especes', 'payeur_nom' => 'NGONO Pauline', 'payeur_telephone' => '699111222',
        'cle_idempotence' => (string) Str::uuid(),
    ]);
}

it('refuse au guichet la part déjà en cours de paiement en ligne', function () {
    activerNelsius();
    payerEnLigne(6000)->assertCreated();

    expect(encaisserAuGuichet(5000)->assertStatus(422)->json('errors.montant.0'))->toContain('vous pouvez encaisser au plus 4');
    encaisserAuGuichet(4000)->assertCreated();
});

it('refuse tout paiement au guichet quand le paiement en ligne en cours couvre tout le reste', function () {
    activerNelsius();
    payerEnLigne(10000)->assertCreated();

    expect(encaisserAuGuichet(1000)->assertStatus(422)->json('errors.montant.0'))->toContain('couvre tout le reste');

    // Après 15 minutes sans paiement, la part est libérée.
    $this->travel(16)->minutes();
    encaisserAuGuichet(1000)->assertCreated();
});

it('encaisse toutes les heures un paiement dont l\'avis Nelsius s\'est perdu, une seule fois', function () {
    activerNelsius();
    $reference = payerEnLigne(4000)->assertCreated()->json('data.reference');
    $this->nelsius['status'] = 'completed';

    $this->artisan('paiements-en-ligne:verifier')->assertSuccessful();
    expect(DB::table('paiements_en_ligne')->where('reference', $reference)->value('statut'))->toBe('en_attente');

    $this->travel(20)->minutes();
    $this->artisan('paiements-en-ligne:verifier')->assertSuccessful();
    $this->artisan('paiements-en-ligne:verifier')->assertSuccessful();

    expect(DB::table('paiements_en_ligne')->where('reference', $reference)->value('statut'))->toBe('reussi')
        ->and(DB::table('transactions')->where('reference_externe', $reference)->count())->toBe(1);
});

it('laisse de côté les paiements de plus de 3 jours', function () {
    activerNelsius();
    $reference = payerEnLigne(4000)->assertCreated()->json('data.reference');
    $this->nelsius['status'] = 'completed';

    $this->travel(4)->days();
    $this->artisan('paiements-en-ligne:verifier')->assertSuccessful();

    expect(DB::table('paiements_en_ligne')->where('reference', $reference)->value('statut'))->toBe('en_attente');
});

it('ne revérifie un paiement échoué que pendant une heure', function () {
    activerNelsius();
    $this->nelsius['echec_ouverture'] = true;
    $reference = payerEnLigne(4000)->json('data.reference')
        ?? DB::table('paiements_en_ligne')->orderByDesc('id')->value('reference');
    expect(DB::table('paiements_en_ligne')->where('reference', $reference)->value('statut'))->toBe('echoue');
    $this->nelsius = ['status' => 'completed', 'amount' => null, 'echec_ouverture' => false];

    $this->travel(2)->hours();
    $this->artisan('paiements-en-ligne:verifier')->assertSuccessful();

    expect(DB::table('paiements_en_ligne')->where('reference', $reference)->value('statut'))->toBe('echoue');
});
