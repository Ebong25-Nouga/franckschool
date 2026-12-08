<?php

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Structure\Actions\CreerAnneeScolaire;
use App\Domaines\Structure\Modeles\Niveau;
use App\Domaines\VieScolaire\Modeles\Cours;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\Sanctum;

/*
 * Étape 1d — emplois du temps (décisions 036, 037, 058, 066 et 069).
 * Exemple : M. KAMGA Paul assure les Mathématiques en 4e A et en 3e B ;
 * la secrétaire qui a le droit « emplois » place ses cours.
 * Numéros inventés.
 */

const URL_EDT = '/api/v1/etoiles/emplois-du-temps';

beforeEach(function () {
    preparerCatalogue();
    $this->travelTo('2026-09-14 10:00:00');
    $this->etoiles = creerEcole(['nom' => 'Collège Les Étoiles', 'slug' => 'etoiles', 'type' => 'secondaire_general', 'sous_systeme' => 'francophone']);
    $this->lundi = creerEcole(['nom' => 'Lycée du Lundi', 'slug' => 'lundi', 'type' => 'secondaire_general', 'sous_systeme' => 'francophone']);
    $this->annee = ecole()->dans($this->etoiles->id, fn () => app(CreerAnneeScolaire::class)->executer('2026-2027', [
        ['debut' => '2026-09-07', 'fin' => '2026-10-16'], ['debut' => '2026-10-19', 'fin' => '2026-12-11'],
        ['debut' => '2027-01-04', 'fin' => '2027-02-12'], ['debut' => '2027-02-15', 'fin' => '2027-03-26'],
        ['debut' => '2027-04-12', 'fin' => '2027-05-14'], ['debut' => '2027-05-17', 'fin' => '2027-06-18'],
    ]));

    // L'administrateur prépare les classes, les matières et les enseignants.
    $this->admin = membreDe($this->etoiles, 'administrateur');
    Sanctum::actingAs($this->admin);
    [$this->quatriemeA, $this->mathsA] = classeEtMatiereEdt('4e A', '4e', 'Salle 12');
    $this->anglaisA = matiereEdt($this->quatriemeA, 'ANG', 'Anglais');
    [$this->troisiemeB, $this->mathsB] = classeEtMatiereEdt('3e B', '3e', 'Salle 4');
    $this->kamga = enseignantEdt('KAMGA', 'Paul', '677123456', 'M.');
    confierEdt($this->kamga, $this->mathsA)->assertOk();
    confierEdt($this->kamga, $this->mathsB)->assertOk();

    // La secrétaire qui a le droit « Création des emplois du temps ».
    $this->secretaire = membreDe($this->etoiles, 'secretaire');
    donnerDroitEdt($this->secretaire, $this->etoiles->id);
    enTantQueEdt($this->secretaire);
});

function enTantQueEdt(Utilisateur $u): void
{
    Sanctum::actingAs($u);
    nouvelleDemande();
}

function donnerDroitEdt(Utilisateur $u, int $ecoleId): void
{
    DB::table('utilisateur_permissions')->insert([
        'etablissement_id' => $ecoleId, 'utilisateur_id' => $u->id,
        'permission_id' => DB::table('permissions')->where('code', 'emplois')->value('id'),
    ]);
}

/** @return array{0: array, 1: array} [classe, matière Mathématiques] */
function classeEtMatiereEdt(string $nom, string $niveau, string $salle): array
{
    $niveauId = Niveau::where(['libelle' => $niveau, 'sous_systeme' => 'francophone', 'enseignement' => 'secondaire_general'])->value('id');
    $classe = test()->postJson('/api/v1/etoiles/classes', [
        'annee_scolaire_id' => test()->annee->id, 'niveau_id' => $niveauId, 'nom' => $nom, 'capacite' => 50, 'salle' => $salle,
    ])->assertCreated()->json('data');

    return [$classe, matiereEdt($classe, 'MATH', 'Mathématiques')];
}

function matiereEdt(array $classe, string $code, string $nom): array
{
    return test()->postJson("/api/v1/etoiles/classes/{$classe['id']}/matieres", [
        'code' => $code, 'nom' => $nom, 'coefficient' => 4, 'groupe' => 1,
    ])->assertCreated()->json('data');
}

function enseignantEdt(string $nom, string $prenom, string $telephone, string $civilite): array
{
    return test()->postJson('/api/v1/etoiles/enseignants', [
        'civilite' => $civilite, 'nom' => $nom, 'prenom' => $prenom, 'telephone' => $telephone, 'email' => null,
        'specialite' => 'Mathématiques', 'type_contrat' => 'permanent', 'heures_par_semaine' => 18,
    ])->assertCreated()->json('data');
}

function confierEdt(array $prof, array $matiere, bool $remplacer = false): TestResponse
{
    return test()->postJson("/api/v1/etoiles/enseignants/{$prof['id']}/matieres", ['matiere_id' => $matiere['id'], 'remplacer' => $remplacer]);
}

function coursEdt(array $matiere, int $jour, string $debut, string $fin): TestResponse
{
    return test()->postJson(URL_EDT, ['matiere_id' => $matiere['id'], 'jour_semaine' => $jour, 'heure_debut' => $debut, 'heure_fin' => $fin]);
}

// ─── Ajouter un cours ─────────────────────────────────────────────────────

it('place les Mathématiques de la 4e A le lundi de 07:30 à 09:30, avec M. KAMGA et la salle de la classe', function () {
    $reponse = coursEdt($this->mathsA, 1, '07:30', '09:30')->assertCreated();

    expect($reponse->json('data'))->toMatchArray([
        'jour_semaine' => 1, 'jour' => 'lundi', 'heure_debut' => '07:30', 'heure_fin' => '09:30',
        'classe' => ['id' => $this->quatriemeA['id'], 'nom' => '4e A', 'salle' => 'Salle 12'],
        'matiere' => ['id' => $this->mathsA['id'], 'code' => 'MATH', 'nom' => 'Mathématiques'],
        'enseignant' => ['id' => $this->kamga['id'], 'nom' => 'M. KAMGA Paul'],
        'modifie_le' => null, 'changement' => null,
    ]);
});

it('accepte un cours dont la matière n\'a pas encore d\'enseignant', function () {
    coursEdt($this->anglaisA, 1, '09:30', '10:30')->assertCreated()->assertJsonPath('data.enseignant', null);
});

it('refuse deux cours en même temps dans la même classe, mais accepte deux cours qui se suivent', function () {
    coursEdt($this->mathsA, 1, '07:30', '09:30')->assertCreated();

    coursEdt($this->anglaisA, 1, '08:30', '10:30')->assertConflict()
        ->assertExactJson(['message' => 'La 4e A a déjà cours à ce moment : Mathématiques, lundi 07:30 – 09:30.']);
    coursEdt($this->anglaisA, 1, '07:00', '12:00')->assertConflict();
    coursEdt($this->anglaisA, 1, '09:30', '10:30')->assertCreated();
    coursEdt($this->anglaisA, 2, '07:30', '09:30')->assertCreated();

    expect(Cours::withoutGlobalScopes()->count())->toBe(3);
});

it('refuse de mettre M. KAMGA dans deux classes en même temps', function () {
    coursEdt($this->mathsA, 1, '07:30', '09:30')->assertCreated();

    coursEdt($this->mathsB, 1, '08:00', '09:00')->assertConflict()
        ->assertExactJson(['message' => 'M. KAMGA Paul a déjà cours à ce moment : Mathématiques en 4e A, lundi 07:30 – 09:30.']);
    coursEdt($this->mathsB, 1, '09:30', '11:30')->assertCreated();
});

it('refuse un cours mal rempli, avec des messages clairs', function () {
    coursEdt($this->mathsA, 7, '07:30', '09:30')->assertJsonValidationErrors(['jour_semaine' => 'Jour : du lundi au samedi.']);
    coursEdt($this->mathsA, 1, '09:30', '07:30')->assertJsonValidationErrors(['heure_fin' => 'L\'heure de fin doit venir après l\'heure de début.']);
    coursEdt($this->mathsA, 1, '05:00', '07:00')->assertJsonValidationErrors(['heure_debut' => 'Les cours ont lieu entre 06:00 et 20:00.']);
    coursEdt($this->mathsA, 1, '18:00', '21:00')->assertJsonValidationErrors(['heure_fin' => 'Les cours ont lieu entre 06:00 et 20:00.']);
    coursEdt($this->mathsA, 1, '7h30', '9h30')->assertJsonValidationErrors(['heure_debut' => 'Heure de début au format 07:30.']);
    $this->postJson(URL_EDT, ['jour_semaine' => 1, 'heure_debut' => '07:30', 'heure_fin' => '09:30'])
        ->assertJsonValidationErrors(['matiere_id' => 'Choisissez la matière du cours.']);

    expect(Cours::withoutGlobalScopes()->count())->toBe(0);
});

// ─── Droits et séparation des écoles ──────────────────────────────────────

it('laisse l\'administrateur consulter, mais seule la secrétaire qui a le droit crée (décision 036)', function () {
    coursEdt($this->mathsA, 1, '07:30', '09:30')->assertCreated();

    enTantQueEdt($this->admin);
    $this->getJson(URL_EDT."?classe_id={$this->quatriemeA['id']}")->assertOk()->assertJsonCount(1, 'data');
    coursEdt($this->mathsA, 2, '07:30', '09:30')->assertForbidden();

    enTantQueEdt(membreDe($this->etoiles, 'secretaire'));
    coursEdt($this->mathsA, 2, '07:30', '09:30')->assertForbidden();

    expect($this->admin->aLaPermission('emplois', $this->etoiles->id))->toBeFalse()
        ->and(Cours::withoutGlobalScopes()->count())->toBe(1);
});

it('ne laisse jamais une école toucher aux cours ou aux matières d\'une autre', function () {
    $id = coursEdt($this->mathsA, 1, '07:30', '09:30')->json('data.id');
    nouvelleDemande();
    $autre = membreDe($this->lundi, 'secretaire');
    donnerDroitEdt($autre, $this->lundi->id);
    enTantQueEdt($autre);
    $deplacement = ['matiere_id' => $this->mathsA['id'], 'jour_semaine' => 2, 'heure_debut' => '07:30', 'heure_fin' => '09:30'];

    $this->putJson("/api/v1/lundi/emplois-du-temps/{$id}", $deplacement)->assertNotFound();
    $this->deleteJson("/api/v1/lundi/emplois-du-temps/{$id}")->assertNotFound();
    $this->postJson('/api/v1/lundi/emplois-du-temps', $deplacement)
        ->assertJsonValidationErrors(['matiere_id' => 'Cette matière n\'existe pas dans votre école.']);
    $this->getJson("/api/v1/lundi/emplois-du-temps?professeur_id={$this->kamga['id']}")->assertNotFound();
    $this->getJson("/api/v1/lundi/emplois-du-temps?classe_id={$this->quatriemeA['id']}")->assertOk()->assertJsonCount(0, 'data');

    expect(Cours::withoutGlobalScopes()->sole()->jour_semaine)->toBe(1);
});

// ─── Les deux vues ────────────────────────────────────────────────────────

it('déduit l\'emploi du temps de M. KAMGA de ceux de ses classes, dans l\'ordre de la semaine', function () {
    coursEdt($this->mathsB, 3, '08:30', '10:30')->assertCreated();
    coursEdt($this->mathsA, 1, '10:30', '12:30')->assertCreated();
    coursEdt($this->mathsA, 1, '07:30', '09:30')->assertCreated();
    coursEdt($this->anglaisA, 2, '07:30', '09:30')->assertCreated();

    $data = $this->getJson(URL_EDT."?professeur_id={$this->kamga['id']}")->assertOk()->json('data');

    expect(collect($data)->map(fn ($c) => "{$c['jour']} {$c['heure_debut']} {$c['classe']['nom']}")->all())
        ->toBe(['lundi 07:30 4e A', 'lundi 10:30 4e A', 'mercredi 08:30 3e B']);

    $this->getJson(URL_EDT."?classe_id={$this->quatriemeA['id']}")->assertJsonCount(3, 'data');
    $this->getJson(URL_EDT)->assertJsonValidationErrors(['classe_id' => 'Choisissez une classe ou un enseignant.']);
});

it('suit le remplacement : la grille montre le nouvel enseignant sans rien ressaisir', function () {
    coursEdt($this->mathsA, 1, '07:30', '09:30')->assertCreated();
    enTantQueEdt($this->admin);
    $ngo = enseignantEdt('NGO', 'Marie', '699111222', 'Mme');
    confierEdt($ngo, $this->mathsA, remplacer: true)->assertOk();

    $this->getJson(URL_EDT."?classe_id={$this->quatriemeA['id']}")->assertJsonPath('data.0.enseignant.nom', 'Mme NGO Marie');
    $this->getJson(URL_EDT."?professeur_id={$this->kamga['id']}")->assertJsonCount(0, 'data');
    $this->getJson(URL_EDT."?professeur_id={$ngo['id']}")->assertJsonCount(1, 'data');

    // M. KAMGA est libéré de ce lundi matin : il peut y avoir cours en 3e B.
    enTantQueEdt($this->secretaire);
    coursEdt($this->mathsB, 1, '08:00', '09:00')->assertCreated();
});

it('refuse de confier une matière à un enseignant qui a déjà cours au même moment ailleurs', function () {
    coursEdt($this->mathsA, 1, '07:30', '09:30')->assertCreated();
    coursEdt($this->anglaisA, 2, '07:30', '09:30')->assertCreated();
    enTantQueEdt($this->admin);
    $ngo = enseignantEdt('NGO', 'Marie', '699111222', 'Mme');
    $physique = matiereEdt($this->troisiemeB, 'PHY', 'Physique');
    confierEdt($ngo, $physique)->assertOk();
    enTantQueEdt($this->secretaire);
    coursEdt($physique, 1, '08:00', '10:00')->assertCreated(); // Mme NGO n'a pas encore les maths de la 4e A.

    enTantQueEdt($this->admin);
    confierEdt($ngo, $this->mathsA, remplacer: true)->assertConflict()
        ->assertExactJson(['message' => 'Mme NGO Marie a déjà cours lundi 08:00 – 10:00 (Physique en 3e B), au même moment que Mathématiques (4e A). Changez d\'abord l\'emploi du temps.']);
    // Sans chevauchement, c'est accepté.
    confierEdt($ngo, $this->anglaisA)->assertOk();

    $this->getJson(URL_EDT."?classe_id={$this->quatriemeA['id']}")->assertJsonPath('data.0.enseignant.nom', 'M. KAMGA Paul');
});

// ─── Modifier et retirer ──────────────────────────────────────────────────

it('déplace un cours et prévient les parents avec ce qu\'il était avant (case cochée par défaut)', function () {
    $id = coursEdt($this->mathsA, 1, '07:30', '09:30')->json('data.id');

    $data = $this->putJson(URL_EDT."/{$id}", ['matiere_id' => $this->mathsA['id'], 'jour_semaine' => 5, 'heure_debut' => '13:00', 'heure_fin' => '15:00'])
        ->assertOk()->json('data');

    expect($data)->toMatchArray(['jour' => 'vendredi', 'heure_debut' => '13:00', 'changement' => 'Avant : Mathématiques, lundi 07:30 – 09:30'])
        ->and($data['modifie_le'])->not->toBeNull();
});

it('déplace un cours sans prévenir les parents quand la case est décochée', function () {
    $id = coursEdt($this->mathsA, 1, '07:30', '09:30')->json('data.id');

    $this->putJson(URL_EDT."/{$id}", ['matiere_id' => $this->mathsA['id'], 'jour_semaine' => 1, 'heure_debut' => '08:00', 'heure_fin' => '10:00', 'prevenir_parents' => false])
        ->assertOk()->assertJsonPath('data.changement', null)->assertJsonPath('data.modifie_le', null);
});

it('vérifie aussi les conflits à la modification, sans compter le cours lui-même', function () {
    $id = coursEdt($this->mathsA, 1, '07:30', '09:30')->json('data.id');
    coursEdt($this->anglaisA, 1, '10:30', '12:30')->assertCreated();
    coursEdt($this->mathsB, 2, '07:30', '09:30')->assertCreated();

    // Allonger son propre cours : accepté.
    $this->putJson(URL_EDT."/{$id}", ['matiere_id' => $this->mathsA['id'], 'jour_semaine' => 1, 'heure_debut' => '07:30', 'heure_fin' => '10:30'])->assertOk();
    // Empiéter sur l'anglais de la 4e A : refusé.
    $this->putJson(URL_EDT."/{$id}", ['matiere_id' => $this->mathsA['id'], 'jour_semaine' => 1, 'heure_debut' => '07:30', 'heure_fin' => '11:00'])
        ->assertConflict()->assertJsonPath('message', 'La 4e A a déjà cours à ce moment : Anglais, lundi 10:30 – 12:30.');
    // Aller le mardi pendant que M. KAMGA est en 3e B : refusé.
    $this->putJson(URL_EDT."/{$id}", ['matiere_id' => $this->mathsA['id'], 'jour_semaine' => 2, 'heure_debut' => '08:00', 'heure_fin' => '09:00'])
        ->assertConflict()->assertJsonPath('message', 'M. KAMGA Paul a déjà cours à ce moment : Mathématiques en 3e B, mardi 07:30 – 09:30.');

    expect(Cours::withoutGlobalScopes()->find($id)->heure_fin)->toBe('10:30');
});

it('retire un cours : il quitte la grille, part à la corbeille et libère l\'horaire', function () {
    $id = coursEdt($this->mathsA, 1, '07:30', '09:30')->json('data.id');

    $this->deleteJson(URL_EDT."/{$id}")->assertNoContent();

    $this->getJson(URL_EDT."?classe_id={$this->quatriemeA['id']}")->assertJsonCount(0, 'data');
    expect(Cours::withoutGlobalScopes()->withTrashed()->find($id)->trashed())->toBeTrue();
    coursEdt($this->anglaisA, 1, '07:30', '09:30')->assertCreated();
});

it('ne compte plus les cours d\'une matière mise à la corbeille', function () {
    coursEdt($this->mathsA, 1, '07:30', '09:30')->assertCreated();
    DB::table('matieres')->where('id', $this->mathsA['id'])->update(['deleted_at' => now()]);

    $this->getJson(URL_EDT."?classe_id={$this->quatriemeA['id']}")->assertJsonCount(0, 'data');
    coursEdt($this->anglaisA, 1, '07:30', '09:30')->assertCreated();
});

it('ne change plus l\'emploi du temps d\'une année archivée', function () {
    $id = coursEdt($this->mathsA, 1, '07:30', '09:30')->json('data.id');
    DB::table('annees_scolaires')->where('id', $this->annee->id)->update(['statut' => 'archivee']);
    $message = ['message' => 'L\'année 2026-2027 est archivée : son emploi du temps ne change plus.'];

    coursEdt($this->anglaisA, 2, '07:30', '09:30')->assertConflict()->assertExactJson($message);
    $this->putJson(URL_EDT."/{$id}", ['matiere_id' => $this->mathsA['id'], 'jour_semaine' => 2, 'heure_debut' => '07:30', 'heure_fin' => '09:30'])
        ->assertConflict()->assertExactJson($message);
    $this->deleteJson(URL_EDT."/{$id}")->assertConflict()->assertExactJson($message);
    // On peut toujours la consulter.
    $this->getJson(URL_EDT."?classe_id={$this->quatriemeA['id']}")->assertJsonCount(1, 'data');
});

// ─── Garde-fous de la base ────────────────────────────────────────────────

it('laisse MySQL refuser un cours dont la matière n\'est pas de la classe, ou des horaires impossibles', function () {
    $ligne = fn (array $c) => DB::table('emplois_temps')->insert(array_merge([
        'etablissement_id' => $this->etoiles->id, 'classe_id' => $this->quatriemeA['id'], 'matiere_id' => $this->mathsA['id'],
        'jour_semaine' => 1, 'heure_debut' => '07:30', 'heure_fin' => '09:30',
    ], $c));

    expect(fn () => $ligne(['matiere_id' => $this->mathsB['id']]))->toThrow(QueryException::class)
        ->and(fn () => $ligne(['etablissement_id' => $this->lundi->id]))->toThrow(QueryException::class)
        ->and(fn () => $ligne(['jour_semaine' => 7]))->toThrow(QueryException::class)
        ->and(fn () => $ligne(['heure_fin' => '07:30']))->toThrow(QueryException::class)
        ->and(fn () => $ligne(['heure_debut' => '05:00']))->toThrow(QueryException::class)
        ->and(fn () => $ligne(['heure_fin' => '21:00']))->toThrow(QueryException::class);

    $ligne([]);
    expect(DB::table('emplois_temps')->count())->toBe(1);
});
