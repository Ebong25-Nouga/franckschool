<?php

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Enseignants\Modeles\Professeur;
use App\Domaines\Structure\Actions\CreerAnneeScolaire;
use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Domaines\Structure\Modeles\Niveau;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\Sanctum;

/*
 * Étape 1c — enseignants, matières assurées et professeur principal.
 * Exemple : M. KAMGA Paul, permanent, 18 h par semaine, Mathématiques en
 * 4e A et 3e B, professeur principal de la 4e A. Numéros inventés.
 */

const URL_ENSEIGNANTS = '/api/v1/etoiles/enseignants';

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
    $this->admin = membreDe($this->etoiles, 'administrateur');
    Sanctum::actingAs($this->admin);
});

function kamga(array $changements = []): array
{
    return array_merge([
        'civilite' => 'M.', 'nom' => 'KAMGA', 'prenom' => 'Paul', 'telephone' => '677 12 34 56',
        'email' => 'p.kamga@exemple.cm', 'specialite' => 'Mathématiques', 'type_contrat' => 'permanent',
        'heures_par_semaine' => 18,
    ], $changements);
}

function creerEnseignant(array $changements = []): array
{
    return test()->postJson(URL_ENSEIGNANTS, kamga($changements))->assertCreated()->json('data');
}

/** Classe de l'année avec une matière ; renvoie [classe, matière]. */
function classeAvecMatiere(string $nom, string $niveau, string $code = 'MATH', string $matiere = 'Mathématiques'): array
{
    $niveauId = Niveau::where(['libelle' => $niveau, 'sous_systeme' => 'francophone', 'enseignement' => 'secondaire_general'])->value('id');
    $classe = test()->postJson('/api/v1/etoiles/classes', [
        'annee_scolaire_id' => test()->annee->id, 'niveau_id' => $niveauId, 'nom' => $nom, 'capacite' => 50,
    ])->assertCreated()->json('data');
    $m = test()->postJson("/api/v1/etoiles/classes/{$classe['id']}/matieres", [
        'code' => $code, 'nom' => $matiere, 'coefficient' => 4, 'groupe' => 1,
    ])->assertCreated()->json('data');

    return [$classe, $m];
}

function donnerLeDroit(Utilisateur $u, string $code, int $ecoleId): void
{
    DB::table('utilisateur_permissions')->insert([
        'etablissement_id' => $ecoleId, 'utilisateur_id' => $u->id,
        'permission_id' => DB::table('permissions')->where('code', $code)->value('id'),
    ]);
}

// ─── Fiche et compte ──────────────────────────────────────────────────────

it('ajoute M. KAMGA : un compte de l\'école avec l\'accès professeur, et sa fiche', function () {
    $reponse = $this->postJson(URL_ENSEIGNANTS, kamga())->assertCreated();

    expect($reponse->json('compte_existant'))->toBeFalse()
        ->and($reponse->json('data'))->toMatchArray([
            'nom_affiche' => 'M. KAMGA Paul', 'telephone' => '+237677123456', 'email' => 'p.kamga@exemple.cm',
            'type_contrat' => 'permanent', 'heures_par_semaine' => 18, 'statut' => 'actif',
            'matieres' => [], 'classes_principales' => [],
        ]);

    $compte = Utilisateur::where('telephone', '+237677123456')->sole();
    expect($compte->etablissement_id)->toBe($this->etoiles->id)
        ->and(DB::table('etablissement_utilisateurs')->where('utilisateur_id', $compte->id)->value('type_compte'))->toBe('professeur')
        ->and(DB::table('utilisateur_roles')->join('roles', 'roles.id', '=', 'utilisateur_roles.role_id')
            ->where('utilisateur_id', $compte->id)->value('roles.code'))->toBe('professeur');
});

it('accepte un enseignant avec seulement un téléphone, ou seulement un e-mail', function () {
    creerEnseignant(['email' => null]);
    creerEnseignant(['telephone' => null, 'email' => 'm.ngo@exemple.cm', 'nom' => 'NGO', 'prenom' => 'Marie', 'civilite' => 'Mme']);

    expect(Professeur::withoutGlobalScopes()->count())->toBe(2);
});

it('refuse une fiche incomplète ou fausse, avec des messages clairs', function () {
    $this->postJson(URL_ENSEIGNANTS, kamga(['telephone' => null, 'email' => null]))
        ->assertUnprocessable()->assertJsonValidationErrors(['telephone' => 'Donnez au moins un téléphone ou un e-mail pour la connexion.']);
    $this->postJson(URL_ENSEIGNANTS, kamga(['telephone' => '12345']))
        ->assertJsonValidationErrors(['telephone' => 'Numéro invalide : 9 chiffres commençant par 6 ou 2 (ex. 6 77 12 34 56).']);
    $this->postJson(URL_ENSEIGNANTS, kamga(['heures_par_semaine' => 0]))->assertJsonValidationErrors(['heures_par_semaine' => 'Heures par semaine : entre 1 et 40.']);
    $this->postJson(URL_ENSEIGNANTS, kamga(['heures_par_semaine' => 41]))->assertJsonValidationErrors(['heures_par_semaine' => 'Heures par semaine : entre 1 et 40.']);
    $this->postJson(URL_ENSEIGNANTS, kamga(['civilite' => 'Dr']))->assertJsonValidationErrors(['civilite' => 'Civilité : M., Mme ou Mlle.']);
    $this->postJson(URL_ENSEIGNANTS, kamga(['type_contrat' => 'stagiaire']))->assertJsonValidationErrors(['type_contrat' => 'Contrat : permanent ou vacataire.']);
    $this->postJson(URL_ENSEIGNANTS, kamga(['specialite' => '']))->assertJsonValidationErrors('specialite');
    $this->postJson(URL_ENSEIGNANTS, kamga(['statut' => 'inactif']))->assertJsonValidationErrors('statut');

    expect(Professeur::withoutGlobalScopes()->count())->toBe(0)
        ->and(Utilisateur::where('telephone', '+237677123456')->exists())->toBeFalse();
});

it('reprend le compte d\'un parent de l\'école qui a le même téléphone (un seul compte par personne)', function () {
    $parent = membreDe($this->etoiles, 'parent', ['nom' => 'KAMGA', 'prenom' => 'Paul', 'telephone' => '677123456', 'email' => null]);
    nouvelleDemande();

    $reponse = $this->postJson(URL_ENSEIGNANTS, kamga())->assertCreated();

    expect($reponse->json('compte_existant'))->toBeTrue()
        ->and(Utilisateur::where('etablissement_id', $this->etoiles->id)->where('telephone', '+237677123456')->count())->toBe(1)
        ->and(Professeur::withoutGlobalScopes()->sole()->utilisateur_id)->toBe($parent->id)
        ->and(DB::table('etablissement_utilisateurs')->where('utilisateur_id', $parent->id)->pluck('type_compte')->sort()->values()->all())
        ->toBe(['parent', 'professeur'])
        // L'e-mail qui manquait est ajouté, rien n'est remplacé.
        ->and($parent->fresh()->email)->toBe('p.kamga@exemple.cm');
});

it('crée un compte séparé quand le même téléphone existe dans une autre école, sans rien en dire', function () {
    membreDe($this->lundi, 'professeur', ['telephone' => '677123456']);
    nouvelleDemande();

    $reponse = $this->postJson(URL_ENSEIGNANTS, kamga())->assertCreated();

    expect($reponse->json('compte_existant'))->toBeFalse()
        ->and(Utilisateur::where('telephone', '+237677123456')->pluck('etablissement_id')->sort()->values()->all())
        ->toBe(collect([$this->etoiles->id, $this->lundi->id])->sort()->values()->all());
});

it('refuse d\'ajouter deux fois le même enseignant', function () {
    creerEnseignant();

    $this->postJson(URL_ENSEIGNANTS, kamga(['email' => null]))
        ->assertUnprocessable()->assertJsonValidationErrors(['telephone' => 'Paul KAMGA fait déjà partie des enseignants.']);
});

it('refuse un téléphone et un e-mail de deux personnes différentes', function () {
    membreDe($this->etoiles, 'parent', ['telephone' => '677123456', 'email' => null]);
    membreDe($this->etoiles, 'parent', ['telephone' => '699000111', 'email' => 'p.kamga@exemple.cm']);
    nouvelleDemande();

    $this->postJson(URL_ENSEIGNANTS, kamga())
        ->assertJsonValidationErrors(['email' => 'Ce téléphone et cet e-mail appartiennent à deux personnes différentes de l\'école.']);
    expect(Professeur::withoutGlobalScopes()->count())->toBe(0);
});

it('refuse un matricule déjà utilisé dans l\'école', function () {
    creerEnseignant(['matricule' => 'ENS-001']);

    $this->postJson(URL_ENSEIGNANTS, kamga(['telephone' => '699111222', 'email' => null, 'matricule' => 'ENS-001']))
        ->assertJsonValidationErrors(['matricule' => 'Ce matricule est déjà utilisé dans l\'école.']);
    expect(Utilisateur::where('telephone', '+237699111222')->exists())->toBeFalse();
});

it('modifie la fiche et le compte : heures, contrat, téléphone', function () {
    $prof = creerEnseignant();

    $this->putJson(URL_ENSEIGNANTS."/{$prof['id']}", ['heures_par_semaine' => 12, 'type_contrat' => 'vacataire', 'telephone' => '6 99 88 77 66'])
        ->assertOk()->assertJsonPath('data.heures_par_semaine', 12)
        ->assertJsonPath('data.type_contrat', 'vacataire')->assertJsonPath('data.telephone', '+237699887766');
});

it('refuse de prendre le téléphone d\'une autre personne, ou de retirer téléphone et e-mail', function () {
    membreDe($this->etoiles, 'parent', ['telephone' => '699887766']);
    nouvelleDemande();
    $prof = creerEnseignant();

    $this->putJson(URL_ENSEIGNANTS."/{$prof['id']}", ['telephone' => '699887766'])
        ->assertJsonValidationErrors(['telephone' => 'Ce téléphone est déjà celui d\'une autre personne de l\'école.']);
    $this->putJson(URL_ENSEIGNANTS."/{$prof['id']}", ['telephone' => null, 'email' => null])
        ->assertJsonValidationErrors(['telephone' => 'Gardez au moins un téléphone ou un e-mail pour la connexion.']);
});

it('liste les enseignants par nom et filtre les désactivés', function () {
    creerEnseignant();
    $abena = creerEnseignant(['civilite' => 'Mme', 'nom' => 'ABENA', 'prenom' => 'Rose', 'telephone' => '699111222', 'email' => null]);
    $this->putJson(URL_ENSEIGNANTS."/{$abena['id']}", ['statut' => 'inactif'])->assertOk();

    expect(collect($this->getJson(URL_ENSEIGNANTS)->assertOk()->json('data'))->pluck('nom_affiche')->all())->toBe(['Mme ABENA Rose', 'M. KAMGA Paul'])
        ->and(collect($this->getJson(URL_ENSEIGNANTS.'?statut=actif')->json('data'))->pluck('nom_affiche')->all())->toBe(['M. KAMGA Paul']);
});

// ─── Droits et séparation des écoles ──────────────────────────────────────

it('réserve la page au droit « enseignants »', function () {
    $secretaire = membreDe($this->etoiles, 'secretaire');
    Sanctum::actingAs($secretaire);
    $this->getJson(URL_ENSEIGNANTS)->assertForbidden();
    $this->postJson(URL_ENSEIGNANTS, kamga())->assertForbidden();

    donnerLeDroit($secretaire, 'enseignants', $this->etoiles->id);
    nouvelleDemande();
    $this->postJson(URL_ENSEIGNANTS, kamga())->assertCreated();

    nouvelleDemande();
    Sanctum::actingAs(membreDe($this->etoiles, 'professeur'));
    $this->getJson(URL_ENSEIGNANTS)->assertForbidden();
});

it('ne montre jamais les enseignants des Étoiles au Lycée du Lundi', function () {
    $prof = creerEnseignant();
    [, $matiere] = classeAvecMatiere('4e A', '4e');
    nouvelleDemande();
    Sanctum::actingAs(membreDe($this->lundi, 'administrateur'));

    $this->getJson('/api/v1/lundi/enseignants')->assertOk()->assertExactJson(['data' => []]);
    nouvelleDemande();
    $this->getJson("/api/v1/lundi/enseignants/{$prof['id']}")->assertNotFound();
    nouvelleDemande();
    $this->putJson("/api/v1/lundi/enseignants/{$prof['id']}", ['heures_par_semaine' => 1])->assertNotFound();

    // Un enseignant du Lundi ne peut pas recevoir une matière des Étoiles.
    nouvelleDemande();
    $profLundi = $this->postJson('/api/v1/lundi/enseignants', kamga())->assertCreated()->json('data');
    nouvelleDemande();
    $this->postJson("/api/v1/lundi/enseignants/{$profLundi['id']}/matieres", ['matiere_id' => $matiere['id']])
        ->assertJsonValidationErrors(['matiere_id' => 'Cette matière n\'existe pas dans votre école.']);
});

// ─── Matières assurées ────────────────────────────────────────────────────

it('confie à M. KAMGA les Mathématiques de la 4e A et de la 3e B', function () {
    $prof = creerEnseignant();
    [, $math4] = classeAvecMatiere('4e A', '4e');
    [, $math3] = classeAvecMatiere('3e B', '3e');

    $this->postJson(URL_ENSEIGNANTS."/{$prof['id']}/matieres", ['matiere_id' => $math4['id']])->assertOk();
    $matieres = $this->postJson(URL_ENSEIGNANTS."/{$prof['id']}/matieres", ['matiere_id' => $math3['id']])->assertOk()->json('data.matieres');

    expect(collect($matieres)->map(fn ($m) => "{$m['matiere']['nom']} {$m['classe']['nom']} {$m['depuis']}")->all())
        ->toBe(['Mathématiques 3e B 2026-09-14', 'Mathématiques 4e A 2026-09-14']);

    // Redonner la même matière ne crée rien de plus.
    $this->postJson(URL_ENSEIGNANTS."/{$prof['id']}/matieres", ['matiere_id' => $math4['id']])->assertOk();
    expect(DB::table('professeur_matieres')->count())->toBe(2);
});

it('demande une confirmation pour remplacer l\'enseignant d\'une matière, et garde l\'historique', function () {
    $kamga = creerEnseignant();
    $abena = creerEnseignant(['civilite' => 'Mme', 'nom' => 'ABENA', 'prenom' => 'Rose', 'telephone' => '699111222', 'email' => null]);
    [, $math] = classeAvecMatiere('4e A', '4e');
    $this->postJson(URL_ENSEIGNANTS."/{$kamga['id']}/matieres", ['matiere_id' => $math['id']])->assertOk();

    $this->postJson(URL_ENSEIGNANTS."/{$abena['id']}/matieres", ['matiere_id' => $math['id']])
        ->assertConflict()->assertExactJson(['message' => 'Mathématiques (4e A) est déjà assurée par M. KAMGA Paul. Confirmez le remplacement.']);

    $this->travelTo('2026-11-02 09:00:00');
    $this->postJson(URL_ENSEIGNANTS."/{$abena['id']}/matieres", ['matiere_id' => $math['id'], 'remplacer' => true])
        ->assertOk()->assertJsonPath('data.matieres.0.depuis', '2026-11-02');

    expect($this->getJson(URL_ENSEIGNANTS."/{$kamga['id']}")->json('data.matieres'))->toBe([])
        ->and(DB::table('professeur_matieres')->orderBy('id')->get(['professeur_id', 'date_debut', 'date_fin'])->map(fn ($l) => (array) $l)->all())
        ->toBe([
            ['professeur_id' => $kamga['id'], 'date_debut' => '2026-09-14', 'date_fin' => '2026-11-02'],
            ['professeur_id' => $abena['id'], 'date_debut' => '2026-11-02', 'date_fin' => null],
        ]);
});

it('retire une matière à un enseignant', function () {
    $prof = creerEnseignant();
    [, $math] = classeAvecMatiere('4e A', '4e');
    $this->postJson(URL_ENSEIGNANTS."/{$prof['id']}/matieres", ['matiere_id' => $math['id']])->assertOk();

    $this->deleteJson(URL_ENSEIGNANTS."/{$prof['id']}/matieres/{$math['id']}")->assertNoContent();
    expect($this->getJson(URL_ENSEIGNANTS."/{$prof['id']}")->json('data.matieres'))->toBe([]);

    $this->deleteJson(URL_ENSEIGNANTS."/{$prof['id']}/matieres/{$math['id']}")
        ->assertConflict()->assertExactJson(['message' => 'Cet enseignant n\'assure pas cette matière.']);
});

it('ne change plus les enseignants d\'une année archivée', function () {
    $prof = creerEnseignant();
    [, $math] = classeAvecMatiere('4e A', '4e');
    $this->postJson(URL_ENSEIGNANTS."/{$prof['id']}/matieres", ['matiere_id' => $math['id']])->assertOk();
    AnneeScolaire::whereKey($this->annee->id)->update(['statut' => 'archivee']);

    $this->deleteJson(URL_ENSEIGNANTS."/{$prof['id']}/matieres/{$math['id']}")
        ->assertConflict()->assertExactJson(['message' => 'L\'année 2026-2027 est archivée : ses enseignants ne changent plus.']);
    // Les matières d'une année archivée ne sont plus « en cours » sur la fiche.
    expect($this->getJson(URL_ENSEIGNANTS."/{$prof['id']}")->json('data.matieres'))->toBe([]);
});

it('ne désactive pas un enseignant qui assure encore des matières, et ne confie rien à un enseignant désactivé', function () {
    $prof = creerEnseignant();
    [, $math] = classeAvecMatiere('4e A', '4e');
    $this->postJson(URL_ENSEIGNANTS."/{$prof['id']}/matieres", ['matiere_id' => $math['id']])->assertOk();

    $this->putJson(URL_ENSEIGNANTS."/{$prof['id']}", ['statut' => 'inactif'])->assertConflict()
        ->assertExactJson(['message' => 'Impossible de désactiver cet enseignant : 1 matière(s) encore assurée(s). Confiez-les d\'abord à un autre enseignant.']);

    $this->deleteJson(URL_ENSEIGNANTS."/{$prof['id']}/matieres/{$math['id']}")->assertNoContent();
    $this->putJson(URL_ENSEIGNANTS."/{$prof['id']}", ['statut' => 'inactif'])->assertOk()->assertJsonPath('data.statut', 'inactif');

    $this->postJson(URL_ENSEIGNANTS."/{$prof['id']}/matieres", ['matiere_id' => $math['id']])
        ->assertConflict()->assertExactJson(['message' => 'Cet enseignant est désactivé : réactivez-le avant de lui confier une matière.']);
});

// ─── Professeur principal ─────────────────────────────────────────────────

it('fait de M. KAMGA le professeur principal de la 4e A', function () {
    $prof = creerEnseignant();
    [$classe] = classeAvecMatiere('4e A', '4e');

    $this->putJson("/api/v1/etoiles/classes/{$classe['id']}", ['professeur_principal_id' => $prof['id']])
        ->assertOk()->assertJsonPath('data.professeur_principal', ['id' => $prof['id'], 'nom' => 'M. KAMGA Paul']);

    expect($this->getJson(URL_ENSEIGNANTS."/{$prof['id']}")->json('data.classes_principales'))->toBe([['id' => $classe['id'], 'nom' => '4e A']])
        ->and($this->getJson('/api/v1/etoiles/classes')->json('data.0.professeur_principal.nom'))->toBe('M. KAMGA Paul');

    // Il ne peut pas être désactivé tant qu'il est professeur principal.
    $this->putJson(URL_ENSEIGNANTS."/{$prof['id']}", ['statut' => 'inactif'])->assertConflict()
        ->assertExactJson(['message' => 'Impossible de désactiver cet enseignant : professeur principal de la 4e A. Confiez-les d\'abord à un autre enseignant.']);

    $this->putJson("/api/v1/etoiles/classes/{$classe['id']}", ['professeur_principal_id' => null])
        ->assertOk()->assertJsonPath('data.professeur_principal', null);
});

it('refuse une deuxième classe principale la même année', function () {
    $prof = creerEnseignant();
    [$quatrieme] = classeAvecMatiere('4e A', '4e');
    [$troisieme] = classeAvecMatiere('3e B', '3e');
    $this->putJson("/api/v1/etoiles/classes/{$quatrieme['id']}", ['professeur_principal_id' => $prof['id']])->assertOk();

    $this->putJson("/api/v1/etoiles/classes/{$troisieme['id']}", ['professeur_principal_id' => $prof['id']])
        ->assertJsonValidationErrors(['professeur_principal_id' => 'M. KAMGA Paul est déjà professeur principal de la 4e A en 2026-2027.']);
});

it('refuse un professeur principal désactivé ou d\'une autre école', function () {
    $prof = creerEnseignant();
    $this->putJson(URL_ENSEIGNANTS."/{$prof['id']}", ['statut' => 'inactif'])->assertOk();
    [$classe] = classeAvecMatiere('4e A', '4e');

    $this->putJson("/api/v1/etoiles/classes/{$classe['id']}", ['professeur_principal_id' => $prof['id']])
        ->assertJsonValidationErrors(['professeur_principal_id' => 'M. KAMGA Paul : enseignant désactivé. Choisissez un enseignant actif.']);

    nouvelleDemande();
    Sanctum::actingAs(membreDe($this->lundi, 'administrateur'));
    $profLundi = $this->postJson('/api/v1/lundi/enseignants', kamga())->assertCreated()->json('data');
    nouvelleDemande();
    Sanctum::actingAs($this->admin);
    $this->putJson("/api/v1/etoiles/classes/{$classe['id']}", ['professeur_principal_id' => $profLundi['id']])
        ->assertJsonValidationErrors(['professeur_principal_id' => 'Cet enseignant n\'existe pas dans votre école.']);
});

// ─── Garde-fous de la base (même si le code oubliait une règle) ───────────

it('la base refuse deux enseignants en cours sur la même matière', function () {
    $kamga = creerEnseignant();
    $abena = creerEnseignant(['nom' => 'ABENA', 'telephone' => '699111222', 'email' => null]);
    [, $math] = classeAvecMatiere('4e A', '4e');
    $ligne = ['etablissement_id' => $this->etoiles->id, 'matiere_id' => $math['id'], 'date_debut' => '2026-09-14'];

    DB::table('professeur_matieres')->insert($ligne + ['professeur_id' => $kamga['id']]);
    expect(fn () => DB::table('professeur_matieres')->insert($ligne + ['professeur_id' => $abena['id']]))->toThrow(QueryException::class);
});

it('la base refuse une fin avant le début, et des heures hors de 1 à 40', function () {
    $prof = creerEnseignant();
    [, $math] = classeAvecMatiere('4e A', '4e');

    expect(fn () => DB::table('professeur_matieres')->insert([
        'etablissement_id' => $this->etoiles->id, 'professeur_id' => $prof['id'], 'matiere_id' => $math['id'],
        'date_debut' => '2026-09-14', 'date_fin' => '2026-09-13',
    ]))->toThrow(QueryException::class)
        ->and(fn () => DB::table('professeurs')->where('id', $prof['id'])->update(['heures_par_semaine' => 41]))->toThrow(QueryException::class)
        ->and(fn () => DB::table('professeurs')->where('id', $prof['id'])->update(['civilite' => 'Dr']))->toThrow(QueryException::class);
});

it('la base refuse un enseignant, une matière ou un professeur principal d\'une autre école', function () {
    $prof = creerEnseignant();
    [$classe, $math] = classeAvecMatiere('4e A', '4e');
    nouvelleDemande();
    Sanctum::actingAs(membreDe($this->lundi, 'administrateur'));
    $profLundi = $this->postJson('/api/v1/lundi/enseignants', kamga())->assertCreated()->json('data');

    expect(fn () => DB::table('professeur_matieres')->insert([
        'etablissement_id' => $this->etoiles->id, 'professeur_id' => $profLundi['id'], 'matiere_id' => $math['id'], 'date_debut' => '2026-09-14',
    ]))->toThrow(QueryException::class)
        ->and(fn () => DB::table('classes')->where('id', $classe['id'])->update(['professeur_principal_id' => $profLundi['id']]))->toThrow(QueryException::class)
        ->and(fn () => DB::table('professeurs')->where('id', $prof['id'])->update(['utilisateur_id' => Utilisateur::where('etablissement_id', $this->lundi->id)->value('id')]))
        ->toThrow(QueryException::class);
});
