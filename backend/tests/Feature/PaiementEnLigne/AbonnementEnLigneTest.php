<?php

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Domaines\Notifications\AvisHorsApplication;
use App\Domaines\Plateforme\Modeles\Abonnement;
use App\Domaines\Plateforme\Modeles\DemandeInscription;
use App\Domaines\Plateforme\Modeles\PaiementAbonnement;
use App\Domaines\Plateforme\Modeles\PlanAbonnement;
use Carbon\CarbonImmutable;
use Database\Seeders\FormulesSeeder;
use Illuminate\Http\Client\Request as RequeteHttp;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification as Envoi;
use Laravel\Sanctum\Sanctum;

/*
 * Lot 8b (décision 100) : les écoles paient Franck School en ligne, sur le compte Nelsius du propriétaire.
 * Nelsius est simulé (Http::fake) : aucune vraie clé, aucun vrai argent.
 * Formule Établissement à 40 000 FCFA/mois → 6 mois = 40 000 × 6 × 0,85 = 204 000 FCFA.
 * Le Collège Les Palmiers finit son abonnement le 30/06/2027 ; nous sommes le 20/06/2027.
 */

const CLE_PROPRIETAIRE = 'sk_test_proprio12345678';
const SECRET_PROPRIETAIRE = 'whsec_proprio123';
const SIX_MOIS = 204000;

beforeEach(function () {
    Envoi::fake();
    preparerCatalogue();
    $this->seed(FormulesSeeder::class);
    $this->travelTo(CarbonImmutable::parse('2027-06-20 10:00', 'Africa/Douala'));
    $this->ecole = creerEcole(['nom' => 'Collège Les Palmiers', 'slug' => 'les-palmiers']);
    $this->admin = membreDe($this->ecole, 'administrateur');
    $this->plan = PlanAbonnement::where('code', 'etablissement')->firstOrFail();
    Abonnement::create([
        'etablissement_id' => $this->ecole->id, 'plan_id' => $this->plan->id, 'statut' => 'actif', 'duree_mois' => 6,
        'mois_offerts' => 0, 'montant' => 200000, 'date_debut' => '2027-01-01', 'date_fin' => '2027-06-30', 'est_essai' => false,
    ]);
    $this->super = Utilisateur::factory()->superAdmin()->create()->fresh();

    $this->nelsius = ['status' => 'pending', 'amount' => null];
    $this->envois = [];
    Http::fake(function (RequeteHttp $requete) {
        if (str_ends_with($requete->url(), '/checkout/initiate')) {
            $this->envois[] = $requete->data() + ['cle' => $requete->header('X-Api-Key')[0] ?? null];

            return Http::response(['success' => true, 'data' => ['checkout_url' => 'https://pay.nelsiuspay.com/c/essai']]);
        }
        $reference = basename(parse_url($requete->url(), PHP_URL_PATH));
        $montant = DB::table('paiements_abonnements')->where('reference_externe', $reference)->value('montant')
            ?? DB::table('demandes_inscription')->where('reference', $reference)->value('montant');

        return Http::response(['data' => ['reference' => $reference, 'status' => $this->nelsius['status'], 'amount' => $this->nelsius['amount'] ?? (int) $montant]]);
    });
});

function enSuperAdmin(): void
{
    Sanctum::actingAs(test()->super);
    nouvelleDemande();
}

function enDirection(): void
{
    Sanctum::actingAs(test()->admin);
    nouvelleDemande();
}

function clesProprietaire(): void
{
    enSuperAdmin();
    confirmerMotDePasse();
    test()->putJson('/api/v1/plateforme/nelsius', ['cle_secrete' => CLE_PROPRIETAIRE, 'secret_webhook' => SECRET_PROPRIETAIRE])->assertOk();
}

function renouveler(int $mois = 6): string
{
    enDirection();

    return test()->postJson('/api/v1/les-palmiers/abonnement/en-ligne', ['plan_id' => test()->plan->id, 'duree_mois' => $mois])
        ->assertCreated()->json('data.reference');
}

function avisProprietaire(string $reference, string $secret = SECRET_PROPRIETAIRE)
{
    $corps = json_encode(['event' => 'payment.success', 'data' => ['reference' => $reference, 'status' => 'completed', 'amount' => 1]]);
    nouvelleDemande();

    return test()->call('POST', '/api/v1/webhooks/nelsius', [], [], [], [
        'CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json',
        'HTTP_X_NELSIUS_SIGNATURE' => hash_hmac('sha256', (string) $corps, $secret),
    ], $corps);
}

function formulaireInscription(array $changements = []): array
{
    return array_merge([
        'nom_ecole' => 'Groupe Scolaire Les Bourgeons', 'type' => 'primaire', 'sous_systeme' => 'francophone',
        'ville' => 'Yaoundé', 'region' => 'Centre', 'contact_prenom' => 'Awa', 'contact_nom' => 'MBALLA',
        'contact_role' => 'Fondatrice', 'email' => 'Awa@Bourgeons.cm', 'telephone' => '677123456',
        'nombre_eleves' => 320, 'plan_id' => test()->plan->id, 'duree_mois' => 6,
    ], $changements);
}

function inscrire(array $changements = []): DemandeInscription
{
    nouvelleDemande();
    $reference = test()->postJson('/api/v1/inscription-en-ligne', formulaireInscription($changements))->assertCreated()->json('data.reference');

    return DemandeInscription::where('reference', $reference)->firstOrFail();
}

it('range les clés du propriétaire chiffrées et ne montre que la fin', function () {
    clesProprietaire();

    $reponse = test()->getJson('/api/v1/plateforme/nelsius')->assertOk();
    expect($reponse->json('data'))->toMatchArray(['actif' => true, 'mode' => 'test', 'fin_cle' => '5678'])
        ->and($reponse->json('data.adresse_webhook'))->toEndWith('/api/v1/webhooks/nelsius')
        ->and($reponse->getContent())->not->toContain(CLE_PROPRIETAIRE)->not->toContain(SECRET_PROPRIETAIRE)
        ->and(DB::table('configurations_plateforme')->where('rubrique', 'nelsius')->pluck('valeur')->implode(' '))
        ->not->toContain(CLE_PROPRIETAIRE)->not->toContain(SECRET_PROPRIETAIRE);

    test()->deleteJson('/api/v1/plateforme/nelsius')->assertOk()->assertJsonPath('data.actif', false);
});

it('réserve les clés du propriétaire à la plateforme', function () {
    enDirection();
    confirmerMotDePasse();
    test()->putJson('/api/v1/plateforme/nelsius', ['cle_secrete' => CLE_PROPRIETAIRE, 'secret_webhook' => SECRET_PROPRIETAIRE])->assertForbidden();
});

it('reste fermé tant que le propriétaire n\'a pas collé sa clé', function () {
    enDirection();
    test()->getJson('/api/v1/les-palmiers/abonnement/en-ligne')->assertOk()->assertJsonPath('data.disponible', false);
    test()->postJson('/api/v1/les-palmiers/abonnement/en-ligne', ['plan_id' => test()->plan->id, 'duree_mois' => 6])->assertStatus(409);
});

it('renouvelle : prix du serveur, frais au propriétaire, abonnement prolongé tout de suite', function () {
    clesProprietaire();
    enDirection();
    test()->getJson('/api/v1/les-palmiers/abonnement/en-ligne')->assertOk()
        ->assertJsonPath('data.disponible', true)->assertJsonPath('data.formules.1.prix.6', SIX_MOIS);

    $reference = renouveler();
    expect(test()->envois[0])->toMatchArray(['amount' => SIX_MOIS, 'fee_bearer' => 'merchant', 'reference' => $reference, 'cle' => CLE_PROPRIETAIRE]);

    // Pas encore payé : invisible dans « Paiements des écoles ».
    enSuperAdmin();
    test()->getJson('/api/v1/plateforme/paiements-abonnements')->assertOk()->assertJsonCount(0, 'data');

    $this->nelsius['status'] = 'completed';
    avisProprietaire($reference)->assertOk();

    $paiement = PaiementAbonnement::where('reference_externe', $reference)->firstOrFail();
    $periode = Abonnement::findOrFail($paiement->abonnement_id);
    expect($paiement->statut)->toBe('confirme')->and($paiement->mode)->toBe('en_ligne')->and($paiement->numero)->toStartWith('PAY-2027-')
        ->and($periode->date_debut->toDateString())->toBe('2027-07-01')->and($periode->date_fin->toDateString())->toBe('2027-12-31');
    Envoi::assertSentTo(test()->super, AvisHorsApplication::class);

    // Un second avis ne prolonge pas deux fois.
    avisProprietaire($reference)->assertOk();
    expect(Abonnement::where('etablissement_id', test()->ecole->id)->count())->toBe(2);

    enSuperAdmin();
    test()->getJson('/api/v1/plateforme/paiements-abonnements')->assertOk()->assertJsonPath('data.0.mode', 'en_ligne');
    test()->getJson('/api/v1/plateforme/revenus?annee=2027')->assertOk()->assertJsonPath('data.par_mode.en_ligne', SIX_MOIS);
    test()->postJson("/api/v1/plateforme/paiements-abonnements/{$paiement->id}/refuser", ['motif' => 'essai refus', 'rembourser' => true])->assertStatus(409);
});

it('la page de retour de l\'école redemande l\'état et montre la nouvelle fin', function () {
    clesProprietaire();
    $reference = renouveler(1);

    test()->getJson("/api/v1/les-palmiers/abonnement/en-ligne/{$reference}")->assertOk()->assertJsonPath('data.statut', 'en_attente');
    $this->nelsius['status'] = 'completed';
    nouvelleDemande();
    test()->getJson("/api/v1/les-palmiers/abonnement/en-ligne/{$reference}")->assertOk()
        ->assertJsonPath('data.statut', 'confirme')->assertJsonPath('data.date_fin', '2027-07-31');

    // Une autre école ne voit pas ce paiement.
    nouvelleDemande();
    $autre = creerEcole(['nom' => 'École Voisine', 'slug' => 'voisine']);
    Sanctum::actingAs(membreDe($autre, 'administrateur'));
    nouvelleDemande();
    test()->getJson("/api/v1/voisine/abonnement/en-ligne/{$reference}")->assertNotFound();
});

it('refuse un avis mal signé et ne crédite pas un montant différent', function () {
    clesProprietaire();
    $reference = renouveler();

    avisProprietaire($reference, 'whsec_mauvais')->assertUnauthorized();
    test()->nelsius = ['status' => 'completed', 'amount' => 1000];
    avisProprietaire($reference)->assertOk();
    expect(PaiementAbonnement::where('reference_externe', $reference)->value('statut'))->toBe('en_attente');

    test()->nelsius = ['status' => 'failed', 'amount' => null];
    avisProprietaire($reference)->assertOk();
    expect(PaiementAbonnement::where('reference_externe', $reference)->value('statut'))->toBe('echoue');
});

it('inscrit une nouvelle école : paiement, puis à vérifier, le propriétaire est prévenu', function () {
    clesProprietaire();
    $demande = inscrire();

    expect($demande->statut)->toBe('paiement_en_cours')->and($demande->montant)->toBe(SIX_MOIS)
        ->and($demande->email)->toBe('awa@bourgeons.cm')
        ->and(test()->envois[0])->toMatchArray(['amount' => SIX_MOIS, 'fee_bearer' => 'merchant']);

    // Pas encore payée : pas dans les Demandes.
    enSuperAdmin();
    test()->getJson('/api/v1/plateforme/demandes-inscription')->assertOk()->assertJsonCount(0, 'data');

    $this->nelsius['status'] = 'completed';
    test()->getJson("/api/v1/inscription-en-ligne/{$demande->reference}")->assertOk()->assertJsonPath('data.statut', 'a_verifier');
    Envoi::assertSentTo(test()->super, AvisHorsApplication::class);

    enSuperAdmin();
    test()->getJson('/api/v1/plateforme/demandes-inscription')->assertOk()
        ->assertJsonPath('a_verifier', 1)->assertJsonPath('data.0.nom_ecole', 'Groupe Scolaire Les Bourgeons');
});

it('valide : l\'école est ouverte, sans essai, payée à partir d\'aujourd\'hui', function () {
    clesProprietaire();
    $demande = inscrire();
    $this->nelsius['status'] = 'completed';
    avisProprietaire($demande->reference)->assertOk();

    enSuperAdmin();
    $reponse = test()->postJson("/api/v1/plateforme/demandes-inscription/{$demande->id}/valider")->assertOk()
        ->assertJsonPath('data.statut', 'validee');
    expect($reponse->json('data.lien_activation'))->toContain('/activer/');

    $ecole = Etablissement::where('nom', 'Groupe Scolaire Les Bourgeons')->firstOrFail();
    $periodes = Abonnement::where('etablissement_id', $ecole->id)->get();
    expect($periodes)->toHaveCount(1)
        ->and($periodes[0]->est_essai)->toBeFalse()->and($periodes[0]->statut)->toBe('actif')
        ->and($periodes[0]->date_debut->toDateString())->toBe('2027-06-20')->and($periodes[0]->date_fin->toDateString())->toBe('2027-12-19')
        ->and(PaiementAbonnement::where('etablissement_id', $ecole->id)->value('statut'))->toBe('confirme')
        ->and(Utilisateur::where('etablissement_id', $ecole->id)->value('statut'))->toBe('en_attente');

    test()->postJson("/api/v1/plateforme/demandes-inscription/{$demande->id}/valider")->assertUnprocessable();
});

it('refuse avec un motif, puis note le remboursement', function () {
    clesProprietaire();
    $demande = inscrire();
    $this->nelsius['status'] = 'completed';
    avisProprietaire($demande->reference)->assertOk();

    enSuperAdmin();
    test()->postJson("/api/v1/plateforme/demandes-inscription/{$demande->id}/refuser", ['motif' => 'non'])->assertUnprocessable();
    test()->postJson("/api/v1/plateforme/demandes-inscription/{$demande->id}/refuser", ['motif' => 'École déjà cliente'])
        ->assertOk()->assertJsonPath('data.statut', 'a_rembourser');
    test()->postJson("/api/v1/plateforme/demandes-inscription/{$demande->id}/valider")->assertUnprocessable();
    test()->postJson("/api/v1/plateforme/demandes-inscription/{$demande->id}/rembourse", ['reference_remboursement' => 'RMB-001'])
        ->assertOk()->assertJsonPath('data.statut', 'rembourse');
    expect(Etablissement::where('nom', 'Groupe Scolaire Les Bourgeons')->exists())->toBeFalse();
});

it('donne au site public le prix de chaque durée, rien pour une formule sur devis', function () {
    $formules = collect(test()->getJson('/api/v1/tarifs')->assertOk()->json('data.formules'))->keyBy('code');
    expect($formules['etablissement']['id'])->toBe(test()->plan->id)
        ->and($formules['etablissement']['prix']['6'])->toBe(SIX_MOIS)
        ->and($formules['premium']['prix'])->toBeNull();
});

it('refuse le robot qui remplit le champ caché et une formule sur devis', function () {
    clesProprietaire();
    nouvelleDemande();
    test()->postJson('/api/v1/inscription-en-ligne', formulaireInscription(['site_web' => 'http://spam.example']))->assertUnprocessable();
    $premium = PlanAbonnement::where('code', 'premium')->value('id');
    test()->postJson('/api/v1/inscription-en-ligne', formulaireInscription(['plan_id' => $premium]))->assertUnprocessable();
    expect(DemandeInscription::count())->toBe(0);
});

it('la vérification de chaque heure rattrape les abonnements dont l\'avis s\'est perdu', function () {
    clesProprietaire();
    $reference = renouveler();
    $demande = inscrire();
    $this->nelsius['status'] = 'completed';
    test()->travel(20)->minutes();

    test()->artisan('paiements-en-ligne:verifier')->assertSuccessful();

    expect(PaiementAbonnement::where('reference_externe', $reference)->value('statut'))->toBe('confirme')
        ->and($demande->refresh()->statut)->toBe('a_verifier');
});
