<?php

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Eleves\Modeles\Eleve;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\Structure\Actions\CreerAnneeScolaire;
use App\Domaines\Structure\Modeles\Niveau;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\Sanctum;

/*
 * Étape 2b — inscriptions et réinscriptions (décisions 066, 070 et 071).
 * Exemple : en 2025-2026, Marie NGONO est en 6e A au Collège Les Étoiles ;
 * pour 2026-2027 (en préparation), la secrétaire la réinscrit en 5e A.
 * Numéros inventés.
 */

const URL_INSCRIPTIONS = '/api/v1/etoiles/inscriptions';

beforeEach(function () {
    preparerCatalogue();
    $this->travelTo('2026-05-04 10:00:00');
    $this->etoiles = creerEcole(['nom' => 'Collège Les Étoiles', 'slug' => 'etoiles', 'code' => 'CBE', 'type' => 'secondaire_general', 'sous_systeme' => 'francophone']);
    $this->lundi = creerEcole(['nom' => 'Lycée du Lundi', 'slug' => 'lundi', 'code' => 'LDL', 'type' => 'secondaire_general', 'sous_systeme' => 'francophone']);

    [$this->an1, $this->an2] = ecole()->dans($this->etoiles->id, fn () => [
        app(CreerAnneeScolaire::class)->executer('2025-2026', sequencesIns(2025)),
        app(CreerAnneeScolaire::class)->executer('2026-2027', sequencesIns(2026)),
    ]);

    $this->admin = membreDe($this->etoiles, 'administrateur', ['nom' => 'ESSOMBA', 'prenom' => 'Claire']);
    enTantQueIns($this->admin);
    $this->sixiemeA = classeIns($this->an1->id, '6e A', '6e', 50);
    $this->sixiemeB = classeIns($this->an1->id, '6e B', '6e', 2);
    $this->cinquiemeA = classeIns($this->an2->id, '5e A', '5e', 50);
});

/** Six séquences d'une année qui commence en septembre $debut. */
function sequencesIns(int $debut): array
{
    $fin = $debut + 1;

    return [
        ['debut' => "{$debut}-09-08", 'fin' => "{$debut}-10-16"], ['debut' => "{$debut}-10-19", 'fin' => "{$debut}-12-11"],
        ['debut' => "{$fin}-01-05", 'fin' => "{$fin}-02-12"], ['debut' => "{$fin}-02-15", 'fin' => "{$fin}-03-26"],
        ['debut' => "{$fin}-04-12", 'fin' => "{$fin}-05-14"], ['debut' => "{$fin}-05-17", 'fin' => "{$fin}-06-18"],
    ];
}

function enTantQueIns(Utilisateur $u): void
{
    Sanctum::actingAs($u);
    nouvelleDemande();
}

function classeIns(int $anneeId, string $nom, string $niveau, int $capacite): array
{
    $niveauId = Niveau::where(['libelle' => $niveau, 'sous_systeme' => 'francophone', 'enseignement' => 'secondaire_general'])->value('id');

    return test()->postJson('/api/v1/etoiles/classes', [
        'annee_scolaire_id' => $anneeId, 'niveau_id' => $niveauId, 'nom' => $nom, 'capacite' => $capacite,
    ])->assertCreated()->json('data');
}

/** @return array<string, mixed> */
function ficheIns(array $fiche = []): array
{
    return [
        'nom' => 'Ngono', 'prenom' => 'Marie', 'sexe' => 'F', 'date_naissance' => '2014-03-12',
        'tuteurs' => [['nom' => 'NGONO', 'prenom' => 'Pauline', 'telephone' => '677123456', 'lien' => 'mere']],
        ...$fiche,
    ];
}

/** Nouvelle inscription : un nouvel élève et sa classe. */
function inscrireNouvelIns(array $classe, array $fiche = [], array $autres = []): TestResponse
{
    return test()->postJson(URL_INSCRIPTIONS, [
        'annee_scolaire_id' => $classe['annee_scolaire_id'], 'classe_id' => $classe['id'], 'eleve' => ficheIns($fiche), ...$autres,
    ]);
}

/** Réinscription : un élève déjà connu. */
function reinscrireIns(int $eleveId, array $classe, array $autres = []): TestResponse
{
    return test()->postJson(URL_INSCRIPTIONS, [
        'annee_scolaire_id' => $classe['annee_scolaire_id'], 'classe_id' => $classe['id'], 'eleve_id' => $eleveId, ...$autres,
    ]);
}

// ─── Nouvelle inscription ─────────────────────────────────────────────────

it('inscrit Marie NGONO, nouvelle élève, en 6e A pour 2025-2026', function () {
    $reponse = inscrireNouvelIns($this->sixiemeA)->assertCreated();

    expect($reponse->json('data'))->toMatchArray([
        'annee' => ['id' => $this->an1->id, 'libelle' => '2025-2026'],
        'classe' => ['id' => $this->sixiemeA['id'], 'nom' => '6e A'],
        'statut_eleve' => 'nouveau', 'statut' => 'active',
        'date_inscription' => '2026-05-04', 'inscrit_par' => 'Claire ESSOMBA',
    ])->and($reponse->json('data.eleve'))->toMatchArray(['matricule' => 'CBE26-0001', 'nom' => 'NGONO', 'prenom' => 'Marie']);

    $fiche = $this->getJson('/api/v1/etoiles/eleves/'.$reponse->json('data.eleve.id'))->assertOk()->json('data');
    expect($fiche['classe_actuelle'])->toBe(['id' => $this->sixiemeA['id'], 'nom' => '6e A'])
        ->and($fiche['scolarite'])->toBe([['annee' => '2025-2026', 'classe' => '6e A', 'statut_eleve' => 'nouveau', 'statut' => 'active', 'decision_fin_annee' => null, 'date_sortie' => null, 'motif_sortie' => null, 'changements' => []]])
        ->and($fiche['tuteurs'][0]['telephone'])->toBe('+237677123456');

    $classes = $this->getJson('/api/v1/etoiles/classes?annee='.$this->an1->id)->assertOk()->json('data');
    expect(collect($classes)->firstWhere('nom', '6e A')['effectif'])->toBe(1);
});

it('prend le préfixe de matricule choisi dans les paramètres de l\'école', function () {
    $this->putJson('/api/v1/etoiles/parametres', ['prefixe_matricule' => 'ETO'])->assertOk();

    inscrireNouvelIns($this->sixiemeA)->assertCreated()->assertJsonPath('data.eleve.matricule', 'ETO26-0001');
});

it('reprend la maman déjà connue quand son deuxième enfant s\'inscrit', function () {
    $marie = inscrireNouvelIns($this->sixiemeA)->assertCreated();
    $paul = inscrireNouvelIns($this->sixiemeA, ['prenom' => 'Paul', 'sexe' => 'M', 'date_naissance' => '2014-11-02'])->assertCreated();

    $maman = $this->getJson('/api/v1/etoiles/eleves/'.$marie->json('data.eleve.id'))->json('data.tuteurs.0.id');
    expect($paul->json('parents_repris'))->toBe([$maman]);
});

it('refuse une nouvelle inscription mal remplie et montre les erreurs sous les champs de la fiche', function () {
    inscrireNouvelIns($this->sixiemeA, ['sexe' => 'X'])->assertJsonValidationErrors(['eleve.sexe' => 'Sexe : M ou F.']);
    inscrireNouvelIns($this->sixiemeA, ['tuteurs' => []])->assertJsonValidationErrors(['eleve.tuteurs' => 'Donnez au moins un parent ou tuteur.']);
    inscrireNouvelIns($this->sixiemeA, ['tuteurs' => [['nom' => 'NGONO', 'telephone' => '12', 'lien' => 'mere']]])->assertJsonValidationErrors(['eleve.tuteurs.0.telephone']);
    $this->postJson(URL_INSCRIPTIONS, ['annee_scolaire_id' => $this->an1->id, 'classe_id' => $this->sixiemeA['id']])
        ->assertJsonValidationErrors(['eleve_id' => 'Choisissez un élève déjà connu ou remplissez la fiche du nouvel élève.']);
    inscrireNouvelIns($this->sixiemeA, [], ['eleve_id' => 1])->assertJsonValidationErrors(['eleve_id']);
    inscrireNouvelIns($this->sixiemeA, [], ['date_inscription' => '2026-05-05'])->assertJsonValidationErrors(['date_inscription']);
    // Deux parents principaux : erreur de l'action, rangée sous la fiche.
    inscrireNouvelIns($this->sixiemeA, ['tuteurs' => [
        ['nom' => 'NGONO', 'telephone' => '677123456', 'lien' => 'mere', 'est_principal' => true],
        ['nom' => 'NGONO', 'telephone' => '699111222', 'lien' => 'pere', 'est_principal' => true],
    ]])->assertJsonValidationErrors(['eleve.tuteurs' => 'Un seul tuteur principal par élève.']);

    expect(Eleve::withoutGlobalScopes()->count())->toBe(0)->and(Inscription::withoutGlobalScopes()->count())->toBe(0);
});

it('refuse de créer une deuxième fiche pour un élève déjà connu : il faut le réinscrire', function () {
    inscrireNouvelIns($this->sixiemeA)->assertCreated();

    inscrireNouvelIns($this->cinquiemeA, ['nom' => 'NGONO'])->assertConflict()
        ->assertJsonPath('message', 'Cet élève a déjà une fiche : NGONO Marie, né(e) le 12/03/2014, matricule CBE26-0001.');
});

// ─── Une inscription par élève et par année ───────────────────────────────

it('refuse une deuxième inscription de Marie pour la même année, même dans une autre classe', function () {
    $marie = inscrireNouvelIns($this->sixiemeA)->assertCreated()->json('data.eleve.id');

    reinscrireIns($marie, $this->sixiemeB)->assertConflict()->assertExactJson([
        'message' => 'NGONO Marie est déjà inscrit(e) pour 2025-2026 en 6e A. Une seule inscription par année : pour changer de classe, passez par sa fiche.',
    ]);
    reinscrireIns($marie, $this->sixiemeA)->assertConflict();

    expect(Inscription::withoutGlobalScopes()->count())->toBe(1);
});

it('garantit dans la base une seule inscription par élève et par année', function () {
    $marie = inscrireNouvelIns($this->sixiemeA)->assertCreated()->json('data.eleve.id');

    expect(fn () => DB::table('inscriptions')->insert([
        'etablissement_id' => $this->etoiles->id, 'eleve_id' => $marie, 'annee_scolaire_id' => $this->an1->id,
        'classe_id' => $this->sixiemeB['id'], 'statut_eleve' => 'nouveau', 'statut' => 'active', 'date_inscription' => '2026-05-04',
    ]))->toThrow(QueryException::class);
});

it('garantit dans la base que la classe est bien de l\'année de l\'inscription', function () {
    $marie = inscrireNouvelIns($this->sixiemeA)->assertCreated()->json('data.eleve.id');

    // 5e A est une classe de 2026-2027 : impossible de l'utiliser pour 2025-2026.
    reinscrireIns($marie, [...$this->cinquiemeA, 'annee_scolaire_id' => $this->an1->id])
        ->assertJsonValidationErrors(['classe_id' => 'Cette classe n\'existe pas en 2025-2026.']);

    expect(fn () => DB::table('inscriptions')->insert([
        'etablissement_id' => $this->etoiles->id, 'eleve_id' => $marie, 'annee_scolaire_id' => $this->an2->id,
        'classe_id' => $this->sixiemeA['id'], 'statut_eleve' => 'ancien', 'statut' => 'active', 'date_inscription' => '2026-05-04',
    ]))->toThrow(QueryException::class);
});

// ─── Places dans la classe ────────────────────────────────────────────────

it('refuse un élève de plus quand la 6e B est pleine, sans créer sa fiche', function () {
    inscrireNouvelIns($this->sixiemeB)->assertCreated();
    inscrireNouvelIns($this->sixiemeB, ['prenom' => 'Paul', 'sexe' => 'M'])->assertCreated();

    inscrireNouvelIns($this->sixiemeB, ['prenom' => 'Luc', 'sexe' => 'M'])->assertConflict()->assertExactJson([
        'message' => 'La 6e B est pleine : 2 élèves pour 2 places. Choisissez une autre classe ou augmentez sa capacité.',
    ]);

    expect(Eleve::withoutGlobalScopes()->where('prenom', 'Luc')->exists())->toBeFalse();
});

it('ne laisse pas descendre la capacité d\'une classe sous son nombre d\'élèves', function () {
    inscrireNouvelIns($this->sixiemeB)->assertCreated();
    inscrireNouvelIns($this->sixiemeB, ['prenom' => 'Paul', 'sexe' => 'M'])->assertCreated();
    inscrireNouvelIns($this->sixiemeA, ['prenom' => 'Luc', 'sexe' => 'M'])->assertCreated();

    $this->putJson("/api/v1/etoiles/classes/{$this->sixiemeB['id']}", ['capacite' => 1])->assertConflict()
        ->assertExactJson(['message' => 'La 6e B a déjà 2 élèves : sa capacité ne peut pas descendre à 1.']);
    $this->putJson("/api/v1/etoiles/classes/{$this->sixiemeB['id']}", ['capacite' => 2])->assertOk()->assertJsonPath('data.effectif', 2);
    $this->putJson("/api/v1/etoiles/classes/{$this->sixiemeB['id']}", ['capacite' => 40])->assertOk()->assertJsonPath('data.capacite', 40);
});

// ─── Réinscription pour l'année suivante ──────────────────────────────────

it('réinscrit Marie en 5e A pour 2026-2027 comme ancienne élève, ou redoublante si elle a redoublé', function () {
    $marie = inscrireNouvelIns($this->sixiemeA)->assertCreated()->json('data.eleve.id');
    $paul = inscrireNouvelIns($this->sixiemeA, ['prenom' => 'Paul', 'sexe' => 'M'])->assertCreated()->json('data.eleve.id');
    DB::table('inscriptions')->where('eleve_id', $paul)->update(['decision_fin_annee' => 'redouble']);
    $sixiemeA2 = classeIns($this->an2->id, '6e A', '6e', 50);

    reinscrireIns($marie, $this->cinquiemeA)->assertCreated()
        ->assertJsonPath('data.statut_eleve', 'ancien')->assertJsonPath('data.annee.libelle', '2026-2027');
    reinscrireIns($paul, $sixiemeA2)->assertCreated()->assertJsonPath('data.statut_eleve', 'redoublant');

    $scolarite = $this->getJson("/api/v1/etoiles/eleves/{$marie}")->json('data.scolarite');
    expect(collect($scolarite)->pluck('annee')->all())->toBe(['2026-2027', '2025-2026']);
});

it('ne laisse pas inventer le passé d\'un élève : nouveau ou ancien vient de son historique', function () {
    $marie = inscrireNouvelIns($this->sixiemeA)->assertCreated()->json('data.eleve.id');

    reinscrireIns($marie, $this->cinquiemeA, ['statut_eleve' => 'nouveau'])
        ->assertJsonValidationErrors(['statut_eleve' => 'NGONO Marie était déjà inscrit(e) en 2025-2026 : ancien élève ou redoublant.']);
    inscrireNouvelIns($this->cinquiemeA, ['prenom' => 'Jeanne'], ['statut_eleve' => 'ancien'])
        ->assertJsonValidationErrors(['statut_eleve' => 'NGONO Jeanne n\'a jamais été inscrit(e) dans l\'école avant 2026-2027 : c\'est un nouvel élève.']);
    // La secrétaire peut corriger ancien → redoublant.
    reinscrireIns($marie, $this->cinquiemeA, ['statut_eleve' => 'redoublant'])->assertCreated()->assertJsonPath('data.statut_eleve', 'redoublant');
});

it('liste les élèves à réinscrire et garde ceux déjà réinscrits à la fin, avec leur nouvelle classe', function () {
    $marie = inscrireNouvelIns($this->sixiemeA)->assertCreated()->json('data.eleve.id');
    inscrireNouvelIns($this->sixiemeA, ['nom' => 'Tchana', 'prenom' => 'Sophie'])->assertCreated();
    $exclu = inscrireNouvelIns($this->sixiemeB, ['nom' => 'Zang', 'prenom' => 'Eric', 'sexe' => 'M'])->assertCreated()->json('data.eleve.id');
    DB::table('inscriptions')->where('eleve_id', $exclu)->update(['decision_fin_annee' => 'exclu']);

    reinscrireIns($marie, $this->cinquiemeA)->assertCreated();

    $reponse = $this->getJson(URL_INSCRIPTIONS.'/a-reinscrire?annee_scolaire_id='.$this->an2->id)->assertOk();
    expect($reponse->json('annee_precedente'))->toBe('2025-2026')
        ->and(collect($reponse->json('data'))->map(fn ($l) => [$l['eleve']['prenom'], $l['deja_reinscrit'], $l['nouvelle_classe']['nom'] ?? null])->all())
        ->toBe([['Sophie', false, null], ['Marie', true, '5e A']]);

    // Pour la première année de l'école, personne à réinscrire.
    $this->getJson(URL_INSCRIPTIONS.'/a-reinscrire?annee_scolaire_id='.$this->an1->id)->assertOk()->assertJsonPath('annee_precedente', null);
});

it('refuse d\'inscrire dans une année archivée ou de réinscrire un élève exclu, et réactive un ancien élève qui revient', function () {
    $marie = inscrireNouvelIns($this->sixiemeA)->assertCreated()->json('data.eleve.id');
    $paul = inscrireNouvelIns($this->sixiemeA, ['prenom' => 'Paul', 'sexe' => 'M'])->assertCreated()->json('data.eleve.id');

    DB::table('eleves')->where('id', $paul)->update(['statut' => 'exclu']);
    reinscrireIns($paul, $this->cinquiemeA)->assertConflict()
        ->assertExactJson(['message' => 'NGONO Paul a été exclu(e) de l\'école : il ne peut pas être réinscrit.']);

    DB::table('eleves')->where('id', $marie)->update(['statut' => 'ancien']);
    reinscrireIns($marie, $this->cinquiemeA)->assertCreated();
    expect(Eleve::withoutGlobalScopes()->find($marie)->statut)->toBe('actif');

    DB::table('annees_scolaires')->where('id', $this->an1->id)->update(['statut' => 'archivee']);
    inscrireNouvelIns($this->sixiemeA, ['prenom' => 'Luc', 'sexe' => 'M'])->assertConflict()
        ->assertExactJson(['message' => 'L\'année 2025-2026 est archivée : on n\'y inscrit plus d\'élèves.']);
});

// ─── Liste des inscrits ───────────────────────────────────────────────────

it('liste les inscrits de l\'année active par ordre alphabétique, par classe ou par recherche', function () {
    inscrireNouvelIns($this->sixiemeA, ['nom' => 'Zang', 'prenom' => 'Eric', 'sexe' => 'M'])->assertCreated();
    inscrireNouvelIns($this->sixiemeB, ['nom' => 'Abena', 'prenom' => 'Sophie'])->assertCreated();
    inscrireNouvelIns($this->sixiemeA)->assertCreated();

    $liste = $this->getJson(URL_INSCRIPTIONS)->assertOk();
    expect($liste->json('annee'))->toBe(['id' => $this->an1->id, 'libelle' => '2025-2026'])
        ->and(collect($liste->json('data'))->pluck('eleve.nom')->all())->toBe(['ABENA', 'NGONO', 'ZANG'])
        ->and($liste->json('meta.total'))->toBe(3);

    expect(collect($this->getJson(URL_INSCRIPTIONS.'?classe_id='.$this->sixiemeA['id'])->json('data'))->pluck('eleve.nom')->all())->toBe(['NGONO', 'ZANG']);
    expect($this->getJson(URL_INSCRIPTIONS.'?recherche=aben')->json('data'))->toHaveCount(1);
    // Filtre par statut avec la classe (fenêtre « Saisir une absence ») : plus d'erreur 500.
    expect($this->getJson(URL_INSCRIPTIONS.'?statut=active&par_page=200&classe_id='.$this->sixiemeA['id'])->assertOk()->json('data'))->toHaveCount(2);
    expect($this->getJson(URL_INSCRIPTIONS.'?annee_scolaire_id='.$this->an2->id)->json('data'))->toHaveCount(0);

    // Sur la page « Élèves », la classe de l'année active apparaît.
    expect(collect($this->getJson('/api/v1/etoiles/eleves')->json('data'))->pluck('classe_actuelle.nom')->all())->toBe(['6e B', '6e A', '6e A']);
});

// ─── Droits et séparation des écoles ──────────────────────────────────────

it('réserve les inscriptions au droit « inscriptions »', function () {
    $secretaire = membreDe($this->etoiles, 'secretaire');
    enTantQueIns($secretaire);

    $this->getJson(URL_INSCRIPTIONS)->assertForbidden();
    inscrireNouvelIns($this->sixiemeA)->assertForbidden();

    DB::table('utilisateur_permissions')->insert([
        'etablissement_id' => $this->etoiles->id, 'utilisateur_id' => $secretaire->id,
        'permission_id' => DB::table('permissions')->where('code', 'inscriptions')->value('id'),
    ]);
    enTantQueIns($secretaire->fresh());

    inscrireNouvelIns($this->sixiemeA)->assertCreated()->assertJsonPath('data.inscrit_par', $secretaire->nomComplet());
    $this->getJson(URL_INSCRIPTIONS)->assertOk()->assertJsonCount(1, 'data');
});

it('refuse un élève, une classe ou une année d\'une autre école', function () {
    $marie = inscrireNouvelIns($this->sixiemeA)->assertCreated()->json('data.eleve.id');

    nouvelleDemande();
    $adminLundi = membreDe($this->lundi, 'administrateur');
    $anneeLundi = ecole()->dans($this->lundi->id, fn () => app(CreerAnneeScolaire::class)->executer('2025-2026', sequencesIns(2025)));
    enTantQueIns($adminLundi);
    $classeLundi = $this->postJson('/api/v1/lundi/classes', [
        'annee_scolaire_id' => $anneeLundi->id, 'niveau_id' => Niveau::where(['libelle' => '6e', 'sous_systeme' => 'francophone', 'enseignement' => 'secondaire_general'])->value('id'),
        'nom' => '6e A', 'capacite' => 50,
    ])->assertCreated()->json('data');

    $this->postJson('/api/v1/lundi/inscriptions', ['annee_scolaire_id' => $anneeLundi->id, 'classe_id' => $classeLundi['id'], 'eleve_id' => $marie])
        ->assertJsonValidationErrors(['eleve_id' => 'Cet élève n\'existe pas dans votre école.']);
    $this->postJson('/api/v1/lundi/inscriptions', ['annee_scolaire_id' => $anneeLundi->id, 'classe_id' => $this->sixiemeA['id'], 'eleve' => ficheIns()])
        ->assertJsonValidationErrors(['classe_id']);
    $this->postJson('/api/v1/lundi/inscriptions', ['annee_scolaire_id' => $this->an1->id, 'classe_id' => $classeLundi['id'], 'eleve' => ficheIns()])
        ->assertJsonValidationErrors(['annee_scolaire_id']);
    $this->getJson('/api/v1/lundi/inscriptions')->assertOk()->assertJsonCount(0, 'data');

    expect(Inscription::withoutGlobalScopes()->count())->toBe(1);
});
