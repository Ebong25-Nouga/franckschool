<?php

use App\Domaines\Journal\Modeles\JournalActivite;
use App\Domaines\Structure\Modeles\Niveau;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\Outils\EcoleAvecCours;

/*
 * Étape 5b : encaisser un paiement, la tranche la plus ancienne d'abord,
 * reçus numérotés sans trou, double clic compté une fois (décision 085).
 * 4e = 150 000 FCFA : Inscription 25 000, T1 50 000, T2 50 000, T3 25 000.
 */
uses(EcoleAvecCours::class);

beforeEach(function () {
    $this->preparerEcoleAvecCours();
    $niveau = Niveau::where(['libelle' => '4e', 'sous_systeme' => 'francophone', 'enseignement' => 'secondaire_general'])->value('id');
    $this->putJson("/api/v1/etoiles/frais/{$niveau}", ['annee_scolaire_id' => $this->annee->id, 'total' => 150000, 'tranches' => [
        ['libelle' => 'Inscription', 'montant' => 25000, 'date_limite' => '2026-09-05'],
        ['libelle' => 'Tranche 1', 'montant' => 50000, 'date_limite' => '2026-09-30'],
        ['libelle' => 'Tranche 2', 'montant' => 50000, 'date_limite' => '2026-11-30'],
        ['libelle' => 'Tranche 3', 'montant' => 25000, 'date_limite' => '2027-01-15'],
    ]])->assertOk();
    $this->niveau = $niveau;
    $this->secretaire = membreDe($this->etoiles, 'secretaire');
    $this->donnerDroit($this->secretaire, 'caisse');
    $this->connecter($this->secretaire);
});

function encaisser(int $inscription, int $montant, array $plus = [])
{
    return test()->postJson("/api/v1/etoiles/caisse/inscriptions/{$inscription}/paiements", [
        'montant' => $montant, 'mode' => 'especes', 'payeur_nom' => 'NGONO Pauline', 'payeur_telephone' => '699111222',
        'cle_idempotence' => (string) Str::uuid(), ...$plus,
    ]);
}

it('encaisse, répartit sur la tranche la plus ancienne et donne un reçu', function () {
    $marie = $this->inscriptions['Marie'];
    encaisser($marie, 60000)->assertCreated()
        ->assertJsonPath('data.paiement.recu.numero', 'REC-2026-00001')
        ->assertJsonPath('data.paiement.repartition', [['libelle' => 'Inscription', 'montant' => 25000], ['libelle' => 'Tranche 1', 'montant' => 35000]]);

    $r = encaisser($marie, 40000)->assertCreated();
    expect($r->json('data.paiement.recu.numero'))->toBe('REC-2026-00002')
        ->and($r->json('data.paiement.repartition'))->toBe([['libelle' => 'Tranche 1', 'montant' => 15000], ['libelle' => 'Tranche 2', 'montant' => 25000]])
        ->and($r->json('data.situation.paye'))->toBe(100000)
        ->and($r->json('data.situation.reste'))->toBe(50000)
        ->and($r->json('data.situation.tranches.1.statut'))->toBe('payee')
        ->and($r->json('data.situation.prochaine.libelle'))->toBe('Tranche 2');

    expect(JournalActivite::where('action', 'encaissement')->count())->toBe(2)
        ->and(JournalActivite::where('action', 'encaissement')->latest('id')->value('description'))->toContain('40 000 FCFA reçus pour NGONO Marie');
});

it('refuse un montant plus grand que le reste à payer', function () {
    encaisser($this->inscriptions['Marie'], 140000)->assertCreated();
    encaisser($this->inscriptions['Marie'], 10001)->assertStatus(422)
        ->assertJsonPath('errors.montant.0', 'Le montant dépasse le reste à payer (10 000 FCFA).');
    encaisser($this->inscriptions['Marie'], 10000)->assertCreated();
    encaisser($this->inscriptions['Marie'], 1)->assertStatus(422)->assertJsonPath('errors.montant.0', 'Cet élève a déjà tout payé.');
});

it('compte un double clic une seule fois', function () {
    $cle = (string) Str::uuid();
    encaisser($this->inscriptions['Luc'], 30000, ['cle_idempotence' => $cle])->assertCreated();
    encaisser($this->inscriptions['Luc'], 30000, ['cle_idempotence' => $cle])->assertOk()
        ->assertJsonPath('data.paiement.recu.numero', 'REC-2026-00001')->assertJsonPath('data.situation.paye', 30000);

    expect(DB::table('paiements')->count())->toBe(1)->and(DB::table('recus')->count())->toBe(1);
    encaisser($this->inscriptions['Paul'], 30000, ['cle_idempotence' => $cle])->assertStatus(409);
});

it('numérote les reçus sans trou, même après un refus', function () {
    encaisser($this->inscriptions['Luc'], 10000)->assertCreated();
    encaisser($this->inscriptions['Luc'], 999999)->assertStatus(422);
    encaisser($this->inscriptions['Paul'], 10000)->assertCreated();

    expect(DB::table('recus')->orderBy('id')->pluck('numero')->all())->toBe(['REC-2026-00001', 'REC-2026-00002']);
});

it('exige la référence pour le Mobile Money et la refuse deux fois', function () {
    encaisser($this->inscriptions['Luc'], 10000, ['mode' => 'mtn_momo'])->assertStatus(422)->assertJsonValidationErrors('reference_externe');
    encaisser($this->inscriptions['Luc'], 10000, ['mode' => 'mtn_momo', 'reference_externe' => 'MP2609.1234'])->assertCreated();
    encaisser($this->inscriptions['Paul'], 10000, ['mode' => 'mtn_momo', 'reference_externe' => 'MP2609.1234'])->assertStatus(422)
        ->assertJsonPath('errors.reference_externe.0', 'Cette référence de paiement a déjà été enregistrée.');
});

it('garde l\'argent payé quand l\'administration change le prix ; seul le reste change', function () {
    encaisser($this->inscriptions['Marie'], 60000)->assertCreated();
    $this->connecter($this->admin);
    $this->putJson("/api/v1/etoiles/frais/{$this->niveau}", ['annee_scolaire_id' => $this->annee->id, 'total' => 160000, 'tranches' => [
        ['libelle' => 'Inscription', 'montant' => 25000, 'date_limite' => '2026-09-05'],
        ['libelle' => 'Tranche 1', 'montant' => 60000, 'date_limite' => '2026-09-30'],
        ['libelle' => 'Tranche 2', 'montant' => 50000, 'date_limite' => '2026-11-30'],
        ['libelle' => 'Tranche 3', 'montant' => 25000, 'date_limite' => '2027-01-15'],
    ], 'motif' => 'Nouvelle salle info'])->assertOk();

    $this->connecter($this->parentMarie);
    $this->getJson("/api/v1/etoiles/parent/eleves/{$this->eleves['Marie']}/scolarite")->assertOk()
        ->assertJsonPath('data.situation.total', 160000)
        ->assertJsonPath('data.situation.paye', 60000)
        ->assertJsonPath('data.situation.reste', 100000)
        ->assertJsonPath('data.paiements.0.recu.numero', 'REC-2026-00001')
        ->assertJsonPath('data.paiements.0.repartition.1.montant', 35000);
});

it('ne montre au parent que son enfant', function () {
    encaisser($this->inscriptions['Luc'], 10000)->assertCreated();
    $recuLuc = DB::table('recus')->value('id');
    $this->connecter($this->parentMarie);

    $this->getJson("/api/v1/etoiles/parent/eleves/{$this->eleves['Luc']}/scolarite")->assertNotFound();
    $this->get("/api/v1/etoiles/parent/eleves/{$this->eleves['Marie']}/recus/{$recuLuc}/pdf")->assertNotFound();
    $this->getJson('/api/v1/etoiles/caisse/eleves')->assertForbidden();
});

it('refuse la caisse sans le droit et isole les écoles', function () {
    $sansDroit = membreDe($this->etoiles, 'secretaire');
    $this->connecter($sansDroit);
    encaisser($this->inscriptions['Luc'], 10000)->assertForbidden();

    nouvelleDemande();
    $autre = membreDe($this->lundi, 'administrateur');
    $this->connecter($autre);
    $this->postJson("/api/v1/lundi/caisse/inscriptions/{$this->inscriptions['Luc']}/paiements", [
        'montant' => 10000, 'mode' => 'especes', 'payeur_nom' => 'X', 'cle_idempotence' => (string) Str::uuid(),
    ])->assertNotFound();
    expect(DB::table('paiements')->count())->toBe(0);
});

it('imprime le reçu, puis un duplicata compté', function () {
    encaisser($this->inscriptions['Marie'], 60000)->assertCreated();
    $recu = DB::table('recus')->value('id');

    $premier = $this->get("/api/v1/etoiles/caisse/recus/{$recu}/pdf")->assertOk();
    expect($premier->headers->get('Content-Type'))->toBe('application/pdf')
        ->and(substr((string) $premier->getContent(), 0, 4))->toBe('%PDF');
    $this->get("/api/v1/etoiles/caisse/recus/{$recu}/pdf")->assertOk();

    expect(DB::table('recus')->where('id', $recu)->value('nombre_reimpressions'))->toBe(1);

    $this->connecter($this->parentMarie);
    $this->get("/api/v1/etoiles/parent/eleves/{$this->eleves['Marie']}/recus/{$recu}/pdf")->assertOk();
});

it('liste les élèves avec ce qu\'il leur reste à payer', function () {
    encaisser($this->inscriptions['Marie'], 60000)->assertCreated();
    $liste = collect($this->getJson('/api/v1/etoiles/caisse/eleves?recherche=ngono')->assertOk()->json('data'));

    expect($liste)->toHaveCount(1)->and($liste[0]['reste'])->toBe(90000)->and($liste[0]['total'])->toBe(150000);
});

it('donne au parent la liste de SES enfants seulement', function () {
    $this->connecter($this->parentMarie);
    $enfants = $this->getJson('/api/v1/etoiles/parent/eleves')->assertOk()->json('data');

    expect($enfants)->toHaveCount(1)->and($enfants[0]['prenom'])->toBe('Marie')->and($enfants[0]['classe'])->toBe('4e A');
});

function prixDu4e(int $total, array $t1 = ['libelle' => 'Tranche 1', 'montant' => 50000, 'date_limite' => '2026-09-30'])
{
    return test()->putJson('/api/v1/etoiles/frais/'.test()->niveau, ['annee_scolaire_id' => test()->annee->id, 'total' => $total, 'tranches' => [
        ['libelle' => 'Inscription', 'montant' => 25000, 'date_limite' => '2026-09-05'],
        $t1,
        ['libelle' => 'Tranche 2', 'montant' => $total - 50000 - $t1['montant'], 'date_limite' => '2026-11-30'],
        ['libelle' => 'Tranche 3', 'montant' => 25000, 'date_limite' => '2027-01-15'],
    ], 'motif' => 'Changement']);
}

it('garde l\'argent déjà payé quand l\'élève change de classe et de niveau', function () {
    encaisser($this->inscriptions['Marie'], 60000)->assertCreated();
    $this->connecter($this->admin);
    $troisieme = Niveau::where(['libelle' => '3e', 'sous_systeme' => 'francophone', 'enseignement' => 'secondaire_general'])->value('id');
    $this->putJson("/api/v1/etoiles/frais/{$troisieme}", ['annee_scolaire_id' => $this->annee->id, 'total' => 200000, 'tranches' => [
        ['libelle' => 'Inscription', 'montant' => 50000, 'date_limite' => '2026-09-05'],
        ['libelle' => 'Tranche 1', 'montant' => 150000, 'date_limite' => '2026-09-30'],
    ]])->assertOk();
    $classe3e = $this->postJson('/api/v1/etoiles/classes', ['annee_scolaire_id' => $this->annee->id, 'niveau_id' => $troisieme, 'nom' => '3e A', 'capacite' => 50])
        ->assertCreated()->json('data.id');
    DB::table('inscriptions')->where('id', $this->inscriptions['Marie'])->update(['classe_id' => $classe3e]);

    $this->connecter($this->parentMarie);
    $this->getJson("/api/v1/etoiles/parent/eleves/{$this->eleves['Marie']}/scolarite")->assertOk()
        ->assertJsonPath('data.situation.total', 200000)
        ->assertJsonPath('data.situation.paye', 60000)
        ->assertJsonPath('data.situation.reste', 140000);
});

it('refuse un prix plus bas que ce qu\'un élève a déjà payé', function () {
    encaisser($this->inscriptions['Marie'], 140000)->assertCreated();
    $this->connecter($this->admin);

    prixDu4e(130000)->assertStatus(422)
        ->assertJsonPath('errors.montant_total.0', 'Un élève de 4e a déjà payé 140 000 FCFA : le prix ne peut pas être plus bas.');
    prixDu4e(140000)->assertOk();
});

it('réimprime un reçu avec ses montants d\'origine, même après un changement de prix', function () {
    encaisser($this->inscriptions['Marie'], 60000)->assertCreated();
    expect(DB::table('paiements')->first(['total_du', 'reste_apres']))->toEqual((object) ['total_du' => 150000, 'reste_apres' => 90000]);

    $this->connecter($this->admin);
    prixDu4e(170000, ['libelle' => 'Tranche 1', 'montant' => 70000, 'date_limite' => '2026-09-30'])->assertOk();

    expect(DB::table('paiements')->first(['total_du', 'reste_apres']))->toEqual((object) ['total_du' => 150000, 'reste_apres' => 90000]);
    $this->connecter($this->secretaire);
    $this->get('/api/v1/etoiles/caisse/recus/'.DB::table('recus')->value('id').'/pdf')->assertOk();
});

it('ne compte pas le téléchargement du parent comme une impression', function () {
    encaisser($this->inscriptions['Marie'], 60000)->assertCreated();
    $recu = DB::table('recus')->value('id');
    $this->connecter($this->parentMarie);
    $this->get("/api/v1/etoiles/parent/eleves/{$this->eleves['Marie']}/recus/{$recu}/pdf")->assertOk();
    $this->get("/api/v1/etoiles/parent/eleves/{$this->eleves['Marie']}/recus/{$recu}/pdf")->assertOk();

    expect(DB::table('recus')->where('id', $recu)->first(['imprime_le', 'nombre_reimpressions']))
        ->toEqual((object) ['imprime_le' => null, 'nombre_reimpressions' => 0]);
});

it('refuse d\'imprimer un reçu annulé', function () {
    encaisser($this->inscriptions['Marie'], 60000)->assertCreated();
    DB::table('recus')->update(['statut' => 'annule']);
    $this->get('/api/v1/etoiles/caisse/recus/'.DB::table('recus')->value('id').'/pdf')->assertStatus(409);
});
