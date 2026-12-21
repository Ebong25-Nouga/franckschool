<?php

use Tests\Outils\EcoleAvecCours;

/*
 * Lot 9e-4 : documents administratifs numérotés (CS-2026-0001…) et annonces
 * envoyées aux bons destinataires, retirées avec un motif.
 */
uses(EcoleAvecCours::class);

beforeEach(function () {
    $this->preparerEcoleAvecCours();
    $this->connecter($this->admin);
});

it('numérote chaque certificat sans trou et le garde dans l’historique', function () {
    $un = $this->postJson('/api/v1/etoiles/documents', ['type' => 'certificat_scolarite', 'inscription_id' => $this->inscriptions['Luc']])
        ->assertCreated()->json('data');
    $deux = $this->postJson('/api/v1/etoiles/documents', ['type' => 'certificat_scolarite', 'inscription_id' => $this->inscriptions['Marie']])
        ->assertCreated()->json('data');

    expect($un['numero'])->toBe('CS-2026-0001')
        ->and($deux['numero'])->toBe('CS-2026-0002')
        ->and($un['eleve']['nom'])->toBe('ABENA')
        ->and($un['eleve']['classe'])->toBe('4e A')
        ->and($un['ecole']['nom'])->toBe('Collège Les Étoiles')
        ->and($un)->not->toHaveKey('paiements');
    $this->getJson('/api/v1/etoiles/documents')->assertOk()
        ->assertJsonPath('data.documents.0.numero', 'CS-2026-0002')->assertJsonPath('data.documents.1.cible', 'ABENA Luc')
        ->assertJsonPath('data.classes.0.nom', '4e A');
    $this->getJson('/api/v1/etoiles/documents/eleves?recherche=ngo')->assertOk()
        ->assertJsonCount(1, 'data')->assertJsonPath('data.0.inscription_id', $this->inscriptions['Marie']);
    $this->assertDatabaseHas('journal_activites', ['module' => 'Documents', 'action' => 'creation']);
});

it('donne la liste de classe triée et les paiements pour l’attestation', function () {
    $liste = $this->postJson('/api/v1/etoiles/documents', ['type' => 'liste_classe', 'classe_id' => $this->quatriemeA['id']])
        ->assertCreated()->json('data');
    $ap = $this->postJson('/api/v1/etoiles/documents', ['type' => 'attestation_paiement', 'inscription_id' => $this->inscriptions['Paul']])
        ->assertCreated()->json('data');

    expect($liste['numero'])->toBe('LC-2026-0001')
        ->and(array_column($liste['eleves'], 'nom'))->toBe(['ABENA', 'NGONO', 'OWONA'])
        ->and($ap['numero'])->toBe('AP-2026-0001')
        ->and($ap['paiements'])->toBe([]);
});

it('refuse un élève d’une autre école, un mélange de cibles et sans le droit', function () {
    $autre = membreDe($this->lundi, 'administrateur');
    $secretaire = membreDe($this->etoiles, 'secretaire');
    $this->postJson('/api/v1/etoiles/documents', ['type' => 'liste_classe', 'classe_id' => $this->quatriemeA['id'], 'inscription_id' => $this->inscriptions['Luc']])
        ->assertUnprocessable()->assertJsonValidationErrors('inscription_id');
    $this->postJson('/api/v1/etoiles/documents', ['type' => 'certificat_scolarite', 'inscription_id' => 999999])->assertNotFound();

    $this->connecter($autre);
    // L'autre école n'a pas d'année en cours : refus, et l'élève des Étoiles reste introuvable pour elle.
    $this->postJson('/api/v1/lundi/documents', ['type' => 'certificat_scolarite', 'inscription_id' => $this->inscriptions['Luc']])->assertUnprocessable();

    $this->connecter($secretaire);
    $this->getJson('/api/v1/etoiles/documents')->assertForbidden();
    $this->donnerDroit($secretaire, 'documents');
    $this->getJson('/api/v1/etoiles/documents')->assertOk()->assertJsonCount(0, 'data.documents');
    $this->assertDatabaseCount('documents_delivres', 0);
});

it('publie une annonce aux parents de la classe et les prévient', function () {
    $r = $this->postJson('/api/v1/etoiles/annonces', [
        'destinataires' => 'parents_classe', 'classe_id' => $this->quatriemeA['id'],
        'titre' => 'Réunion des parents', 'message' => 'Réunion samedi à 9 h dans la salle 12.',
    ])->assertCreated()->json('data');

    expect($r['destinataires'])->toBe('Parents de la 4e A')->and($r['nombre_destinataires'])->toBe(1);
    $this->assertDatabaseHas('notifications', ['utilisateur_id' => $this->parentMarie->id, 'type' => 'annonce', 'titre' => 'Réunion des parents']);
    $this->getJson('/api/v1/etoiles/annonces')->assertOk()
        ->assertJsonPath('data.annonces.0.titre', 'Réunion des parents')
        ->assertJsonPath('data.classes.0.nom', '4e A');
});

it('prévient les enseignants et refuse un groupe vide', function () {
    $this->postJson('/api/v1/etoiles/annonces', ['destinataires' => 'enseignants', 'titre' => 'Conseil', 'message' => 'Conseil de classe lundi prochain.'])
        ->assertCreated()->assertJsonPath('data.nombre_destinataires', 2);
    $this->assertDatabaseHas('notifications', ['utilisateur_id' => $this->kamga->id, 'type' => 'annonce']);

    // Aucun frais de scolarité défini : personne n'a de reste à payer.
    $this->postJson('/api/v1/etoiles/annonces', ['destinataires' => 'parents_reste', 'titre' => 'Rappel', 'message' => 'Pensez à régler la tranche.'])
        ->assertUnprocessable()->assertJsonValidationErrors('destinataires');
    $this->postJson('/api/v1/etoiles/annonces', ['destinataires' => 'parents', 'titre' => 'X', 'message' => 'court'])
        ->assertUnprocessable()->assertJsonValidationErrors(['titre', 'message']);
});

it('retire une annonce avec un motif, une seule fois, et seulement dans son école', function () {
    $autre = membreDe($this->lundi, 'administrateur');
    $id = $this->postJson('/api/v1/etoiles/annonces', ['destinataires' => 'personnel', 'titre' => 'Fermeture', 'message' => 'École fermée vendredi.'])
        ->assertCreated()->json('data.id');

    $this->postJson("/api/v1/etoiles/annonces/{$id}/retirer", [])->assertUnprocessable()->assertJsonValidationErrors('motif');
    $this->postJson("/api/v1/etoiles/annonces/{$id}/retirer", ['motif' => 'Date erronée'])->assertOk();
    $this->postJson("/api/v1/etoiles/annonces/{$id}/retirer", ['motif' => 'Encore'])->assertUnprocessable();
    $this->getJson('/api/v1/etoiles/annonces')->assertJsonPath('data.annonces.0.retiree', true)->assertJsonPath('data.annonces.0.motif_retrait', 'Date erronée');

    $this->connecter($autre);
    $this->postJson("/api/v1/lundi/annonces/{$id}/retirer", ['motif' => 'Intrusion'])->assertNotFound();
});

it('liste les élèves pour un document même sans texte de recherche', function () {
    $this->getJson('/api/v1/etoiles/documents/eleves')->assertOk()->assertJsonCount(3, 'data');
});
