<?php

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Eleves\Modeles\Eleve;
use App\Domaines\Eleves\Modeles\Tuteur;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\Sanctum;

/*
 * Étape 2a — élèves, parents et tuteurs (décisions 022 à 025, 066 et 070).
 * Exemple : Marie NGONO entre au Collège Les Étoiles ; sa mère, Mme NGONO
 * Pauline, est son tuteur principal. Son petit frère arrive ensuite avec le
 * même téléphone de maman. Numéros inventés.
 */

const URL_ELEVES = '/api/v1/etoiles/eleves';

beforeEach(function () {
    preparerCatalogue();
    $this->travelTo('2026-09-14 10:00:00');
    $this->etoiles = creerEcole(['nom' => 'Collège Les Étoiles', 'slug' => 'etoiles', 'code' => 'CBE', 'type' => 'secondaire_general', 'sous_systeme' => 'francophone']);
    $this->lundi = creerEcole(['nom' => 'Lycée du Lundi', 'slug' => 'lundi', 'code' => 'LDL', 'type' => 'secondaire_general', 'sous_systeme' => 'francophone']);
    $this->admin = membreDe($this->etoiles, 'administrateur');
    enTantQueEl($this->admin);
});

function enTantQueEl(Utilisateur $u): void
{
    Sanctum::actingAs($u);
    nouvelleDemande();
}

function donnerDroitEl(Utilisateur $u, int $ecoleId, string $code): void
{
    DB::table('utilisateur_permissions')->insert([
        'etablissement_id' => $ecoleId, 'utilisateur_id' => $u->id,
        'permission_id' => DB::table('permissions')->where('code', $code)->value('id'),
    ]);
}

/** @param  array<string, mixed>  $fiche */
function eleveEl(array $fiche = [], ?array $parents = null): TestResponse
{
    return test()->postJson(URL_ELEVES, [
        'nom' => 'Ngono', 'prenom' => 'Marie', 'sexe' => 'F', 'date_naissance' => '2013-03-12', 'lieu_naissance' => 'Yaoundé',
        ...$fiche,
        'tuteurs' => $parents ?? [parentEl()],
    ]);
}

/** @return array<string, mixed> */
function parentEl(array $donnees = []): array
{
    return ['nom' => 'NGONO', 'prenom' => 'Pauline', 'telephone' => '677123456', 'lien' => 'mere', ...$donnees];
}

// ─── Ajouter un élève ─────────────────────────────────────────────────────

it('inscrit Marie NGONO avec sa mère comme tuteur principal, et fabrique le matricule CBE26-0001', function () {
    $reponse = eleveEl()->assertCreated();

    expect($reponse->json('data'))->toMatchArray([
        'matricule' => 'CBE26-0001', 'nom' => 'NGONO', 'prenom' => 'Marie', 'sexe' => 'F',
        'date_naissance' => '2013-03-12', 'lieu_naissance' => 'Yaoundé', 'statut' => 'actif',
    ]);
    expect($reponse->json('data.tuteurs'))->toHaveCount(1)
        ->and($reponse->json('data.tuteurs.0'))->toMatchArray([
            'nom' => 'NGONO', 'prenom' => 'Pauline', 'telephone' => '+237677123456',
            'lien' => 'mere', 'est_principal' => true, 'acces_espace_parent' => true,
        ])
        ->and($reponse->json('parents_repris'))->toBe([]);

    eleveEl(['prenom' => 'Jean', 'sexe' => 'M', 'date_naissance' => '2015-06-01'], [parentEl(['telephone' => '699111222', 'nom' => 'ATANGANA', 'lien' => 'pere'])])
        ->assertCreated()->assertJsonPath('data.matricule', 'CBE26-0002');
});

it('reprend la fiche de la maman quand son téléphone est déjà connu, sans écraser ce qu\'elle contenait', function () {
    $marie = eleveEl([], [parentEl(['profession' => null])])->assertCreated();

    $paul = eleveEl(['prenom' => 'Paul', 'sexe' => 'M', 'date_naissance' => '2015-01-20'], [
        parentEl(['nom' => 'Ngono épouse Abena', 'telephone' => '+237 6 77 12 34 56', 'profession' => 'Commerçante']),
    ])->assertCreated();

    $maman = $marie->json('data.tuteurs.0.id');
    expect($paul->json('parents_repris'))->toBe([$maman])
        ->and($paul->json('data.tuteurs.0.id'))->toBe($maman)
        ->and(Tuteur::withoutGlobalScopes()->count())->toBe(1);

    $fiche = Tuteur::withoutGlobalScopes()->find($maman);
    expect($fiche->nom)->toBe('NGONO')                // déjà rempli : gardé
        ->and($fiche->profession)->toBe('Commerçante'); // manquait : complété
});

it('refuse une deuxième fiche pour le même élève, même écrit autrement', function () {
    eleveEl()->assertCreated();

    eleveEl(['nom' => 'NGONO', 'prenom' => 'marie'])->assertConflict()
        ->assertExactJson(['message' => 'Cet élève a déjà une fiche : NGONO Marie, né(e) le 12/03/2013, matricule CBE26-0001.']);

    // Même nom, autre date de naissance : une autre personne.
    eleveEl(['date_naissance' => '2014-03-12'])->assertCreated();
    expect(Eleve::withoutGlobalScopes()->count())->toBe(2);
});

it('garde le matricule donné par l\'école, refuse un matricule déjà pris et ne redonne jamais celui d\'un élève supprimé', function () {
    eleveEl(['matricule' => 'ets-2019/045'])->assertCreated()->assertJsonPath('data.matricule', 'ETS-2019/045');
    eleveEl(['prenom' => 'Jeanne', 'matricule' => 'ETS-2019/045'])
        ->assertJsonValidationErrors(['matricule' => 'Ce matricule est déjà utilisé dans l\'école.']);

    $premier = eleveEl(['prenom' => 'Luc', 'sexe' => 'M'])->assertCreated();
    expect($premier->json('data.matricule'))->toBe('CBE26-0001');
    Eleve::withoutGlobalScopes()->find($premier->json('data.id'))->delete();

    eleveEl(['prenom' => 'Léa'])->assertCreated()->assertJsonPath('data.matricule', 'CBE26-0002');
});

it('refuse un élève mal rempli, avec des messages clairs', function () {
    eleveEl(['sexe' => 'X'])->assertJsonValidationErrors(['sexe' => 'Sexe : M ou F.']);
    eleveEl(['date_naissance' => '2030-01-01'])->assertJsonValidationErrors(['date_naissance' => 'La date de naissance doit être passée.']);
    eleveEl(['date_naissance' => '12/03/2013'])->assertJsonValidationErrors(['date_naissance']);
    eleveEl([], [])->assertJsonValidationErrors(['tuteurs' => 'Donnez au moins un parent ou tuteur.']);
    eleveEl([], [parentEl(['telephone' => '12345'])])->assertJsonValidationErrors(['tuteurs.0.telephone']);
    eleveEl([], [parentEl(['lien' => 'cousin'])])->assertJsonValidationErrors(['tuteurs.0.lien']);
    eleveEl([], [parentEl(['telephone' => null])])->assertJsonValidationErrors(['tuteurs.0.telephone' => 'Téléphone du parent obligatoire.']);
    eleveEl(['statut' => 'exclu'])->assertJsonValidationErrors(['statut']);

    expect(Eleve::withoutGlobalScopes()->count())->toBe(0)
        ->and(Tuteur::withoutGlobalScopes()->count())->toBe(0);
});

it('refuse deux tuteurs principaux, ou le même parent donné deux fois, sans rien enregistrer', function () {
    eleveEl([], [parentEl(['est_principal' => true]), parentEl(['prenom' => 'Jacques', 'telephone' => '699111222', 'lien' => 'pere', 'est_principal' => true])])
        ->assertJsonValidationErrors(['tuteurs' => 'Un seul tuteur principal par élève.']);
    eleveEl([], [parentEl(), parentEl(['lien' => 'tutrice', 'telephone' => '6 77 12 34 56'])])
        ->assertJsonValidationErrors(['tuteurs.1.telephone']);

    expect(Eleve::withoutGlobalScopes()->count())->toBe(0)
        ->and(Tuteur::withoutGlobalScopes()->count())->toBe(0);
});

it('choisit le parent coché comme principal, sinon le premier de la liste', function () {
    $papa = parentEl(['prenom' => 'Jacques', 'telephone' => '699111222', 'lien' => 'pere']);

    $reponse = eleveEl([], [parentEl(), [...$papa, 'est_principal' => true]])->assertCreated();
    expect($reponse->json('data.tuteur_principal.prenom'))->toBe('Jacques')
        ->and(collect($reponse->json('data.tuteurs'))->where('est_principal', true))->toHaveCount(1);

    eleveEl(['prenom' => 'Paul', 'sexe' => 'M'], [parentEl(), $papa])->assertCreated()
        ->assertJsonPath('data.tuteur_principal.prenom', 'Pauline');
});

// ─── Les parents d'un élève ───────────────────────────────────────────────

it('ajoute le papa comme nouveau tuteur principal : la maman ne l\'est plus', function () {
    $marie = eleveEl()->assertCreated()->json('data');

    $reponse = $this->postJson(URL_ELEVES."/{$marie['id']}/tuteurs", parentEl(['prenom' => 'Jacques', 'telephone' => '699111222', 'lien' => 'pere', 'est_principal' => true]))
        ->assertCreated();

    expect($reponse->json('data.tuteur_principal.prenom'))->toBe('Jacques')
        ->and(collect($reponse->json('data.tuteurs'))->where('est_principal', true))->toHaveCount(1)
        ->and($reponse->json('parent_repris'))->toBeFalse();

    // Le même parent une deuxième fois : refusé.
    $this->postJson(URL_ELEVES."/{$marie['id']}/tuteurs", parentEl(['lien' => 'tutrice']))
        ->assertJsonValidationErrors(['telephone' => 'NGONO Pauline est déjà un parent de cet élève.']);
});

it('ne retire ni le seul parent ni le tuteur principal, mais retire un autre parent', function () {
    $marie = eleveEl()->assertCreated()->json('data');
    $maman = $marie['tuteurs'][0]['id'];

    $this->deleteJson(URL_ELEVES."/{$marie['id']}/tuteurs/{$maman}")->assertConflict()
        ->assertExactJson(['message' => 'NGONO Pauline est le seul parent de NGONO Marie : ajoutez d\'abord un autre parent.']);

    $oncle = $this->postJson(URL_ELEVES."/{$marie['id']}/tuteurs", parentEl(['nom' => 'ESSOMBA', 'prenom' => 'Luc', 'telephone' => '655000111', 'lien' => 'oncle']))
        ->assertCreated()->json('data.tuteurs.1.id');

    $this->deleteJson(URL_ELEVES."/{$marie['id']}/tuteurs/{$maman}")->assertConflict()
        ->assertExactJson(['message' => 'NGONO Pauline est le tuteur principal de NGONO Marie : choisissez d\'abord un autre parent comme principal.']);
    $this->putJson(URL_ELEVES."/{$marie['id']}/tuteurs/{$maman}", ['est_principal' => false])->assertConflict();

    $this->deleteJson(URL_ELEVES."/{$marie['id']}/tuteurs/{$oncle}")->assertNoContent();
    // La fiche de l'oncle reste dans l'école : seul le lien avec Marie disparaît.
    expect(Tuteur::withoutGlobalScopes()->find($oncle))->not->toBeNull();
});

it('passe le tuteur principal de la maman au papa et coupe l\'accès d\'un parent à l\'espace parent', function () {
    $marie = eleveEl([], [parentEl(), parentEl(['prenom' => 'Jacques', 'telephone' => '699111222', 'lien' => 'pere'])])->assertCreated()->json('data');
    $papa = collect($marie['tuteurs'])->firstWhere('prenom', 'Jacques')['id'];

    $reponse = $this->putJson(URL_ELEVES."/{$marie['id']}/tuteurs/{$papa}", ['est_principal' => true, 'acces_espace_parent' => false])->assertOk();

    expect($reponse->json('data.tuteur_principal'))->toMatchArray(['prenom' => 'Jacques', 'est_principal' => true, 'acces_espace_parent' => false])
        ->and(collect($reponse->json('data.tuteurs'))->where('est_principal', true))->toHaveCount(1);
});

it('garantit dans la base un seul tuteur principal par élève', function () {
    $marie = eleveEl()->assertCreated()->json('data');
    $papa = DB::table('tuteurs')->insertGetId([
        'etablissement_id' => $this->etoiles->id, 'nom' => 'NGONO', 'telephone' => '+237699111222',
    ]);

    expect(fn () => DB::table('eleve_tuteurs')->insert([
        'etablissement_id' => $this->etoiles->id, 'eleve_id' => $marie['id'], 'tuteur_id' => $papa,
        'lien' => 'pere', 'est_principal' => true, 'acces_espace_parent' => true,
    ]))->toThrow(QueryException::class);
});

// ─── Fiche de l'élève ─────────────────────────────────────────────────────

it('chiffre les informations médicales dans la base et ne les montre que sur la fiche', function () {
    $marie = eleveEl(['informations_medicales' => 'Asthme : ventoline dans le sac.'])->assertCreated()->json('data');

    $brut = DB::table('eleves')->where('id', $marie['id'])->value('informations_medicales');
    expect($brut)->not->toContain('Asthme')
        ->and($marie['informations_medicales'])->toBe('Asthme : ventoline dans le sac.');

    $this->getJson(URL_ELEVES."/{$marie['id']}")->assertOk()->assertJsonPath('data.informations_medicales', 'Asthme : ventoline dans le sac.');
    expect($this->getJson(URL_ELEVES)->assertOk()->json('data.0'))->not->toHaveKey('informations_medicales');
});

it('modifie la fiche, mais refuse de la rendre identique à celle d\'un autre élève', function () {
    $marie = eleveEl()->assertCreated()->json('data');
    $jeanne = eleveEl(['prenom' => 'Jeanne'])->assertCreated()->json('data');

    $this->putJson(URL_ELEVES."/{$marie['id']}", ['lieu_naissance' => 'Douala', 'adresse' => 'Biyem-Assi'])->assertOk()
        ->assertJsonPath('data.lieu_naissance', 'Douala')->assertJsonPath('data.adresse', 'Biyem-Assi');

    $this->putJson(URL_ELEVES."/{$jeanne['id']}", ['prenom' => 'Marie'])->assertConflict();
    $this->putJson(URL_ELEVES."/{$marie['id']}", ['statut' => 'exclu'])->assertJsonValidationErrors(['statut']);
    $this->putJson(URL_ELEVES."/{$marie['id']}", ['matricule' => 'CBE26-0002'])
        ->assertJsonValidationErrors(['matricule' => 'Ce matricule est déjà utilisé dans l\'école.']);
});

it('liste les élèves par ordre alphabétique, cherche par nom ou matricule et pagine', function () {
    eleveEl(['nom' => 'Zang', 'prenom' => 'Eric', 'sexe' => 'M'])->assertCreated();
    eleveEl(['nom' => 'Abena', 'prenom' => 'Sophie'], [parentEl(['telephone' => '699111222'])])->assertCreated();
    eleveEl()->assertCreated();

    $liste = $this->getJson(URL_ELEVES)->assertOk();
    expect(collect($liste->json('data'))->pluck('nom')->all())->toBe(['ABENA', 'NGONO', 'ZANG'])
        ->and($liste->json('meta'))->toBe(['total' => 3, 'page' => 1, 'par_page' => 50])
        ->and($liste->json('data.1.tuteur_principal.telephone'))->toBe('+237677123456');

    expect($this->getJson(URL_ELEVES.'?recherche=ngo')->json('data'))->toHaveCount(1);
    expect($this->getJson(URL_ELEVES.'?recherche=CBE26-0003')->json('data.0.nom'))->toBe('NGONO');
    expect($this->getJson(URL_ELEVES.'?par_page=2&page=2')->json('data'))->toHaveCount(1);
    $this->getJson(URL_ELEVES.'?recherche=%25')->assertOk()->assertJsonCount(0, 'data');
});

// ─── Page « Parents et tuteurs » ──────────────────────────────────────────

it('montre la maman avec ses deux enfants, la retrouve par son numéro et modifie sa fiche', function () {
    $marie = eleveEl()->assertCreated()->json('data');
    eleveEl(['prenom' => 'Paul', 'sexe' => 'M', 'date_naissance' => '2015-01-20'])->assertCreated();
    $maman = $marie['tuteurs'][0]['id'];

    $fiche = $this->getJson("/api/v1/etoiles/tuteurs/{$maman}")->assertOk()->json('data');
    expect(collect($fiche['enfants'])->pluck('prenom')->all())->toBe(['Marie', 'Paul'])
        ->and($fiche['a_un_compte'])->toBeFalse();

    expect($this->getJson('/api/v1/etoiles/tuteurs?recherche=77 12 34')->json('data.0.id'))->toBe($maman);

    $this->putJson("/api/v1/etoiles/tuteurs/{$maman}", ['profession' => 'Infirmière', 'telephone_secondaire' => '655 00 01 11'])->assertOk()
        ->assertJsonPath('data.profession', 'Infirmière')->assertJsonPath('data.telephone_secondaire', '+237655000111');
});

it('refuse de donner à un parent le téléphone d\'un autre parent de l\'école', function () {
    eleveEl()->assertCreated();
    $papa = eleveEl(['prenom' => 'Jean', 'sexe' => 'M'], [parentEl(['prenom' => 'Jacques', 'telephone' => '699111222', 'lien' => 'pere'])])
        ->assertCreated()->json('data.tuteurs.0.id');

    $this->putJson("/api/v1/etoiles/tuteurs/{$papa}", ['telephone' => '6 77 12 34 56'])
        ->assertJsonValidationErrors(['telephone' => 'Ce téléphone est déjà celui d\'un autre parent de l\'école.']);
    $this->putJson("/api/v1/etoiles/tuteurs/{$papa}", ['telephone' => null])->assertJsonValidationErrors(['telephone']);
});

it('rattache la fiche du parent au compte qui a déjà ce numéro dans l\'école (un enseignant qui est aussi parent)', function () {
    $prof = membreDe($this->etoiles, 'professeur', ['telephone' => '+237677123456']);
    // Le même numéro dans une autre école ne compte pas.
    nouvelleDemande();
    membreDe($this->lundi, 'parent', ['telephone' => '+237699111222']);
    enTantQueEl($this->admin);

    $maman = eleveEl()->assertCreated()->json('data.tuteurs.0.id');
    $papa = eleveEl(['prenom' => 'Jean', 'sexe' => 'M'], [parentEl(['prenom' => 'Jacques', 'telephone' => '699111222', 'lien' => 'pere'])])
        ->assertCreated()->json('data.tuteurs.0.id');

    expect(Tuteur::withoutGlobalScopes()->find($maman)->utilisateur_id)->toBe($prof->id)
        ->and(Tuteur::withoutGlobalScopes()->find($papa)->utilisateur_id)->toBeNull();
});

it('lot 11 : une secrétaire sans le droit « parents » ne se rattache pas comme parent d\'un élève', function () {
    $secretaire = membreDe($this->etoiles, 'secretaire', ['telephone' => '+237655000111']);
    donnerDroitEl($secretaire, $this->etoiles->id, 'eleves');
    enTantQueEl($secretaire->fresh());

    $fiche = eleveEl([], [parentEl(['prenom' => 'Piège', 'telephone' => '655000111', 'lien' => 'mere'])])
        ->assertCreated()->json('data.tuteurs.0.id');

    expect(Tuteur::withoutGlobalScopes()->find($fiche)->utilisateur_id)->toBeNull();
});

it('lot 11 : supprimer un élève et voir les anciennes années demandent leurs propres droits', function () {
    $marie = eleveEl()->assertCreated()->json('data.id');
    $secretaire = membreDe($this->etoiles, 'secretaire');
    donnerDroitEl($secretaire, $this->etoiles->id, 'eleves');
    enTantQueEl($secretaire->fresh());

    $this->deleteJson("/api/v1/etoiles/eleves/{$marie}", ['motif' => 'Essai de suppression'])->assertForbidden();
    $this->getJson('/api/v1/etoiles/anciennes-annees')->assertForbidden();

    donnerDroitEl($secretaire, $this->etoiles->id, 'archives');
    enTantQueEl($secretaire->fresh());
    $this->getJson('/api/v1/etoiles/anciennes-annees')->assertOk();
});

// ─── Droits et séparation des écoles ──────────────────────────────────────

it('réserve les élèves au droit « eleves » et les parents au droit « parents »', function () {
    $marie = eleveEl()->assertCreated()->json('data');
    $secretaire = membreDe($this->etoiles, 'secretaire');
    enTantQueEl($secretaire);

    $this->getJson(URL_ELEVES)->assertForbidden();
    eleveEl(['prenom' => 'Jeanne'])->assertForbidden();
    $this->getJson("/api/v1/etoiles/tuteurs/{$marie['tuteurs'][0]['id']}")->assertForbidden();

    donnerDroitEl($secretaire, $this->etoiles->id, 'eleves');
    enTantQueEl($secretaire->fresh());
    $this->getJson(URL_ELEVES)->assertOk();
    eleveEl(['prenom' => 'Jeanne'])->assertCreated();
    $this->getJson('/api/v1/etoiles/tuteurs')->assertForbidden();

    $prof = membreDe($this->etoiles, 'professeur');
    enTantQueEl($prof);
    $this->getJson(URL_ELEVES)->assertForbidden();
});

it('ne montre jamais un élève ou un parent à une autre école, et refuse un parent d\'une autre école', function () {
    $marie = eleveEl()->assertCreated()->json('data');
    $maman = $marie['tuteurs'][0]['id'];

    nouvelleDemande();
    enTantQueEl(membreDe($this->lundi, 'administrateur'));
    $this->getJson("/api/v1/lundi/eleves/{$marie['id']}")->assertNotFound();
    $this->getJson("/api/v1/lundi/tuteurs/{$maman}")->assertNotFound();
    $this->getJson('/api/v1/lundi/eleves')->assertOk()->assertJsonCount(0, 'data');

    // Lundi inscrit un élève en donnant l'identifiant de la maman des Étoiles : refusé.
    $this->postJson('/api/v1/lundi/eleves', [
        'nom' => 'Owona', 'prenom' => 'Eric', 'sexe' => 'M', 'date_naissance' => '2012-05-05',
        'tuteurs' => [['tuteur_id' => $maman, 'lien' => 'mere']],
    ])->assertJsonValidationErrors(['tuteurs.0.tuteur_id' => 'Ce parent n\'existe pas dans votre école.']);

    // Le même numéro de maman à Lundi : une autre fiche, dans l'autre école ; matricule de Lundi.
    $this->postJson('/api/v1/lundi/eleves', [
        'nom' => 'Owona', 'prenom' => 'Eric', 'sexe' => 'M', 'date_naissance' => '2012-05-05',
        'tuteurs' => [parentEl()],
    ])->assertCreated()->assertJsonPath('data.matricule', 'LDL26-0001')->assertJsonPath('parents_repris', []);

    expect(Tuteur::withoutGlobalScopes()->where('telephone', '+237677123456')->count())->toBe(2);
});

it('refuse dans la base un lien entre un élève et un parent de deux écoles différentes', function () {
    $marie = eleveEl()->assertCreated()->json('data');
    $autre = DB::table('tuteurs')->insertGetId([
        'etablissement_id' => $this->lundi->id, 'nom' => 'OWONA', 'telephone' => '+237699111222',
    ]);

    expect(fn () => DB::table('eleve_tuteurs')->insert([
        'etablissement_id' => $this->etoiles->id, 'eleve_id' => $marie['id'], 'tuteur_id' => $autre,
        'lien' => 'pere', 'est_principal' => false, 'acces_espace_parent' => true,
    ]))->toThrow(QueryException::class);
});
