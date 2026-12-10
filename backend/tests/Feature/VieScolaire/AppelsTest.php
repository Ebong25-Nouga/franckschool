<?php

use App\Domaines\VieScolaire\Modeles\AbsenceRetard;
use App\Domaines\VieScolaire\Modeles\Appel;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Tests\Outils\EcoleAvecCours;

/*
 * Lot 3a — l'appel en classe (décision 038).
 * Exemple : lundi 14/09/2026 à 07:40, M. KAMGA fait l'appel de la 4e A
 * (Mathématiques 07:30 – 09:30) : Marie est absente, Paul a 15 min de retard.
 */

uses(EcoleAvecCours::class);

beforeEach(function () {
    $this->preparerEcoleAvecCours();
    $this->connecter($this->kamga);
});

function urlAppel(int $coursId): string
{
    return "/api/v1/etoiles/cours/{$coursId}/appel";
}

it('montre à M. KAMGA ses cours du jour, avec l\'appel à faire', function () {
    $reponse = $this->getJson('/api/v1/etoiles/appels/aujourdhui')->assertOk();

    expect($reponse->json('date'))->toBe('2026-09-14')
        ->and($reponse->json('heure'))->toBe('07:40')
        ->and($reponse->json('data'))->toHaveCount(1)
        ->and($reponse->json('data.0'))->toMatchArray([
            'id' => $this->maths->id, 'heure_debut' => '07:30', 'heure_fin' => '09:30', 'ouvert' => true, 'appel' => null,
        ])->and($reponse->json('data.0.classe'))->toBe(['id' => $this->quatriemeA['id'], 'nom' => '4e A', 'salle' => 'Salle 12']);
});

it('liste les élèves de la classe par ordre alphabétique, tous présents au départ', function () {
    $eleves = $this->getJson(urlAppel($this->maths->id))->assertOk()->json('data.eleves');

    expect(array_column(array_column($eleves, 'eleve'), 'prenom'))->toBe(['Luc', 'Marie', 'Paul'])
        ->and(array_values(array_unique(array_column($eleves, 'statut'))))->toBe(['present']);
});

it('enregistre l\'appel : Marie absente, Paul 15 min de retard, et envoie deux lignes à la secrétaire', function () {
    $reponse = $this->putJson(urlAppel($this->maths->id), ['signalements' => [
        ['inscription_id' => $this->inscriptions['Marie'], 'statut' => 'absent'],
        ['inscription_id' => $this->inscriptions['Paul'], 'statut' => 'retard', 'minutes_retard' => 15],
    ]])->assertOk();

    expect($reponse->json('data.appel.effectif'))->toBe(3)
        ->and($reponse->json('data.appel.corrige_le'))->toBeNull()
        ->and(collect($reponse->json('data.eleves'))->pluck('statut', 'eleve.prenom')->all())
        ->toBe(['Luc' => 'present', 'Marie' => 'absent', 'Paul' => 'retard']);

    $absences = ecole()->dans($this->etoiles->id, fn () => AbsenceRetard::orderBy('id')->get());
    expect($absences)->toHaveCount(2)
        ->and($absences[0]->only(['inscription_id', 'type', 'heure_debut', 'heure_fin', 'duree_minutes', 'statut', 'signale_par']))
        ->toBe(['inscription_id' => $this->inscriptions['Marie'], 'type' => 'absence', 'heure_debut' => '07:30', 'heure_fin' => '09:30', 'duree_minutes' => 120, 'statut' => 'non_justifiee', 'signale_par' => $this->kamga->id])
        ->and($absences[0]->date_absence->toDateString())->toBe('2026-09-14')
        ->and($absences[1]->only(['type', 'duree_minutes']))->toBe(['type' => 'retard', 'duree_minutes' => 15]);

    $this->getJson('/api/v1/etoiles/appels/aujourdhui')->assertJsonPath('data.0.appel.absents', 1)->assertJsonPath('data.0.appel.retards', 1);
});

it('accepte un appel où tout le monde est présent, sans rien garder de plus', function () {
    $this->putJson(urlAppel($this->maths->id), ['signalements' => []])->assertOk();

    expect(DB::table('appels')->count())->toBe(1)
        ->and(DB::table('appel_signalements')->count())->toBe(0)
        ->and(DB::table('absences_retards')->count())->toBe(0);
});

it('laisse corriger le jour même : Marie arrivée, son absence part à la corbeille', function () {
    $this->putJson(urlAppel($this->maths->id), ['signalements' => [
        ['inscription_id' => $this->inscriptions['Marie'], 'statut' => 'absent'],
    ]])->assertOk();

    $this->alHeureDeDouala('08:10');
    $this->connecter($this->kamga);
    $reponse = $this->putJson(urlAppel($this->maths->id), ['signalements' => [
        ['inscription_id' => $this->inscriptions['Paul'], 'statut' => 'retard', 'minutes_retard' => 40],
    ]])->assertOk();

    expect($reponse->json('data.appel.corrige_le'))->not->toBeNull()
        ->and(DB::table('appels')->count())->toBe(1);

    $retiree = ecole()->dans($this->etoiles->id, fn () => AbsenceRetard::onlyTrashed()->sole());
    expect($retiree->inscription_id)->toBe($this->inscriptions['Marie'])
        ->and($retiree->motif_retrait)->toBe("Appel corrigé par l'enseignant")
        ->and($retiree->appel_signalement_id)->toBeNull();
    expect(ecole()->dans($this->etoiles->id, fn () => AbsenceRetard::sole()->only(['inscription_id', 'type'])))
        ->toBe(['inscription_id' => $this->inscriptions['Paul'], 'type' => 'retard']);
});

it('change une absence en retard sans créer une deuxième ligne', function () {
    $marie = ['inscription_id' => $this->inscriptions['Marie'], 'statut' => 'absent'];
    $this->putJson(urlAppel($this->maths->id), ['signalements' => [$marie]])->assertOk();
    $this->putJson(urlAppel($this->maths->id), ['signalements' => [[...$marie, 'statut' => 'retard', 'minutes_retard' => 20]]])->assertOk();

    expect(ecole()->dans($this->etoiles->id, fn () => AbsenceRetard::withTrashed()->get()))->toHaveCount(1)
        ->and(ecole()->dans($this->etoiles->id, fn () => AbsenceRetard::sole()->only(['type', 'duree_minutes'])))
        ->toBe(['type' => 'retard', 'duree_minutes' => 20]);
});

it('refuse l\'appel avant le début du cours', function () {
    $this->alHeureDeDouala('07:20');
    $this->connecter($this->kamga);

    $this->putJson(urlAppel($this->maths->id), ['signalements' => []])
        ->assertConflict()->assertJsonPath('message', "L'appel s'ouvre à 07:30, au début du cours.");
    $this->getJson('/api/v1/etoiles/appels/aujourdhui')->assertJsonPath('data.0.ouvert', false);
});

it('refuse l\'appel un autre jour que celui du cours', function () {
    $this->alHeureDeDouala('08:00', '2026-09-15');
    $this->connecter($this->kamga);

    $this->putJson(urlAppel($this->maths->id), ['signalements' => []])
        ->assertConflict()->assertJsonPath('message', "Ce cours a lieu le lundi : l'appel se fait ce jour-là.");
    expect(DB::table('appels')->count())->toBe(0);
});

it('ne permet plus de corriger l\'appel de lundi le mardi', function () {
    $this->putJson(urlAppel($this->maths->id), ['signalements' => []])->assertOk();

    $this->alHeureDeDouala('08:00', '2026-09-15');
    $this->connecter($this->kamga);
    $this->putJson(urlAppel($this->maths->id), ['signalements' => [
        ['inscription_id' => $this->inscriptions['Marie'], 'statut' => 'absent'],
    ]])->assertConflict();

    expect(DB::table('absences_retards')->count())->toBe(0);
});

it('suit l\'heure de Douala et non l\'heure UTC du serveur', function () {
    // 06:45 UTC = 07:45 à Douala : le cours de 07:30 est commencé.
    $this->travelTo('2026-09-14 06:45:00');
    $this->connecter($this->kamga);

    $this->putJson(urlAppel($this->maths->id), ['signalements' => []])->assertOk();
});

it('refuse l\'appel à un enseignant qui n\'a pas ce cours, et à la secrétaire', function () {
    $this->connecter($this->bella);
    $this->getJson(urlAppel($this->maths->id))->assertForbidden();
    $this->putJson(urlAppel($this->maths->id), ['signalements' => []])
        ->assertForbidden()->assertJsonPath('message', "Seul l'enseignant de ce cours peut faire son appel.");

    $secretaire = membreDe($this->etoiles, 'secretaire');
    $this->donnerDroit($secretaire, 'absences');
    $this->connecter($secretaire);
    $this->putJson(urlAppel($this->maths->id), ['signalements' => []])->assertForbidden();
    $this->getJson('/api/v1/etoiles/appels/aujourdhui')->assertForbidden();

    expect(DB::table('appels')->count())->toBe(0);
});

it('refuse un élève qui n\'est pas inscrit dans la classe, ou signalé deux fois', function () {
    $this->putJson(urlAppel($this->maths->id), ['signalements' => [['inscription_id' => 999999, 'statut' => 'absent']]])
        ->assertJsonValidationErrors(['signalements.0.inscription_id' => "Cet élève n'est pas inscrit dans cette classe."]);

    $marie = ['inscription_id' => $this->inscriptions['Marie'], 'statut' => 'absent'];
    $this->putJson(urlAppel($this->maths->id), ['signalements' => [$marie, $marie]])
        ->assertJsonValidationErrors(['signalements.1.inscription_id' => 'Cet élève est signalé deux fois.']);
});

it('vérifie les minutes de retard', function () {
    $paul = ['inscription_id' => $this->inscriptions['Paul'], 'statut' => 'retard'];

    $this->putJson(urlAppel($this->maths->id), ['signalements' => [$paul]])
        ->assertJsonValidationErrors(['signalements.0.minutes_retard' => 'Indiquez le retard en minutes.']);
    $this->putJson(urlAppel($this->maths->id), ['signalements' => [[...$paul, 'minutes_retard' => 0]]])
        ->assertJsonValidationErrors(['signalements.0.minutes_retard']);
    $this->putJson(urlAppel($this->maths->id), ['signalements' => [[...$paul, 'minutes_retard' => 120]]])
        ->assertJsonValidationErrors(['signalements.0.minutes_retard' => "Le retard doit être plus court que le cours (120 min) : sinon, marquez l'élève absent."]);
    $this->putJson(urlAppel($this->maths->id), ['signalements' => [['inscription_id' => $this->inscriptions['Marie'], 'statut' => 'absent', 'minutes_retard' => 5]]])
        ->assertJsonValidationErrors(['signalements.0.minutes_retard']);
    $this->putJson(urlAppel($this->maths->id), [])->assertJsonValidationErrors(['signalements']);
});

it('isole les écoles : le cours des Étoiles est introuvable depuis le Lycée du Lundi', function () {
    $profLundi = membreDe($this->lundi, 'professeur');
    $this->connecter($profLundi);

    $this->getJson("/api/v1/lundi/cours/{$this->maths->id}/appel")->assertNotFound();
    $this->putJson("/api/v1/lundi/cours/{$this->maths->id}/appel", ['signalements' => []])->assertNotFound();
});

it('garantit dans la base un seul appel par cours et par jour, et des retards cohérents', function () {
    $this->putJson(urlAppel($this->maths->id), ['signalements' => [['inscription_id' => $this->inscriptions['Marie'], 'statut' => 'absent']]])->assertOk();
    $appel = DB::table('appels')->first();

    expect(fn () => DB::table('appels')->insert([
        'etablissement_id' => $this->etoiles->id, 'emploi_temps_id' => $this->maths->id, 'date_cours' => '2026-09-14',
        'professeur_id' => $appel->professeur_id, 'effectif' => 3, 'valide_le' => now(),
    ]))->toThrow(QueryException::class);

    expect(fn () => DB::table('appel_signalements')->insert([
        'etablissement_id' => $this->etoiles->id, 'appel_id' => $appel->id,
        'inscription_id' => $this->inscriptions['Paul'], 'statut' => 'absent', 'minutes_retard' => 10,
    ]))->toThrow(QueryException::class);

    // Une autre école ne peut pas pointer vers cet appel (clé composite).
    expect(fn () => DB::table('appel_signalements')->insert([
        'etablissement_id' => $this->lundi->id, 'appel_id' => $appel->id,
        'inscription_id' => $this->inscriptions['Paul'], 'statut' => 'absent',
    ]))->toThrow(QueryException::class);

    expect(ecole()->dans($this->etoiles->id, fn () => Appel::count()))->toBe(1);
});
