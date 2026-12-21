<?php

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\VieScolaire\Modeles\AbsenceRetard;
use App\Domaines\VieScolaire\Modeles\JustificationAbsence;
use Illuminate\Database\QueryException;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Tests\Outils\EcoleAvecCours;

/*
 * Lot 3c — présences vues par le parent (B39, décision 060) et
 * justifications d'absence (B40).
 * Exemple : lundi 14/09, Marie est absente en Maths. Sa maman (compte
 * parent, numéro inventé 699111222) voit la semaine, envoie « Maladie » avec
 * un certificat PDF ; la secrétaire l'accepte ou la refuse avec un motif.
 */

uses(EcoleAvecCours::class);

beforeEach(function () {
    Storage::fake('local');
    $this->preparerEcoleAvecCours();

    $this->connecter($this->kamga);
    $this->putJson("/api/v1/etoiles/cours/{$this->maths->id}/appel", ['signalements' => [
        ['inscription_id' => $this->inscriptions['Marie'], 'statut' => 'absent'],
        ['inscription_id' => $this->inscriptions['Paul'], 'statut' => 'retard', 'minutes_retard' => 10],
    ]])->assertOk();
    $this->absenceMarie = ecole()->dans($this->etoiles->id, fn () => AbsenceRetard::where('inscription_id', $this->inscriptions['Marie'])->sole());

    $this->secretaire = membreDe($this->etoiles, 'secretaire');
    $this->donnerDroit($this->secretaire, 'absences');
    $this->connecter($this->parentMarie);
});

function certificatPdf(): UploadedFile
{
    return UploadedFile::fake()->createWithContent('certificat médical.pdf', "%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n");
}

function urlJustifier(int $absenceId, string $ecole = 'etoiles'): string
{
    return "/api/v1/{$ecole}/absences/{$absenceId}/justifications";
}

// ─── Présences vues par le parent ─────────────────────────────────────────

it('compte, pour chaque enfant, les absences encore à justifier (pastille du menu)', function () {
    $this->getJson('/api/v1/etoiles/parent/eleves')->assertOk()->assertJsonPath('data.0.absences_a_justifier', 1);

    $this->post(urlJustifier($this->absenceMarie->id), ['motif' => 'maladie'])->assertCreated();
    $this->getJson('/api/v1/etoiles/parent/eleves')->assertOk()->assertJsonPath('data.0.absences_a_justifier', 0);
});

it('montre à la maman la semaine de Marie : absente en Maths, Anglais à venir', function () {
    $reponse = $this->getJson("/api/v1/etoiles/parent/eleves/{$this->eleves['Marie']}/presences")->assertOk();

    expect($reponse->json('semaine'))->toBe('2026-09-14')
        ->and($reponse->json('classe.nom'))->toBe('4e A')
        ->and($reponse->json('jours'))->toHaveCount(6)
        ->and($reponse->json('jours.0.cours'))->toBe([
            ['heure_debut' => '07:30', 'heure_fin' => '09:30', 'matiere' => 'Mathématiques', 'statut' => 'absent', 'minutes_retard' => null],
            ['heure_debut' => '10:00', 'heure_fin' => '11:00', 'matiere' => 'Anglais', 'statut' => 'a_venir', 'minutes_retard' => null],
        ])->and($reponse->json('absences.0'))->toMatchArray(['id' => $this->absenceMarie->id, 'type' => 'absence', 'statut' => 'non_justifiee', 'justification' => null])
        ->and($reponse->json('bilan'))->toBe(['minutes_absence' => 120, 'retards' => 0, 'non_justifiees' => 1]);
});

it('montre « présent » quand l\'appel est fait sans signaler l\'élève, et « pas d\'appel » quand il a été oublié', function () {
    $this->alHeureDeDouala('12:00');
    $this->connecter($this->parentMarie);
    $luc = parentLucCompte();

    $this->connecter($luc);
    $cours = $this->getJson("/api/v1/etoiles/parent/eleves/{$this->eleves['Luc']}/presences")->assertOk()->json('jours.0.cours');

    expect(array_column($cours, 'statut'))->toBe(['present', 'pas_d_appel']);
});

it('ne montre pas les enfants des autres : 404', function () {
    $this->getJson("/api/v1/etoiles/parent/eleves/{$this->eleves['Paul']}/presences")->assertNotFound();

    $this->connecter($this->kamga);
    $this->getJson("/api/v1/etoiles/parent/eleves/{$this->eleves['Marie']}/presences")->assertNotFound();
});

it('ne montre plus rien quand l\'accès à l\'espace parent est retiré', function () {
    DB::table('eleve_tuteurs')->where('eleve_id', $this->eleves['Marie'])->update(['acces_espace_parent' => false]);

    $this->getJson("/api/v1/etoiles/parent/eleves/{$this->eleves['Marie']}/presences")->assertNotFound();
    $this->postJson(urlJustifier($this->absenceMarie->id), ['motif' => 'maladie'])->assertNotFound();
});

// ─── Justification envoyée par le parent ──────────────────────────────────

it('envoie « Maladie » avec un certificat PDF : l\'absence passe en attente', function () {
    $reponse = $this->post(urlJustifier($this->absenceMarie->id), [
        'motif' => 'maladie', 'message' => 'Fièvre depuis dimanche', 'piece_jointe' => certificatPdf(),
    ], ['Accept' => 'application/json'])->assertCreated();

    expect($reponse->json('data'))->toMatchArray([
        'motif' => 'maladie', 'libelle_motif' => 'Maladie', 'statut' => 'en_attente', 'motif_refus' => null,
        'piece_jointe' => ['nom' => 'certificat médical.pdf', 'taille' => 50],
    ]);

    $j = ecole()->dans($this->etoiles->id, fn () => JustificationAbsence::sole());
    expect($j->piece_jointe_chemin)->toStartWith("etablissements/{$this->etoiles->id}/justificatifs/")->toEndWith('.pdf')
        ->and($reponse->json('data'))->not->toHaveKey('piece_jointe_chemin');
    Storage::disk('local')->assertExists($j->piece_jointe_chemin);
    expect($this->absenceMarie->fresh()->statut)->toBe('en_attente');
});

it('accepte une justification sans pièce jointe, mais demande un message pour « Autre »', function () {
    $this->postJson(urlJustifier($this->absenceMarie->id), ['motif' => 'autre'])
        ->assertJsonValidationErrors(['message' => 'Pour « Autre », expliquez en quelques mots.']);
    $this->postJson(urlJustifier($this->absenceMarie->id), ['motif' => 'vacances'])->assertJsonValidationErrors(['motif']);

    $this->postJson(urlJustifier($this->absenceMarie->id), ['motif' => 'transport'])->assertCreated()->assertJsonPath('data.piece_jointe', null);
});

it('refuse un fichier qui n\'est ni une image ni un PDF, même renommé', function () {
    $faux = UploadedFile::fake()->createWithContent('certificat.pdf', '<?php echo "pirate"; ?>');
    $this->post(urlJustifier($this->absenceMarie->id), ['motif' => 'maladie', 'piece_jointe' => $faux], ['Accept' => 'application/json'])
        ->assertJsonValidationErrors(['piece_jointe' => 'Le justificatif doit être une image (JPG, PNG, WEBP) ou un PDF.']);

    $gros = UploadedFile::fake()->create('scan.pdf', 6000, 'application/pdf');
    $this->post(urlJustifier($this->absenceMarie->id), ['motif' => 'maladie', 'piece_jointe' => $gros], ['Accept' => 'application/json'])
        ->assertJsonValidationErrors(['piece_jointe' => 'Le justificatif ne doit pas dépasser 5 Mo.']);

    expect(DB::table('justifications_absences')->count())->toBe(0);
    expect(Storage::disk('local')->allFiles())->toBe([]);
});

it('accepte une photo du certificat et la redessine (sans données cachées)', function () {
    $this->post(urlJustifier($this->absenceMarie->id), [
        'motif' => 'rendez_vous_medical', 'piece_jointe' => UploadedFile::fake()->image('ordonnance.jpg', 400, 300),
    ], ['Accept' => 'application/json'])->assertCreated();

    $j = ecole()->dans($this->etoiles->id, fn () => JustificationAbsence::sole());
    expect($j->piece_jointe_chemin)->toEndWith('.jpg');
    Storage::disk('local')->assertExists($j->piece_jointe_chemin);
});

it('n\'accepte qu\'une seule justification en attente par absence', function () {
    $this->postJson(urlJustifier($this->absenceMarie->id), ['motif' => 'maladie'])->assertCreated();
    $this->postJson(urlJustifier($this->absenceMarie->id), ['motif' => 'transport'])
        ->assertConflict()->assertJsonPath('message', "Une justification attend déjà la réponse de l'école.");

    // Même en passant à côté de l'application, la base refuse la deuxième.
    $j = DB::table('justifications_absences')->first();
    expect(fn () => DB::table('justifications_absences')->insert([
        'etablissement_id' => $this->etoiles->id, 'absence_id' => $j->absence_id, 'tuteur_id' => $j->tuteur_id,
        'motif' => 'maladie', 'statut' => 'en_attente',
    ]))->toThrow(QueryException::class);
});

it('ne laisse pas justifier l\'absence d\'un autre enfant, ni depuis une autre école', function () {
    $absencePaul = ecole()->dans($this->etoiles->id, fn () => AbsenceRetard::where('inscription_id', $this->inscriptions['Paul'])->sole());
    $this->postJson(urlJustifier($absencePaul->id), ['motif' => 'maladie'])->assertNotFound();

    nouvelleDemande();
    $parentLundi = membreDe($this->lundi, 'parent');
    $this->connecter($parentLundi);
    $this->postJson(urlJustifier($this->absenceMarie->id, 'lundi'), ['motif' => 'maladie'])->assertNotFound();

    expect(DB::table('justifications_absences')->count())->toBe(0);
});

// ─── Réponse de la secrétaire ─────────────────────────────────────────────

it('la secrétaire voit la justification, ouvre le certificat et l\'accepte : l\'absence est justifiée', function () {
    $this->post(urlJustifier($this->absenceMarie->id), ['motif' => 'maladie', 'message' => 'Fièvre', 'piece_jointe' => certificatPdf()], ['Accept' => 'application/json'])->assertCreated();

    $this->connecter($this->secretaire);
    $liste = $this->getJson('/api/v1/etoiles/justifications')->assertOk()->json('data');
    expect($liste)->toHaveCount(1)
        ->and($liste[0]['absence']['eleve']['prenom'])->toBe('Marie')
        ->and($liste[0]['parent'])->toContain('NGONO');

    $fichier = $this->get("/api/v1/etoiles/justifications/{$liste[0]['id']}/piece-jointe")->assertOk();
    expect($fichier->headers->get('content-disposition'))->toContain('attachment');

    $this->postJson("/api/v1/etoiles/justifications/{$liste[0]['id']}/accepter")->assertOk()->assertJsonPath('data.statut', 'acceptee');
    $absence = $this->absenceMarie->fresh();
    expect($absence->statut)->toBe('justifiee')
        ->and($absence->motif)->toBe('Maladie : Fièvre')
        ->and($absence->traite_par)->toBe($this->secretaire->id);

    $this->postJson("/api/v1/etoiles/justifications/{$liste[0]['id']}/refuser", ['motif_refus' => 'x'])
        ->assertConflict()->assertJsonPath('message', 'Cette justification a déjà reçu une réponse.');

    $this->connecter($this->parentMarie);
    $this->postJson(urlJustifier($this->absenceMarie->id), ['motif' => 'maladie'])
        ->assertConflict()->assertJsonPath('message', 'Cette absence est déjà justifiée.');
});

it('la secrétaire refuse avec un motif ; le parent voit le refus et peut en renvoyer une', function () {
    $id = $this->postJson(urlJustifier($this->absenceMarie->id), ['motif' => 'transport'])->assertCreated()->json('data.id');

    $this->connecter($this->secretaire);
    $this->postJson("/api/v1/etoiles/justifications/{$id}/refuser", [])
        ->assertJsonValidationErrors(['motif_refus' => 'Dites au parent pourquoi la justification est refusée.']);
    $this->postJson("/api/v1/etoiles/justifications/{$id}/refuser", ['motif_refus' => 'Merci de passer au bureau.'])
        ->assertOk()->assertJsonPath('data.statut', 'refusee');
    expect($this->absenceMarie->fresh()->statut)->toBe('non_justifiee');

    $this->connecter($this->parentMarie);
    $this->getJson("/api/v1/etoiles/parent/eleves/{$this->eleves['Marie']}/presences")
        ->assertJsonPath('absences.0.justification.statut', 'refusee')
        ->assertJsonPath('absences.0.justification.motif_refus', 'Merci de passer au bureau.');
    $this->postJson(urlJustifier($this->absenceMarie->id), ['motif' => 'maladie'])->assertCreated();

    // Le refus reste dans l'historique.
    expect(DB::table('justifications_absences')->orderBy('id')->pluck('statut')->all())->toBe(['refusee', 'en_attente']);
});

it('protège la pièce jointe : ni un autre parent, ni un enseignant, ni une autre école (404)', function () {
    $this->post(urlJustifier($this->absenceMarie->id), ['motif' => 'maladie', 'piece_jointe' => certificatPdf()], ['Accept' => 'application/json'])->assertCreated();
    $id = DB::table('justifications_absences')->value('id');

    // La maman qui l'a envoyée peut la revoir.
    $this->get("/api/v1/etoiles/justifications/{$id}/piece-jointe")->assertOk();

    $this->connecter(parentLucCompte());
    $this->get("/api/v1/etoiles/justifications/{$id}/piece-jointe")->assertNotFound();

    $this->connecter($this->kamga);
    $this->get("/api/v1/etoiles/justifications/{$id}/piece-jointe")->assertNotFound();

    nouvelleDemande();
    $autre = membreDe($this->lundi, 'secretaire');
    $this->donnerDroit($autre, 'absences');
    $this->connecter($autre);
    $this->get("/api/v1/lundi/justifications/{$id}/piece-jointe")->assertNotFound();
});

it('garantit dans la base les motifs, le message pour « Autre » et le motif de refus', function () {
    $this->postJson(urlJustifier($this->absenceMarie->id), ['motif' => 'maladie'])->assertCreated();
    $j = DB::table('justifications_absences')->first();

    expect(fn () => DB::table('justifications_absences')->where('id', $j->id)->update(['statut' => 'refusee']))->toThrow(QueryException::class)
        ->and(fn () => DB::table('justifications_absences')->where('id', $j->id)->update(['motif' => 'autre']))->toThrow(QueryException::class)
        ->and(fn () => DB::table('justifications_absences')->where('id', $j->id)->update(['motif' => 'vacances']))->toThrow(QueryException::class);
});

// ─── Outil ────────────────────────────────────────────────────────────────

/** Le papa de Luc, avec un compte parent rattaché à sa fiche (numéro inventé). */
function parentLucCompte(): Utilisateur
{
    nouvelleDemande();
    $compte = membreDe(test()->etoiles, 'parent', ['nom' => 'ABENA', 'prenom' => 'Jean', 'telephone' => '+237677000001']);
    DB::table('tuteurs')->where('etablissement_id', test()->etoiles->id)->where('telephone', '+237677000001')->update(['utilisateur_id' => $compte->id]);

    return $compte;
}

// ─── Cas relevés par la relecture ─────────────────────────────────────────

it('empêche l\'enseignant de retirer une absence déjà justifiée par le parent', function () {
    $this->postJson(urlJustifier($this->absenceMarie->id), ['motif' => 'maladie'])->assertCreated();

    $this->connecter($this->kamga);
    $this->putJson("/api/v1/etoiles/cours/{$this->maths->id}/appel", ['signalements' => []])
        ->assertConflict()->assertJsonPath('message', 'NGONO Marie : un parent a déjà justifié cette absence. Demandez à la secrétaire de la retirer.');

    expect($this->absenceMarie->fresh()->trashed())->toBeFalse()
        ->and(DB::table('appel_signalements')->count())->toBe(2);
});

it('ne laisse plus télécharger le certificat quand l\'accès à l\'espace parent est retiré', function () {
    $this->post(urlJustifier($this->absenceMarie->id), ['motif' => 'maladie', 'piece_jointe' => certificatPdf()], ['Accept' => 'application/json'])->assertCreated();
    $id = DB::table('justifications_absences')->value('id');
    DB::table('eleve_tuteurs')->where('eleve_id', $this->eleves['Marie'])->update(['acces_espace_parent' => false]);

    $this->connecter($this->parentMarie);
    $this->get("/api/v1/etoiles/justifications/{$id}/piece-jointe")->assertNotFound();
});

it('refuse une image démesurée (plus de 25 millions de pixels)', function () {
    $geante = UploadedFile::fake()->image('scan.png', 6000, 5000);

    $this->post(urlJustifier($this->absenceMarie->id), ['motif' => 'maladie', 'piece_jointe' => $geante], ['Accept' => 'application/json'])
        ->assertJsonValidationErrors(['piece_jointe']);
});

it('ne réécrit pas de fichier pour une absence déjà en attente', function () {
    $this->postJson(urlJustifier($this->absenceMarie->id), ['motif' => 'maladie'])->assertCreated();
    $this->post(urlJustifier($this->absenceMarie->id), ['motif' => 'maladie', 'piece_jointe' => certificatPdf()], ['Accept' => 'application/json'])
        ->assertConflict();

    expect(Storage::disk('local')->allFiles())->toBe([]);
});
