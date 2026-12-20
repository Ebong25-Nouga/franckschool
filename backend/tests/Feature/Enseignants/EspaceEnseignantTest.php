<?php

use Illuminate\Support\Facades\DB;
use Tests\Outils\EcoleAvecCours;

/*
 * Lot 9e-2 — espace enseignant sur le serveur.
 * Exemple : M. KAMGA enseigne les Maths en 4e A (lundi 07:30 – 09:30, coef. 4).
 * Il voit sa classe, ses élèves, son emploi du temps ; s'il est titulaire de
 * la 4e A, il consulte aussi les résultats de toute la classe.
 */

uses(EcoleAvecCours::class);

beforeEach(function () {
    $this->preparerEcoleAvecCours();
    $this->sequence1 = (int) DB::table('periodes_scolaires')->where('annee_scolaire_id', $this->annee->id)
        ->where('type', 'sequence')->where('numero', 1)->value('id');
});

const EE = '/api/v1/etoiles/enseignant';

it('montre à chaque enseignant ses classes, ses matières, ses heures et l\'effectif', function () {
    $this->connecter($this->kamga);
    $this->getJson(EE.'/classes')->assertOk()
        ->assertJsonPath('titulaire', null)
        ->assertJsonCount(1, 'data')
        ->assertJsonPath('data.0.nom', '4e A')
        ->assertJsonPath('data.0.effectif', 3)
        ->assertJsonPath('data.0.principale', false)
        ->assertJsonPath('data.0.matieres.0.nom', 'Mathématiques')
        ->assertJsonPath('data.0.matieres.0.heures', 2);

    $this->connecter($this->bella);
    $this->getJson(EE.'/classes')->assertOk()
        ->assertJsonPath('data.0.matieres.0.nom', 'Anglais')
        ->assertJsonPath('data.0.matieres.0.heures', 1);
});

it('donne la liste des élèves de ses classes, et ferme cet espace aux autres comptes', function () {
    $this->connecter($this->kamga);
    $eleves = $this->getJson(EE."/classes/{$this->quatriemeA['id']}/eleves")->assertOk()->json('data');
    expect(array_column($eleves, 'prenom'))->toBe(['Luc', 'Marie', 'Paul'])
        ->and($eleves[0])->toHaveKeys(['id', 'nom', 'prenom', 'matricule', 'sexe']);

    // L'administrateur n'est pas enseignant : cet espace ne lui est pas ouvert.
    $this->connecter($this->admin);
    $this->getJson(EE.'/classes')->assertForbidden();
});

it('refuse une classe où l\'enseignant ne fait pas cours', function () {
    $this->connecter($this->admin);
    $autre = $this->postJson('/api/v1/etoiles/classes', [
        'annee_scolaire_id' => $this->annee->id, 'niveau_id' => DB::table('classes')->where('id', $this->quatriemeA['id'])->value('niveau_id'),
        'nom' => '4e B', 'capacite' => 40,
    ])->assertCreated()->json('data');

    $this->connecter($this->kamga);
    $this->getJson(EE."/classes/{$autre['id']}/eleves")->assertForbidden();
    $this->getJson(EE.'/classes/999999/eleves')->assertNotFound();
});

it('montre l\'emploi du temps de l\'enseignant seulement', function () {
    $this->connecter($this->kamga);
    $this->getJson(EE.'/emploi-du-temps')->assertOk()
        ->assertJsonCount(1, 'data')
        ->assertJsonPath('data.0.jour_semaine', 1)
        ->assertJsonPath('data.0.heure_debut', '07:30')
        ->assertJsonPath('data.0.classe.nom', '4e A')
        ->assertJsonPath('data.0.matiere.nom', 'Mathématiques');
});

it('ouvre la classe principale au seul titulaire, avec les moyennes des notes envoyées', function () {
    $this->connecter($this->kamga);
    $this->getJson(EE.'/classe-principale')->assertForbidden();

    // Devoir de Maths (sur 20) : Luc 14, Marie 12,5, Paul 0, puis envoyé.
    $id = $this->postJson("/api/v1/etoiles/matieres/{$this->maths->matiere_id}/evaluations", [
        'sequence_id' => $this->sequence1, 'type' => 'devoir', 'libelle' => 'Devoir 1', 'date_evaluation' => '2026-09-25',
    ])->assertCreated()->json('data.id');
    $lignes = collect(['Luc' => 14, 'Marie' => 12.5, 'Paul' => 0])
        ->map(fn ($v, $p) => ['inscription_id' => $this->inscriptions[$p], 'statut' => 'saisie', 'valeur' => $v])->values()->all();
    $this->putJson("/api/v1/etoiles/evaluations/{$id}/notes", ['notes' => $lignes])->assertOk();
    $this->postJson("/api/v1/etoiles/releves/{$this->maths->matiere_id}/{$this->sequence1}/soumettre")->assertOk();

    $prof = DB::table('professeurs')->where('utilisateur_id', $this->kamga->id)->value('id');
    $this->connecter($this->admin);
    $this->putJson("/api/v1/etoiles/classes/{$this->quatriemeA['id']}", ['professeur_principal_id' => $prof])->assertOk();

    $this->connecter($this->kamga);
    $this->getJson(EE.'/classes')->assertJsonPath('titulaire.nom', '4e A')->assertJsonPath('data.0.principale', true);

    $r = $this->getJson(EE.'/classe-principale?sequence_id='.$this->sequence1)->assertOk()
        ->assertJsonPath('classe.nom', '4e A')
        ->assertJsonPath('sequence.id', $this->sequence1)
        ->assertJsonCount(2, 'matieres');
    $maths = collect($r->json('matieres'))->firstWhere('matiere.nom', 'Mathématiques');
    $anglais = collect($r->json('matieres'))->firstWhere('matiere.nom', 'Anglais');
    expect($maths['etat'])->toBe('soumise')
        ->and($maths['moyenne'])->toEqual(8.83)
        ->and($maths['reussite'])->toBe(67)
        ->and($anglais['moyenne'])->toBeNull();

    // Appels du jour de la classe : lundi, Maths et Anglais, aucun appel fait encore.
    $this->getJson(EE.'/classe-principale/appels?date=2026-09-14')->assertOk()
        ->assertJsonCount(2, 'data')->assertJsonPath('data.0.classe', '4e A')->assertJsonPath('data.0.appel', null);
    $this->connecter($this->bella);
    $this->getJson(EE.'/classe-principale/appels')->assertForbidden();
    $this->connecter($this->kamga);

    $eleves = collect($r->json('eleves'))->keyBy('prenom');
    // Seules les Maths ont des notes : la moyenne générale provisoire est celle des Maths.
    expect($eleves['Luc']['moyenne'])->toEqual(14)
        ->and($eleves['Paul']['moyenne'])->toEqual(0)
        ->and($eleves['Luc']['absence_minutes'])->toBe(0);
});
