<?php

use App\Domaines\VieScolaire\Modeles\AbsenceRetard;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Tests\Outils\EcoleAvecCours;

/*
 * Lot 3b — absences et retards côté secrétaire (droit « absences »).
 * Exemple : lundi 14/09, M. KAMGA a noté Marie absente en Maths ; la
 * secrétaire voit la ligne, saisit un retard oublié de Paul en Anglais et
 * justifie l'absence de Luc (la maman est venue avec un certificat).
 */

uses(EcoleAvecCours::class);

beforeEach(function () {
    $this->preparerEcoleAvecCours();

    // L'appel de 07:40 : Marie absente.
    $this->connecter($this->kamga);
    $this->putJson("/api/v1/etoiles/cours/{$this->maths->id}/appel", ['signalements' => [
        ['inscription_id' => $this->inscriptions['Marie'], 'statut' => 'absent'],
    ]])->assertOk();

    $this->secretaire = membreDe($this->etoiles, 'secretaire');
    $this->donnerDroit($this->secretaire, 'absences');
    $this->connecter($this->secretaire);
});

it('montre à la secrétaire les absences du jour, avec l\'élève, la classe et la matière', function () {
    $reponse = $this->getJson('/api/v1/etoiles/absences')->assertOk();

    expect($reponse->json('du'))->toBe('2026-09-14')
        ->and($reponse->json('data'))->toHaveCount(1)
        ->and($reponse->json('data.0'))->toMatchArray([
            'type' => 'absence', 'date_absence' => '2026-09-14', 'heure_debut' => '07:30', 'heure_fin' => '09:30',
            'duree_minutes' => 120, 'matiere' => 'Mathématiques', 'statut' => 'non_justifiee', 'depuis_appel' => true,
            'classe' => ['id' => $this->quatriemeA['id'], 'nom' => '4e A'], 'justification' => null,
        ])->and($reponse->json('data.0.eleve.prenom'))->toBe('Marie');
});

it('filtre par statut, type et classe, sur une période', function () {
    $this->getJson('/api/v1/etoiles/absences?statut=justifiee')->assertOk()->assertJsonCount(0, 'data');
    $this->getJson('/api/v1/etoiles/absences?type=retard')->assertOk()->assertJsonCount(0, 'data');
    $this->getJson('/api/v1/etoiles/absences?du=2026-09-07&au=2026-09-13')->assertOk()->assertJsonCount(0, 'data');
    $this->getJson('/api/v1/etoiles/absences?classe_id='.$this->quatriemeA['id'])->assertOk()->assertJsonCount(1, 'data');
    $this->getJson('/api/v1/etoiles/absences?du=2026-01-01&au=2026-09-14')->assertJsonValidationErrors(['au' => 'Choisissez une période de 3 mois au plus.']);
});

it('saisit à la main un retard oublié de Paul en Anglais', function () {
    $matiere = DB::table('matieres')->where('code', 'ANG')->value('id');
    $reponse = $this->postJson('/api/v1/etoiles/absences', [
        'inscription_id' => $this->inscriptions['Paul'], 'type' => 'retard', 'date_absence' => '2026-09-14',
        'heure_debut' => '10:00', 'heure_fin' => '11:00', 'duree_minutes' => 10, 'matiere_id' => $matiere,
    ])->assertCreated();

    expect($reponse->json('data'))->toMatchArray(['type' => 'retard', 'duree_minutes' => 10, 'matiere' => 'Anglais', 'depuis_appel' => false]);
    expect(ecole()->dans($this->etoiles->id, fn () => AbsenceRetard::find($reponse->json('data.id'))->signale_par))->toBe($this->secretaire->id);
});

it('refuse une saisie à l\'avance, avant l\'année, ou pour un élève inconnu', function () {
    $base = ['inscription_id' => $this->inscriptions['Paul'], 'type' => 'absence', 'date_absence' => '2026-09-14'];

    $this->postJson('/api/v1/etoiles/absences', [...$base, 'date_absence' => '2026-09-15'])
        ->assertJsonValidationErrors(['date_absence' => "Une absence ne se note pas à l'avance."]);
    $this->postJson('/api/v1/etoiles/absences', [...$base, 'date_absence' => '2026-09-01'])
        ->assertJsonValidationErrors(['date_absence']);
    $this->postJson('/api/v1/etoiles/absences', [...$base, 'inscription_id' => 999999])
        ->assertJsonValidationErrors(['inscription_id' => "Cet élève n'est pas inscrit cette année."]);
    $this->postJson('/api/v1/etoiles/absences', [...$base, 'type' => 'retard'])
        ->assertJsonValidationErrors(['duree_minutes' => 'Indiquez le retard en minutes.']);
    $this->postJson('/api/v1/etoiles/absences', [...$base, 'heure_debut' => '10:00', 'heure_fin' => '09:00'])
        ->assertJsonValidationErrors(['heure_fin']);
});

it('justifie directement l\'absence de Marie, une seule fois', function () {
    $id = $this->getJson('/api/v1/etoiles/absences')->json('data.0.id');

    $this->postJson("/api/v1/etoiles/absences/{$id}/justifier", [])->assertJsonValidationErrors(['motif']);
    $this->postJson("/api/v1/etoiles/absences/{$id}/justifier", ['motif' => 'Maladie, certificat apporté'])
        ->assertOk()->assertJsonPath('data.statut', 'justifiee')->assertJsonPath('data.motif', 'Maladie, certificat apporté');
    $this->postJson("/api/v1/etoiles/absences/{$id}/justifier", ['motif' => 'Encore'])
        ->assertConflict()->assertJsonPath('message', 'Cette absence est déjà justifiée.');

    expect(ecole()->dans($this->etoiles->id, fn () => AbsenceRetard::find($id)->traite_par))->toBe($this->secretaire->id);
});

it('montre le suivi des appels : Maths fait, Anglais pas encore', function () {
    $cours = collect($this->getJson('/api/v1/etoiles/suivi-appels')->assertOk()->json('data'))->keyBy('matiere');

    expect($cours['Mathématiques']['enseignant'])->toContain('KAMGA')
        ->and($cours['Mathématiques']['appel'])->toMatchArray(['effectif' => 3, 'absents' => 1, 'retards' => 0])
        ->and($cours['Anglais']['appel'])->toBeNull();
});

it('réserve ces pages au droit « absences »', function () {
    $sansDroit = membreDe($this->etoiles, 'secretaire');
    $this->connecter($sansDroit);
    $this->getJson('/api/v1/etoiles/absences')->assertForbidden();
    $this->getJson('/api/v1/etoiles/suivi-appels')->assertForbidden();
    $this->getJson('/api/v1/etoiles/justifications')->assertForbidden();

    $this->connecter($this->kamga);
    $this->getJson('/api/v1/etoiles/absences')->assertForbidden();

    $this->connecter($this->parentMarie);
    $this->getJson('/api/v1/etoiles/absences')->assertForbidden();
});

it('isole les écoles : la secrétaire du Lycée du Lundi ne voit ni ne touche les absences des Étoiles', function () {
    $id = $this->getJson('/api/v1/etoiles/absences')->json('data.0.id');
    nouvelleDemande();
    $autre = membreDe($this->lundi, 'secretaire');
    $this->donnerDroit($autre, 'absences');
    $this->connecter($autre);

    $this->getJson('/api/v1/lundi/absences')->assertOk()->assertJsonCount(0, 'data');
    $this->postJson("/api/v1/lundi/absences/{$id}/justifier", ['motif' => 'x'])->assertNotFound();
    $this->postJson('/api/v1/lundi/absences', [
        'inscription_id' => $this->inscriptions['Paul'], 'type' => 'absence', 'date_absence' => '2026-09-14',
    ])->assertJsonValidationErrors(['inscription_id']);
});

it('garantit dans la base les valeurs permises et l\'école de l\'élève', function () {
    $ligne = ['etablissement_id' => $this->etoiles->id, 'inscription_id' => $this->inscriptions['Paul'], 'type' => 'absence', 'date_absence' => '2026-09-14', 'statut' => 'non_justifiee'];

    expect(fn () => DB::table('absences_retards')->insert([...$ligne, 'type' => 'oubli']))->toThrow(QueryException::class)
        ->and(fn () => DB::table('absences_retards')->insert([...$ligne, 'statut' => 'ok']))->toThrow(QueryException::class)
        ->and(fn () => DB::table('absences_retards')->insert([...$ligne, 'heure_debut' => '10:00', 'heure_fin' => '09:00']))->toThrow(QueryException::class)
        ->and(fn () => DB::table('absences_retards')->insert([...$ligne, 'etablissement_id' => $this->lundi->id]))->toThrow(QueryException::class);
});

it('refuse de noter deux fois la même absence', function () {
    $matiere = DB::table('matieres')->where('code', 'ANG')->value('id');
    $absence = ['inscription_id' => $this->inscriptions['Paul'], 'type' => 'absence', 'date_absence' => '2026-09-14', 'matiere_id' => $matiere];

    $this->postJson('/api/v1/etoiles/absences', $absence)->assertCreated();
    $this->postJson('/api/v1/etoiles/absences', $absence)
        ->assertConflict()->assertJsonPath('message', 'Cette absence est déjà notée pour cet élève, ce jour et cette matière.');
});
