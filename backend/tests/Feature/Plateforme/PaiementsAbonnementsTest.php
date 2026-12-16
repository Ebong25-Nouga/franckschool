<?php

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Journal\Modeles\JournalActivite;
use App\Domaines\Notifications\Modeles\Notification;
use App\Domaines\Plateforme\Modeles\Abonnement;
use App\Domaines\Plateforme\Modeles\HistoriqueAbonnement;
use App\Domaines\Plateforme\Modeles\PaiementAbonnement;
use App\Domaines\Plateforme\Modeles\PlanAbonnement;
use Carbon\CarbonImmutable;
use Database\Seeders\FormulesSeeder;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Notification as Envoi;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;

/*
 * Lot 7d — paiements des écoles (décision 095).
 * Exemple : le Collège Les Palmiers paie 6 mois de la formule Établissement par MTN MoMo.
 * Le Super Admin saisit le paiement, vérifie la référence, puis le confirme :
 * l'abonnement continue du 1er juillet au 31 décembre.
 */

const URL_PAIEMENTS = '/api/v1/plateforme/paiements-abonnements';

beforeEach(function () {
    Envoi::fake();
    Storage::fake('local');
    preparerCatalogue();
    $this->seed(FormulesSeeder::class);
    $this->ecole = creerEcole(['nom' => 'Collège Les Palmiers', 'slug' => 'les-palmiers']);
    $this->admin = membreDe($this->ecole, 'administrateur');
    $this->plan = PlanAbonnement::where('code', 'etablissement')->firstOrFail();
    $this->travelTo(CarbonImmutable::parse('2027-06-20 10:00', 'Africa/Douala'));
    $this->courant = Abonnement::create([
        'etablissement_id' => $this->ecole->id, 'plan_id' => $this->plan->id, 'statut' => 'actif', 'duree_mois' => 6,
        'mois_offerts' => 0, 'montant' => 200000, 'date_debut' => '2027-01-01', 'date_fin' => '2027-06-30', 'est_essai' => false,
    ]);
    $this->super = Utilisateur::factory()->superAdmin()->create()->fresh();
    Sanctum::actingAs($this->super);
});

function attenduPour(int $mois, ?int $planId = null): ?int
{
    $planId ??= test()->plan->id;

    return test()->getJson(URL_PAIEMENTS."/montant?plan_id={$planId}&duree_mois={$mois}")->assertOk()->json('data.montant_attendu');
}

function saisirPaiement(array $changements = []): PaiementAbonnement
{
    $id = test()->post(URL_PAIEMENTS, array_merge([
        'etablissement_id' => test()->ecole->id,
        'plan_id' => test()->plan->id,
        'duree_mois' => 6,
        'montant' => attenduPour(6),
        'mode' => 'mtn_momo',
        'reference_externe' => 'MP270620.1234.A56789',
        'date_paiement' => '2027-06-20',
    ], $changements), ['Accept' => 'application/json'])->assertCreated()->json('data.id');
    nouvelleDemande();

    return PaiementAbonnement::findOrFail($id);
}

it('saisit un paiement : numéro PAY, montant attendu calculé, à vérifier, journal', function () {
    $paiement = saisirPaiement();

    expect($paiement->numero)->toBe('PAY-2027-'.str_pad((string) $paiement->id, 5, '0', STR_PAD_LEFT))
        ->and($paiement->statut)->toBe('a_verifier')
        ->and($paiement->montant_attendu)->toBe(attenduPour(6))
        ->and($paiement->saisi_par)->toBe($this->super->id);
    expect(JournalActivite::withoutGlobalScopes()->where('sujet_type', 'paiement_abonnement')->where('sujet_id', $paiement->id)->exists())->toBeTrue();
});

it('confirme un paiement : la période continue après la fin en cours et l\'école est prévenue', function () {
    $paiement = saisirPaiement();

    $this->postJson(URL_PAIEMENTS."/{$paiement->id}/valider")->assertOk()->assertJsonPath('data.statut', 'confirme');

    $nouveau = Abonnement::findOrFail($paiement->fresh()->abonnement_id);
    expect($nouveau->date_debut->toDateString())->toBe('2027-07-01')
        ->and($nouveau->date_fin->toDateString())->toBe('2027-12-31')
        ->and($nouveau->statut)->toBe('actif')
        ->and($nouveau->montant)->toBe($paiement->montant)
        ->and($nouveau->abonnement_precedent_id)->toBe($this->courant->id);
    expect(HistoriqueAbonnement::where('etablissement_id', $this->ecole->id)->latest('id')->value('nouveau_statut'))->toBe('paiement');
    expect(Notification::withoutGlobalScopes()->where('utilisateur_id', $this->admin->id)->value('titre'))->toBe('Paiement de l\'abonnement reçu');
});

it('une école bloquée est débloquée tout de suite, la période part d\'aujourd\'hui, la formule peut changer', function () {
    $this->courant->update(['statut' => 'expire']);
    $this->ecole->update(['statut' => 'expire']);
    $autre = PlanAbonnement::where('code', '!=', 'etablissement')->whereNotNull('prix_mensuel')->orderByDesc('prix_mensuel')->firstOrFail();

    $paiement = saisirPaiement(['plan_id' => $autre->id, 'duree_mois' => 12, 'montant' => attenduPour(12, $autre->id),
        'mode' => 'especes', 'reference_externe' => null]);
    $this->postJson(URL_PAIEMENTS."/{$paiement->id}/valider")->assertOk();

    $nouveau = Abonnement::findOrFail($paiement->fresh()->abonnement_id);
    expect($this->ecole->fresh()->statut)->toBe('actif')
        ->and($nouveau->plan_id)->toBe($autre->id)
        ->and($nouveau->date_debut->toDateString())->toBe('2027-06-20')
        ->and($nouveau->date_fin->toDateString())->toBe('2028-06-19')
        ->and($nouveau->mois_offerts)->toBe(2);
});

it('montant différent de l\'attendu : il faut dire pourquoi avant de valider', function () {
    $paiement = saisirPaiement(['montant' => 150000]);

    $this->postJson(URL_PAIEMENTS."/{$paiement->id}/valider")->assertUnprocessable()->assertJsonValidationErrors('motif');
    nouvelleDemande();
    $this->postJson(URL_PAIEMENTS."/{$paiement->id}/valider", ['motif' => 'x'])->assertUnprocessable()->assertJsonValidationErrors('motif');
    nouvelleDemande();
    $this->postJson(URL_PAIEMENTS."/{$paiement->id}/valider", ['motif' => 'Remise accordée pour la rentrée'])->assertOk();

    expect($paiement->fresh()->motif_traitement)->toBe('Remise accordée pour la rentrée');
});

it('un paiement ne se confirme qu\'une fois', function () {
    $paiement = saisirPaiement();
    $this->postJson(URL_PAIEMENTS."/{$paiement->id}/valider")->assertOk();
    nouvelleDemande();

    $this->postJson(URL_PAIEMENTS."/{$paiement->id}/valider")->assertUnprocessable();
    expect(Abonnement::where('etablissement_id', $this->ecole->id)->count())->toBe(2);
});

it('la même référence MoMo ne peut pas être saisie deux fois ; référence obligatoire sauf en espèces ; pas de date future', function () {
    saisirPaiement();
    $base = ['etablissement_id' => $this->ecole->id, 'plan_id' => $this->plan->id, 'duree_mois' => 6, 'montant' => 1000, 'date_paiement' => '2027-06-20'];

    $this->postJson(URL_PAIEMENTS, $base + ['mode' => 'mtn_momo', 'reference_externe' => 'MP270620.1234.A56789'])
        ->assertUnprocessable()->assertJsonValidationErrors('reference_externe');
    $this->postJson(URL_PAIEMENTS, $base + ['mode' => 'orange_money'])
        ->assertUnprocessable()->assertJsonValidationErrors('reference_externe');
    $this->postJson(URL_PAIEMENTS, array_merge($base, ['mode' => 'especes', 'date_paiement' => '2027-06-21']))
        ->assertUnprocessable()->assertJsonValidationErrors('date_paiement');
});

it('refusé puis remboursé : l\'abonnement ne bouge pas', function () {
    $paiement = saisirPaiement();

    $this->postJson(URL_PAIEMENTS."/{$paiement->id}/refuser", ['motif' => 'Mauvaise école', 'rembourser' => true])
        ->assertOk()->assertJsonPath('data.statut', 'a_rembourser');
    nouvelleDemande();
    $this->postJson(URL_PAIEMENTS."/{$paiement->id}/valider")->assertUnprocessable();
    nouvelleDemande();
    $this->postJson(URL_PAIEMENTS."/{$paiement->id}/rembourse", ['reference_remboursement' => 'MP270621.9999'])
        ->assertOk()->assertJsonPath('data.statut', 'rembourse');

    expect(Abonnement::where('etablissement_id', $this->ecole->id)->count())->toBe(1);
});

it('justificatif : photo ou PDF seulement, téléchargeable par le Super Admin', function () {
    $this->post(URL_PAIEMENTS, ['etablissement_id' => $this->ecole->id, 'plan_id' => $this->plan->id, 'duree_mois' => 1,
        'montant' => 40000, 'mode' => 'especes', 'date_paiement' => '2027-06-20',
        'justificatif' => UploadedFile::fake()->createWithContent('recu.pdf', 'pas un pdf')], ['Accept' => 'application/json'])
        ->assertUnprocessable()->assertJsonValidationErrors('justificatif');
    nouvelleDemande();

    $paiement = saisirPaiement(['justificatif' => UploadedFile::fake()->createWithContent('recu.pdf', "%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF")]);
    expect($paiement->justificatif)->toStartWith("etablissements/{$this->ecole->id}/paiements_abonnement/");

    $this->get(URL_PAIEMENTS."/{$paiement->id}/justificatif")->assertOk();
});

it('revenus : total par mois et par mode ; ce qui reste à vérifier', function () {
    $paiement = saisirPaiement();
    $this->postJson(URL_PAIEMENTS."/{$paiement->id}/valider")->assertOk();
    nouvelleDemande();
    saisirPaiement(['reference_externe' => 'AUTRE.REF.1', 'montant' => 5000]);

    $revenus = $this->getJson('/api/v1/plateforme/revenus?annee=2027')->assertOk()->json('data');

    expect($revenus['total'])->toBe($paiement->montant)
        ->and($revenus['par_mois'][5])->toBe($paiement->montant)
        ->and($revenus['par_mode'])->toBe(['mtn_momo' => $paiement->montant])
        ->and($revenus['a_verifier'])->toBe(['nombre' => 1, 'montant' => 5000]);
});

it('les écoles ne peuvent ni voir ni saisir les paiements de la plateforme', function () {
    Sanctum::actingAs($this->admin);

    $this->getJson(URL_PAIEMENTS)->assertForbidden();
    $this->getJson('/api/v1/plateforme/revenus')->assertForbidden();
});

it('deux paiements confirmés l\'un après l\'autre se suivent sans se chevaucher', function () {
    $premier = saisirPaiement();
    $second = saisirPaiement(['reference_externe' => 'MP270620.9999.B11111']);

    $this->postJson(URL_PAIEMENTS."/{$premier->id}/valider")->assertOk();
    nouvelleDemande();
    $this->postJson(URL_PAIEMENTS."/{$second->id}/valider")->assertOk();

    $b = Abonnement::findOrFail($second->fresh()->abonnement_id);
    expect($b->date_debut->toDateString())->toBe('2028-01-01')
        ->and($b->date_fin->toDateString())->toBe('2028-06-30');
});

it('un départ le 31 janvier pour 1 mois donne un mois plein (jusqu\'au 2 mars)', function () {
    $this->courant->update(['date_debut' => '2027-01-01', 'date_fin' => '2027-01-30']);
    $this->travelTo(CarbonImmutable::parse('2027-01-20 10:00', 'Africa/Douala'));
    $paiement = saisirPaiement(['duree_mois' => 1, 'montant' => attenduPour(1), 'date_paiement' => '2027-01-20']);

    $this->postJson(URL_PAIEMENTS."/{$paiement->id}/valider")->assertOk();

    $nouveau = Abonnement::findOrFail($paiement->fresh()->abonnement_id);
    expect($nouveau->date_debut->toDateString())->toBe('2027-01-31')
        ->and($nouveau->date_fin->toDateString())->toBe('2027-03-02');
});
