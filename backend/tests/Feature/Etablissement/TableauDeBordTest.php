<?php

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Journal\Modeles\JournalActivite;
use App\Domaines\Structure\Actions\CreerAnneeScolaire;
use App\Domaines\Structure\Modeles\Niveau;
use Illuminate\Support\Str;
use Tests\Outils\EcoleAvecCours;

/*
 * Lot 9e-3 : chiffres des accueils direction et secrétariat, calculés par le
 * serveur. Chaque partie n'est envoyée qu'avec le droit qui va avec.
 * Décor : 4e A, 3 élèves, scolarité 4e = 150 000 FCFA, lundi 14/09/2026.
 */
uses(EcoleAvecCours::class);

beforeEach(function () {
    $this->preparerEcoleAvecCours();
    $niveau = Niveau::where(['libelle' => '4e', 'sous_systeme' => 'francophone', 'enseignement' => 'secondaire_general'])->value('id');
    $this->putJson("/api/v1/etoiles/frais/{$niveau}", ['annee_scolaire_id' => $this->annee->id, 'total' => 150000, 'tranches' => [
        ['libelle' => 'Inscription', 'montant' => 50000, 'date_limite' => '2026-09-05'],
        ['libelle' => 'Tranche 1', 'montant' => 100000, 'date_limite' => '2026-11-30'],
    ]])->assertOk();
    $this->secretaire = membreDe($this->etoiles, 'secretaire');
    $this->donnerDroit($this->secretaire, 'caisse');
    $this->connecter($this->secretaire);
    $this->postJson("/api/v1/etoiles/caisse/inscriptions/{$this->inscriptions['Marie']}/paiements", [
        'montant' => 60000, 'mode' => 'especes', 'payeur_nom' => 'NGONO Pauline', 'payeur_telephone' => '699111222', 'cle_idempotence' => (string) Str::uuid(),
    ])->assertCreated();
});

it('donne à la direction tous les chiffres de l’établissement', function () {
    $this->connecter($this->admin);
    $r = $this->getJson('/api/v1/etoiles/tableau-de-bord')->assertOk();

    $r->assertJsonPath('data.eleves.total', 3)
        ->assertJsonPath('data.eleves.nouveaux', 3)
        ->assertJsonPath('data.eleves.par_classe.0.nom', '4e A')
        ->assertJsonPath('data.eleves.par_classe.0.effectif', 3)
        ->assertJsonPath('data.eleves.classes', 1)
        ->assertJsonPath('data.personnel.enseignants', 2)
        ->assertJsonPath('data.personnel.secretaires', 1)
        ->assertJsonPath('data.finances.attendu', 450000)
        ->assertJsonPath('data.finances.paye', 60000)
        ->assertJsonPath('data.finances.reste', 390000)
        ->assertJsonPath('data.finances.recouvrement', 13)
        ->assertJsonPath('data.finances.impayes', 3)
        ->assertJsonPath('data.finances.encaisse_jour', 60000)
        ->assertJsonPath('data.finances.cloture_jour', false)
        ->assertJsonPath('data.finances.recettes_7j.6', ['date' => '2026-09-14', 'montant' => 60000])
        ->assertJsonPath('data.annee.libelle', '2026-2027')
        ->assertJsonPath('data.annee.sequence_en_cours', 1)
        ->assertJsonPath('data.a_decider.notes', 0)
        ->assertJsonPath('data.a_decider.remboursements', 0)
        ->assertJsonPath('data.a_decider.ecarts', 0)
        ->assertJsonPath('data.a_decider.classes_a_publier', [])
        ->assertJsonPath('data.finances.encaisse_mois', 60000)
        ->assertJsonPath('data.a_faire.absences_jour', ['absence' => 0, 'retard' => 0])
        ->assertJsonPath('data.a_faire.absences_non_justifiees', 0);

    expect($r->json('data.annee.sequences'))->toHaveCount(6)
        ->and($r->json('data.activite.0.operations_jour'))->toBe(1);
});

/** Le même jour que l'encaissement des Étoiles (décor) : une opération au Lycée du Lundi. */
function operationAuLundi(object $test): Utilisateur
{
    nouvelleDemande();
    ecole()->dans($test->lundi->id, fn () => app(CreerAnneeScolaire::class)->executer('2026-2027', [
        ['debut' => '2026-09-07', 'fin' => '2026-10-16'], ['debut' => '2026-10-19', 'fin' => '2026-12-11'],
        ['debut' => '2027-01-04', 'fin' => '2027-02-12'], ['debut' => '2027-02-15', 'fin' => '2027-03-26'],
        ['debut' => '2027-04-12', 'fin' => '2027-05-14'], ['debut' => '2027-05-17', 'fin' => '2027-06-18'],
    ]));
    $directeur = membreDe($test->lundi, 'administrateur');
    JournalActivite::create([
        'etablissement_id' => $test->lundi->id, 'utilisateur_id' => $directeur->id, 'action' => 'encaissement',
        'module' => 'caisse', 'sujet_type' => 'paiement', 'description' => 'Paiement du Lycée du Lundi',
    ]);

    return $directeur;
}

it('ne montre pas l’activité des Étoiles à la direction du Lundi', function () {
    $this->connecter(operationAuLundi($this));
    $activite = $this->getJson('/api/v1/lundi/tableau-de-bord')->assertOk()->json('data.activite');

    expect($activite)->toHaveCount(1)
        ->and($activite[0]['operations_jour'])->toBe(1)
        ->and($activite[0]['dernieres'][0]['description'])->toBe('Paiement du Lycée du Lundi');
});

it('ne montre pas l’activité du Lundi à la direction des Étoiles', function () {
    operationAuLundi($this);
    $this->connecter($this->admin);
    $activite = $this->getJson('/api/v1/etoiles/tableau-de-bord')->assertOk()->json('data.activite');

    expect(json_encode($activite, JSON_UNESCAPED_UNICODE))->toContain('60 000')->not->toContain('Lycée du Lundi');
});

it('ne montre à une secrétaire que les parties de ses droits', function () {
    $r = $this->getJson('/api/v1/etoiles/tableau-de-bord')->assertOk();

    $r->assertJsonPath('data.finances.paye', 60000)
        ->assertJsonPath('data.eleves.total', 3)
        ->assertJsonPath('data.personnel', null)
        ->assertJsonPath('data.a_decider', null)
        ->assertJsonPath('data.activite', null)
        ->assertJsonPath('data.a_faire.absences_non_justifiees', null);
});

it('refuse le tableau de bord à un enseignant', function () {
    $this->connecter($this->kamga);
    $this->getJson('/api/v1/etoiles/tableau-de-bord')->assertForbidden();
});

it('donne les statistiques par classe, avec l’argent seulement pour qui a un droit d’argent', function () {
    $this->connecter($this->admin);
    $r = $this->getJson('/api/v1/etoiles/statistiques')->assertOk()
        ->assertJsonPath('data.annee', '2026-2027')
        ->assertJsonPath('data.par_classe.0.classe', '4e A')
        ->assertJsonPath('data.par_classe.0.recouvrement', 13)
        ->assertJsonPath('data.par_classe.0.absences', 0)
        ->assertJsonPath('data.statuts', ['nouveau' => 3, 'ancien' => 0, 'redoublant' => 0])
        ->assertJsonPath('data.jours.13', ['date' => '2026-09-14', 'recettes' => 60000, 'depenses' => 0]);
    expect($r->json('data.par_classe.0.filles') + $r->json('data.par_classe.0.garcons'))->toBe(3)
        ->and($r->json('data.jours'))->toHaveCount(14);

    $autre = membreDe($this->etoiles, 'secretaire');
    $this->donnerDroit($autre, 'statistiques');
    $this->connecter($autre);
    $this->getJson('/api/v1/etoiles/statistiques')->assertOk()
        ->assertJsonPath('data.par_classe.0.recouvrement', null)
        ->assertJsonPath('data.jours', null);
});

it('refuse les statistiques sans le droit « statistiques »', function () {
    $this->connecter($this->kamga);
    $this->getJson('/api/v1/etoiles/statistiques')->assertForbidden();
});

it('ouvre l’accueil d’une école neuve, sans année scolaire', function (string $type) {
    nouvelleDemande();
    $membre = membreDe($this->lundi, $type);
    if ($type === 'secretaire') {
        $this->donnerDroit($membre, 'caisse');
    }
    $this->connecter($membre);
    $accueil = $this->getJson('/api/v1/lundi/tableau-de-bord')->assertOk()->json('data');

    expect($accueil['annee'])->toBeNull()
        ->and($accueil['eleves']['total'])->toBe(0)
        ->and($accueil['eleves']['classes'])->toBe(0);
})->with(['administrateur', 'secretaire']);

it('ouvre les statistiques d’une école neuve, sans année scolaire', function () {
    nouvelleDemande();
    $this->connecter(membreDe($this->lundi, 'administrateur'));

    $this->getJson('/api/v1/lundi/statistiques')->assertOk()
        ->assertJsonPath('data.annee', null)->assertJsonPath('data.par_classe', []);
});
