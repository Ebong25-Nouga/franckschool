<?php

use App\Domaines\Caisse\Modeles\ClotureCaisse;
use App\Domaines\Caisse\Modeles\DemandeRemboursement;
use App\Domaines\Caisse\Modeles\Transaction;
use App\Domaines\Journal\Modeles\JournalActivite;
use App\Domaines\Structure\Modeles\Niveau;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\Outils\EcoleAvecCours;

/*
 * Fin du lot 5. Remboursements (décision 087) : NGONO Marie a payé 60 000 FCFA,
 * on lui en rend 20 000 après approbation. Clôture (décision 088) : le soir, on
 * compte les billets et on compare avec ce que la caisse devrait contenir.
 * 4e = 150 000 FCFA. Numéros de téléphone inventés.
 */
uses(EcoleAvecCours::class);

beforeEach(function () {
    $this->preparerEcoleAvecCours();
    $niveau = Niveau::where(['libelle' => '4e', 'sous_systeme' => 'francophone', 'enseignement' => 'secondaire_general'])->value('id');
    $this->putJson("/api/v1/etoiles/frais/{$niveau}", ['annee_scolaire_id' => $this->annee->id, 'total' => 150000, 'tranches' => [
        ['libelle' => 'Inscription', 'montant' => 25000, 'date_limite' => '2026-09-05'],
        ['libelle' => 'Tranche 1', 'montant' => 125000, 'date_limite' => '2026-09-30'],
    ]])->assertOk();
    $this->secretaire = membreDe($this->etoiles, 'secretaire');
    foreach (['caisse', 'depenses', 'remboursements', 'clotures'] as $droit) {
        $this->donnerDroit($this->secretaire, $droit);
    }
    $this->connecter($this->secretaire);
    // Créé après connecter() : chaque demande repart d'une mémoire vide (école courante oubliée).
    $this->autreEcole = membreDe($this->lundi, 'administrateur');
});

function payer(int $inscription, int $montant, string $mode = 'especes', ?string $reference = null)
{
    return test()->postJson("/api/v1/etoiles/caisse/inscriptions/{$inscription}/paiements", [
        'montant' => $montant, 'mode' => $mode, 'reference_externe' => $reference, 'payeur_nom' => 'NGONO Pauline',
        'payeur_telephone' => '699111222', 'cle_idempotence' => (string) Str::uuid(),
    ])->assertCreated()->json('data.paiement.id');
}

function demanderRemboursement(int $paiement, int $montant, string $motif = 'Départ de l\'élève')
{
    return test()->postJson('/api/v1/etoiles/remboursements', ['paiement_id' => $paiement, 'montant' => $montant, 'motif' => $motif]);
}

function cloturer(array $billetage, int $fond = 50000, ?string $explication = null)
{
    return test()->postJson('/api/v1/etoiles/clotures', ['fond_caisse' => $fond, 'billetage' => $billetage, 'explication' => $explication]);
}

it('suit une demande jusqu\'à l\'argent rendu, et le payé de l\'élève baisse', function () {
    $marie = $this->inscriptions['Marie'];
    $paiement = payer($marie, 60000);

    $id = demanderRemboursement($paiement, 20000)->assertCreated()
        ->assertJsonPath('data.statut', 'en_attente')->assertJsonPath('data.eleve', 'NGONO Marie')->json('data.id');

    // La secrétaire ne peut pas approuver ni rendre l'argent avant l'approbation.
    $this->postJson("/api/v1/etoiles/remboursements/{$id}/decision", ['decision' => 'approuver', 'commentaire' => 'OK'])->assertForbidden();
    $this->postJson("/api/v1/etoiles/remboursements/{$id}/execution", ['mode' => 'especes'])->assertStatus(409);

    $this->connecter($this->admin);
    $this->postJson("/api/v1/etoiles/remboursements/{$id}/decision", ['decision' => 'approuver', 'commentaire' => 'Accord du directeur'])
        ->assertOk()->assertJsonPath('data.statut', 'approuvee');
    $this->postJson("/api/v1/etoiles/remboursements/{$id}/decision", ['decision' => 'refuser', 'commentaire' => 'Non'])->assertStatus(409);

    $this->connecter($this->secretaire);
    $r = $this->postJson("/api/v1/etoiles/remboursements/{$id}/execution", ['mode' => 'especes'])->assertOk()
        ->assertJsonPath('data.statut', 'executee')->assertJsonPath('data.execution.mode', 'Espèces');
    $this->postJson("/api/v1/etoiles/remboursements/{$id}/execution", ['mode' => 'especes'])->assertStatus(409);

    $tx = ecole()->dans($this->etoiles->id, fn () => Transaction::where('numero', $r->json('data.execution.transaction'))->sole());
    expect($tx->type)->toBe('remboursement')->and($tx->sens)->toBe('sortie')->and($tx->montant)->toBe(20000)
        ->and($tx->transaction_origine_id)->not->toBeNull();

    $this->getJson("/api/v1/etoiles/caisse/inscriptions/{$marie}")->assertOk()
        ->assertJsonPath('data.situation.paye', 40000)
        ->assertJsonPath('data.paiements.0.rembourse', 20000);
    expect(JournalActivite::where('module', 'Remboursements')->count())->toBe(3);
});

it('ne rend jamais plus que le paiement et refuse une deuxième demande en cours', function () {
    $paiement = payer($this->inscriptions['Luc'], 30000);

    demanderRemboursement($paiement, 30001)->assertStatus(422)->assertJsonValidationErrors('montant');
    demanderRemboursement($paiement, 10000, 'Non')->assertStatus(422)->assertJsonValidationErrors('motif');
    $id = demanderRemboursement($paiement, 10000)->assertCreated()->json('data.id');
    demanderRemboursement($paiement, 5000)->assertStatus(422)->assertJsonPath('errors.paiement_id.0', 'Une demande est déjà en cours pour ce paiement.');

    // Refusée : l'argent redevient disponible ; il reste 30 000 à demander.
    $this->connecter($this->admin);
    $this->postJson("/api/v1/etoiles/remboursements/{$id}/decision", ['decision' => 'refuser', 'commentaire' => 'Pas de motif valable'])
        ->assertOk()->assertJsonPath('data.statut', 'refusee');
    $this->connecter($this->secretaire);
    $this->postJson("/api/v1/etoiles/remboursements/{$id}/execution", ['mode' => 'especes'])->assertStatus(409);

    $this->getJson("/api/v1/etoiles/remboursements/inscriptions/{$this->inscriptions['Luc']}/paiements")->assertOk()
        ->assertJsonPath('data.0.remboursable', 30000)->assertJsonPath('data.0.demande_en_cours', false);
    demanderRemboursement($paiement, 30000)->assertCreated();
    expect(ecole()->dans($this->etoiles->id, fn () => DemandeRemboursement::count()))->toBe(2);
});

it('exige la référence Mobile Money à l\'exécution et la refuse deux fois', function () {
    $p1 = payer($this->inscriptions['Luc'], 30000);
    $p2 = payer($this->inscriptions['Paul'], 30000);
    $a = demanderRemboursement($p1, 5000)->json('data.id');
    $b = demanderRemboursement($p2, 5000)->json('data.id');
    $this->connecter($this->admin);
    foreach ([$a, $b] as $id) {
        $this->postJson("/api/v1/etoiles/remboursements/{$id}/decision", ['decision' => 'approuver', 'commentaire' => 'Accord'])->assertOk();
    }
    $this->connecter($this->secretaire);

    $this->postJson("/api/v1/etoiles/remboursements/{$a}/execution", ['mode' => 'mtn_momo'])->assertStatus(422)->assertJsonValidationErrors('reference_externe');
    $this->postJson("/api/v1/etoiles/remboursements/{$a}/execution", ['mode' => 'mtn_momo', 'reference_externe' => 'MP2610.0001'])->assertOk();
    $this->postJson("/api/v1/etoiles/remboursements/{$b}/execution", ['mode' => 'mtn_momo', 'reference_externe' => 'MP2610.0001'])
        ->assertStatus(422)->assertJsonPath('errors.reference_externe.0', 'Cette référence a déjà été enregistrée.');
    expect(ecole()->dans($this->etoiles->id, fn () => DemandeRemboursement::find($b)->statut))->toBe('approuvee');
});

it('protège les remboursements par les droits et isole les écoles', function () {
    $paiement = payer($this->inscriptions['Marie'], 60000);
    $id = demanderRemboursement($paiement, 1000)->json('data.id');

    $sansDroit = membreDe($this->etoiles, 'secretaire');
    $this->connecter($sansDroit);
    $this->getJson('/api/v1/etoiles/remboursements')->assertForbidden();
    demanderRemboursement($paiement, 1000)->assertForbidden();

    // Seulement « remboursements » : chercher l'élève marche, encaisser non.
    $this->donnerDroit($sansDroit, 'remboursements');
    $this->connecter($sansDroit);
    $this->getJson('/api/v1/etoiles/caisse/eleves?tous=1')->assertOk();
    $this->postJson("/api/v1/etoiles/caisse/inscriptions/{$this->inscriptions['Luc']}/paiements", [
        'montant' => 1000, 'mode' => 'especes', 'payeur_nom' => 'X', 'cle_idempotence' => (string) Str::uuid(),
    ])->assertForbidden();

    $this->connecter($this->autreEcole);
    $this->getJson('/api/v1/lundi/remboursements')->assertOk()->assertJsonCount(0, 'data');
    $this->postJson('/api/v1/lundi/remboursements', ['paiement_id' => $paiement, 'montant' => 1000, 'motif' => 'Essai pirate'])->assertNotFound();
    $this->postJson("/api/v1/lundi/remboursements/{$id}/decision", ['decision' => 'approuver', 'commentaire' => 'Pirate'])->assertNotFound();
    $this->getJson("/api/v1/lundi/remboursements/inscriptions/{$this->inscriptions['Marie']}/paiements")->assertNotFound();
    expect(ecole()->dans($this->etoiles->id, fn () => DemandeRemboursement::find($id)->statut))->toBe('en_attente');
});

it('clôture la caisse : attendu, compté, écart expliqué', function () {
    payer($this->inscriptions['Marie'], 60000);
    payer($this->inscriptions['Luc'], 30000, 'mtn_momo', 'MP2610.0002');

    $apercu = $this->getJson('/api/v1/etoiles/clotures')->assertOk()
        ->assertJsonPath('data.en_cours.entrees_especes', 60000)
        ->assertJsonPath('data.en_cours.net_electronique', 30000)
        ->assertJsonPath('data.en_cours.nombre', 2)
        ->assertJsonPath('data.fond_propose', 50000);
    expect($apercu->json('data.coupures'))->toContain(10000);

    // Attendu : 50 000 + 60 000 = 110 000. Compté : 109 000 → écart −1 000.
    cloturer(['10000' => 10, '5000' => 1, '2000' => 2])->assertStatus(422)->assertJsonValidationErrors('explication');
    cloturer(['10000' => 10, '5000' => 1, '2000' => 2], 50000, 'Monnaie rendue en trop')->assertCreated()
        ->assertJsonPath('data.attendu', 110000)->assertJsonPath('data.compte', 109000)->assertJsonPath('data.ecart', -1000)
        ->assertJsonPath('data.billetage', ['10000' => 10, '5000' => 1, '2000' => 2]);

    // La clôture suivante repart après : rien n'est compté deux fois.
    $this->getJson('/api/v1/etoiles/clotures')->assertJsonPath('data.en_cours.nombre', 0)
        ->assertJsonPath('data.en_cours.entrees_especes', 0)->assertJsonPath('data.clotures.0.ecart', -1000);
    payer($this->inscriptions['Paul'], 20000);
    cloturer(['10000' => 7])->assertCreated()->assertJsonPath('data.attendu', 70000)
        ->assertJsonPath('data.ecart', 0)->assertJsonPath('data.explication', null);
    expect(JournalActivite::where('module', 'Caisse')->where('action', 'creation')->count())->toBe(2);
});

it('compte dépenses et remboursements en espèces comme des sorties', function () {
    $paiement = payer($this->inscriptions['Marie'], 60000);
    $id = demanderRemboursement($paiement, 10000)->json('data.id');
    $this->connecter($this->admin);
    $this->postJson("/api/v1/etoiles/remboursements/{$id}/decision", ['decision' => 'approuver', 'commentaire' => 'Accord'])->assertOk();
    $this->connecter($this->secretaire);
    $this->postJson("/api/v1/etoiles/remboursements/{$id}/execution", ['mode' => 'especes'])->assertOk();

    $this->getJson('/api/v1/etoiles/clotures')->assertJsonPath('data.en_cours.entrees_especes', 60000)
        ->assertJsonPath('data.en_cours.sorties_especes', 10000);
    cloturer(['10000' => 10])->assertCreated()->assertJsonPath('data.attendu', 100000)->assertJsonPath('data.ecart', 0);
});

it('refuse un faux billet et laisse l\'administration commenter une seule fois', function () {
    cloturer(['3000' => 1])->assertStatus(422)->assertJsonValidationErrors('billetage');
    cloturer(['10000' => -1])->assertStatus(422);
    $id = cloturer(['10000' => 6], 50000, 'Un billet de trop dans la caisse')->assertCreated()->assertJsonPath('data.ecart', 10000)->json('data.id');

    $this->postJson("/api/v1/etoiles/clotures/{$id}/controle", ['commentaire' => 'Vu'])->assertForbidden();

    $this->connecter($this->admin);
    $this->postJson("/api/v1/etoiles/clotures/{$id}/controle", ['commentaire' => 'Vu, à surveiller'])->assertOk()
        ->assertJsonPath('data.controle.commentaire', 'Vu, à surveiller');
    $this->postJson("/api/v1/etoiles/clotures/{$id}/controle", ['commentaire' => 'Encore'])->assertStatus(409);

    $this->connecter($this->autreEcole);
    $this->getJson('/api/v1/lundi/clotures')->assertOk()->assertJsonCount(0, 'data.clotures')->assertJsonPath('data.en_cours.nombre', 0);
    $this->postJson("/api/v1/lundi/clotures/{$id}/controle", ['commentaire' => 'Pirate'])->assertNotFound();
    expect(DB::table('clotures_caisse')->count())->toBe(1)
        ->and(ecole()->dans($this->etoiles->id, fn () => ClotureCaisse::find($id)->commentaire_controle))->toBe('Vu, à surveiller');
});

it('sépare les rôles : on ne décide pas sa propre demande, on ne contrôle pas sa propre clôture', function () {
    $paiement = payer($this->inscriptions['Marie'], 60000);
    $this->connecter($this->admin);
    $id = demanderRemboursement($paiement, 5000)->assertCreated()->json('data.id');
    $this->postJson("/api/v1/etoiles/remboursements/{$id}/decision", ['decision' => 'approuver', 'commentaire' => 'Moi-même'])
        ->assertForbidden();
    expect(ecole()->dans($this->etoiles->id, fn () => DemandeRemboursement::find($id)->statut))->toBe('en_attente');

    $cloture = cloturer(['10000' => 11])->assertCreated()->json('data.id');
    $this->postJson("/api/v1/etoiles/clotures/{$cloture}/controle", ['commentaire' => 'Tout va bien'])->assertForbidden();
});

it('demande une explication quand le fond de caisse change, et refuse le double clic', function () {
    payer($this->inscriptions['Marie'], 60000);
    cloturer(['10000' => 11])->assertCreated()->assertJsonPath('data.ecart', 0);
    // Aucune nouvelle opération juste après : c'est un double clic.
    cloturer(['10000' => 5])->assertStatus(409);

    // Plus tard, avec un fond gonflé pour cacher 10 000 qui manquent : refusé sans explication.
    payer($this->inscriptions['Paul'], 20000);
    cloturer(['10000' => 6], 40000)->assertStatus(422)->assertJsonValidationErrors('explication');
    cloturer(['10000' => 6], 40000, 'Fond réduit : 10 000 déposés à la banque')->assertCreated()
        ->assertJsonPath('data.ecart', 0)->assertJsonPath('data.explication', 'Fond réduit : 10 000 déposés à la banque');
});
