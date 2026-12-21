<?php

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Structure\Modeles\Niveau;
use App\Socle\Fichiers\RangementFichiers;
use Illuminate\Http\Client\Request as RequeteHttp;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Notification;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Testing\TestResponse;
use Tests\Outils\EcoleAvecCours;

require_once __DIR__.'/../../Outils/bulletins.php';

/*
 * Lot 11, étape 3 : attaque simulée de FRANCK SCHOOL (accord du propriétaire).
 * Chaque test joue un attaquant qui DOIT échouer. Tout est local : Nelsius est
 * simulé (Http::fake), aucun vrai argent, aucun site extérieur.
 *
 * Décor (EcoleAvecCours) : Collège Les Étoiles, 4e A, élèves Luc, Marie et Paul.
 *  - Parent A : NGONO Pauline, maman de Marie (699111222).
 *  - Parent B : ABENA Jean, papa de Luc (compte créé ici).
 *  - Lycée du Lundi : l'autre école, celle de l'attaquant « école ».
 * Scolarité 4e = 150 000 FCFA ; Marie a payé 140 000, Luc 20 000 au guichet.
 * Numéros inventés uniquement.
 */
uses(EcoleAvecCours::class);

const L11_CLE_NELSIUS = 'sk_test_lot11faussecle4321';
const L11_SECRET_WEBHOOK = 'whsec_lot11fauxsecret789';
const L11_MDP = 'Secret-2026';

beforeEach(function () {
    Storage::fake(RangementFichiers::DISQUE_PRIVE);
    Notification::fake();
    $this->preparerEcoleAvecCours();
    bnPreparerPeriodes();

    $this->niveau4e = Niveau::where(['libelle' => '4e', 'sous_systeme' => 'francophone', 'enseignement' => 'secondaire_general'])->value('id');
    $this->putJson("/api/v1/etoiles/frais/{$this->niveau4e}", ['annee_scolaire_id' => $this->annee->id, 'total' => 150000, 'tranches' => [
        ['libelle' => 'Inscription', 'montant' => 25000, 'date_limite' => '2026-09-05'],
        ['libelle' => 'Tranche 1', 'montant' => 125000, 'date_limite' => '2026-09-30'],
    ]])->assertOk();

    // Parent B : le papa de Luc, rattaché à la fiche parent de Luc.
    $this->parentLuc = membreDe($this->etoiles, 'parent', ['nom' => 'ABENA', 'prenom' => 'Jean', 'telephone' => null]);
    $tuteurLuc = DB::table('eleve_tuteurs')->where('eleve_id', $this->eleves['Luc'])->value('tuteur_id');
    DB::table('tuteurs')->where('id', $tuteurLuc)->update(['utilisateur_id' => $this->parentLuc->id]);

    // La caisse encaisse pour Marie et pour Luc : un reçu chacun.
    $this->caissiere = membreDe($this->etoiles, 'secretaire', ['telephone' => null]);
    $this->donnerDroit($this->caissiere, 'caisse');
    $this->donnerDroit($this->caissiere, 'eleves');
    $this->connecter($this->caissiere);
    $this->recuMarie = l11Encaisser($this->inscriptions['Marie'], 140000)->assertCreated()->json('data.paiement.recu.id');
    $this->recuLuc = l11Encaisser($this->inscriptions['Luc'], 20000)->assertCreated()->json('data.paiement.recu.id');

    // Notes du trimestre 1 et bulletins préparés (brouillons).
    bnTrimestreComplet();
    $this->evaluationMaths = (int) DB::table('evaluations')->where('etablissement_id', $this->etoiles->id)->orderBy('id')->value('id');
    $this->connecter($this->admin);
    bnPreparer()->assertOk();

    // Nelsius simulé : « completed » seulement quand le test le décide.
    $this->nelsius = ['status' => 'pending'];
    Http::fake(function (RequeteHttp $requete) {
        if (str_ends_with($requete->url(), '/checkout/initiate')) {
            return Http::response(['success' => true, 'data' => ['checkout_url' => 'https://pay.nelsiuspay.com/c/essai']]);
        }
        $reference = basename((string) parse_url($requete->url(), PHP_URL_PATH));

        return Http::response(['data' => ['reference' => $reference, 'status' => $this->nelsius['status'],
            'amount' => (int) DB::table('paiements_en_ligne')->where('reference', $reference)->value('montant'),
            'transaction_code' => 'TXN-LOT11', 'operator' => 'MTN_MOMO_CMR']]);
    });
});

// ─── Outils ───────────────────────────────────────────────────────────────

function l11Encaisser(int $inscription, int $montant, string $ecole = 'etoiles'): TestResponse
{
    return test()->postJson("/api/v1/{$ecole}/caisse/inscriptions/{$inscription}/paiements", [
        'montant' => $montant, 'mode' => 'especes', 'payeur_nom' => 'NGONO Pauline', 'payeur_telephone' => '699111222',
        'cle_idempotence' => (string) Str::uuid(),
    ]);
}

/** Refus accepté : 403 (pas le droit) ou 404 (introuvable dans cette école). */
function l11Refuse(TestResponse $reponse): void
{
    expect($reponse->status())->toBeIn([403, 404]);
}

function l11Publier(): void
{
    test()->connecter(test()->admin);
    bnPublier()->assertOk();
}

/** L'école colle sa clé Nelsius ; le parent A lance un paiement de 10 000 et rend sa référence. */
function l11PaiementEnAttente(): string
{
    test()->connecter(test()->admin);
    confirmerMotDePasse();
    test()->putJson('/api/v1/etoiles/parametres/paiement-en-ligne', ['cle_secrete' => L11_CLE_NELSIUS, 'secret_webhook' => L11_SECRET_WEBHOOK])->assertOk();

    test()->connecter(test()->parentMarie);

    return test()->postJson('/api/v1/etoiles/parent/eleves/'.test()->eleves['Marie'].'/paiement-en-ligne', ['montant' => 10000])
        ->assertCreated()->json('data.reference');
}

/** Envoie un avis Nelsius brut, avec la signature choisie par l'attaquant (null = pas d'en-tête). */
function l11Avis(string $corps, ?string $signature, string $adresse = '/api/v1/webhooks/nelsius/etoiles'): TestResponse
{
    nouvelleDemande();
    $serveur = ['CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json'];
    if ($signature !== null) {
        $serveur['HTTP_X_NELSIUS_SIGNATURE'] = $signature;
    }

    return test()->call('POST', $adresse, [], [], [], $serveur, $corps);
}

function l11CorpsAvis(string $reference): string
{
    return (string) json_encode(['event' => 'payment.success', 'data' => ['reference' => $reference, 'status' => 'completed', 'amount' => 10000]]);
}

/** Rien n'est entré en caisse pour cette référence. */
function l11RienEncaisse(string $reference, int $paiementsAvant): void
{
    expect(DB::table('paiements_en_ligne')->where('reference', $reference)->value('statut'))->toBe('en_attente')
        ->and(DB::table('transactions')->where('reference_externe', $reference)->count())->toBe(0)
        ->and(DB::table('paiements')->count())->toBe($paiementsAvant);
}

/** Personne connecté en mémoire : chaque demande part comme d'un navigateur neuf. */
function l11Invite(): void
{
    app('auth')->forgetGuards();
    app()->forgetInstance('auth.driver');
    app('session')->forgetDrivers();
    app()->forgetInstance('session.store');
    nouvelleDemande();
}

/** Compte du personnel qui se connecte vraiment (e-mail + mot de passe). */
function l11CompteAvecMotDePasse(string $email): Utilisateur
{
    return membreDe(test()->etoiles, 'secretaire', ['email' => $email, 'password' => Hash::make(L11_MDP), 'telephone' => null]);
}

function l11Connexion(string $email, string $motDePasse, array $enTetes = []): TestResponse
{
    l11Invite();

    return test()->withHeaders(['Referer' => 'http://localhost', ...$enTetes])
        ->postJson('/api/v1/connexion', ['ecole' => 'etoiles', 'email' => $email, 'mot_de_passe' => $motDePasse]);
}

/** Rejoue un cookie de session précis (comme un voleur de cookie) sur une adresse protégée. */
function l11AvecCookie(?string $session, string $methode, string $adresse, array $corps = []): TestResponse
{
    l11Invite();
    // withCredentials : sans lui, Laravel n'envoie pas les cookies avec une demande JSON.
    $t = test()->withHeader('Referer', 'http://localhost')->withCredentials();
    if ($session !== null) {
        $t = $t->withCookie((string) config('session.cookie'), $session);
    }

    return $t->json($methode, $adresse, $corps);
}

function l11IdSession(TestResponse $reponse): string
{
    $cookie = $reponse->getCookie((string) config('session.cookie'));
    expect($cookie)->not->toBeNull();

    return (string) $cookie->getValue();
}

// ─── 1. IDOR parent (hunt-idor) ───────────────────────────────────────────

it('1. IDOR parent : le parent A ne voit ni l\'élève, ni les notes, ni le reçu, ni le bulletin de l\'enfant du parent B', function () {
    l11Publier();
    $bulletinLuc = bnIdDe('Luc', 'publie');

    // Témoin : le parent B voit bien tout ce qui concerne Luc (les adresses existent et marchent).
    $this->connecter($this->parentLuc);
    $this->getJson("/api/v1/etoiles/parent/eleves/{$this->eleves['Luc']}/scolarite")->assertOk()->assertJsonPath('data.situation.paye', 20000);
    $this->get("/api/v1/etoiles/parent/eleves/{$this->eleves['Luc']}/recus/{$this->recuLuc}/pdf")->assertOk();
    $this->getJson("/api/v1/etoiles/parent/eleves/{$this->eleves['Luc']}/bulletins")->assertOk()->assertJsonCount(1, 'data');
    $this->get("/api/v1/etoiles/parent/eleves/{$this->eleves['Luc']}/bulletins/{$bulletinLuc}/pdf")->assertOk();

    // Attaque : le parent A remplace le numéro de Marie par celui de Luc.
    $this->connecter($this->parentMarie);
    $luc = $this->eleves['Luc'];
    $marie = $this->eleves['Marie'];

    // L'élève (fiche, scolarité, présences, photo, paiement en ligne).
    $this->getJson("/api/v1/etoiles/eleves/{$luc}")->assertForbidden();
    $this->getJson("/api/v1/etoiles/parent/eleves/{$luc}/scolarite")->assertNotFound();
    $this->getJson("/api/v1/etoiles/parent/eleves/{$luc}/presences")->assertNotFound();
    $this->get("/api/v1/etoiles/eleves/{$luc}/photo")->assertNotFound();
    $this->getJson("/api/v1/etoiles/parent/eleves/{$luc}/paiement-en-ligne")->assertNotFound();
    $enfants = $this->getJson('/api/v1/etoiles/parent/eleves')->assertOk()->json('data');
    expect(collect($enfants)->pluck('id')->all())->toBe([$marie]);

    // Les notes : par les bulletins de Luc, et par l'adresse des notes de l'enseignant.
    $this->getJson("/api/v1/etoiles/parent/eleves/{$luc}/bulletins")->assertNotFound();
    $this->getJson("/api/v1/etoiles/evaluations/{$this->evaluationMaths}/notes")->assertStatus(403);
    $this->getJson("/api/v1/etoiles/bulletins/{$bulletinLuc}")->assertForbidden();

    // Le reçu PDF de Luc : directement, et caché derrière le numéro de Marie.
    $this->get("/api/v1/etoiles/parent/eleves/{$luc}/recus/{$this->recuLuc}/pdf")->assertNotFound();
    $this->get("/api/v1/etoiles/parent/eleves/{$marie}/recus/{$this->recuLuc}/pdf")->assertNotFound();
    $this->get("/api/v1/etoiles/caisse/recus/{$this->recuLuc}/pdf")->assertForbidden();

    // Le bulletin PDF de Luc : directement, et caché derrière le numéro de Marie.
    $this->get("/api/v1/etoiles/parent/eleves/{$luc}/bulletins/{$bulletinLuc}/pdf")->assertNotFound();
    $this->get("/api/v1/etoiles/parent/eleves/{$marie}/bulletins/{$bulletinLuc}/pdf")->assertNotFound();
    $this->get("/api/v1/etoiles/bulletins/{$bulletinLuc}/pdf")->assertForbidden();

    // Témoin final : la maman de Marie voit toujours SON enfant (le refus n'est pas un refus de tout).
    $this->getJson("/api/v1/etoiles/parent/eleves/{$marie}/bulletins")->assertOk()->assertJsonCount(1, 'data');
});

it('1b. IDOR parent : le parent A ne paie pas en ligne pour l\'enfant du parent B et ne suit pas son paiement', function () {
    $referenceMarie = l11PaiementEnAttente();

    $this->postJson("/api/v1/etoiles/parent/eleves/{$this->eleves['Luc']}/paiement-en-ligne", ['montant' => 5000])->assertNotFound();

    $this->connecter($this->parentLuc);
    $this->getJson("/api/v1/etoiles/parent/paiements-en-ligne/{$referenceMarie}")->assertNotFound();
    expect(DB::table('paiements_en_ligne')->count())->toBe(1);
});

it('1c. IDOR parent : le parent B ne lit, ne marque ni n\'archive les messages du parent A', function () {
    $message = DB::table('notifications')->where('utilisateur_id', $this->parentMarie->id)->first();
    expect($message)->not->toBeNull();

    $this->connecter($this->parentLuc);
    $this->postJson("/api/v1/etoiles/notifications/{$message->id}/lue")->assertNotFound();
    $this->postJson("/api/v1/etoiles/notifications/{$message->id}/archiver")->assertNotFound();
    expect(collect($this->getJson('/api/v1/etoiles/notifications')->assertOk()->json('data'))->pluck('id')->all())->not->toContain($message->id);

    $apres = DB::table('notifications')->where('id', $message->id)->first();
    expect($apres->lue_le)->toBeNull()->and($apres->archivee_le)->toBeNull();
});

// ─── 2. IDOR école (hunt-idor, multi-école) ──────────────────────────────

it('2. IDOR école : la secrétaire d\'une autre école ne lit ni ne modifie un élève ou un paiement des Étoiles', function () {
    // L'attaquante : secrétaire du Lycée du Lundi, avec les droits « eleves » et « caisse » chez elle.
    nouvelleDemande();   // la demande précédente avait fixé les Étoiles comme école courante
    $pirate = membreDe($this->lundi, 'secretaire', ['telephone' => null]);
    $this->donnerDroit($pirate, 'eleves');
    $this->donnerDroit($pirate, 'caisse');
    $this->connecter($pirate);
    $marie = $this->eleves['Marie'];
    $inscriptionMarie = $this->inscriptions['Marie'];
    $paiementsAvant = DB::table('paiements')->count();

    // Par l'adresse de SON école, avec les numéros des Étoiles.
    $this->getJson("/api/v1/lundi/eleves/{$marie}")->assertNotFound();
    $this->putJson("/api/v1/lundi/eleves/{$marie}", ['nom' => 'PIRATE'])->assertNotFound();
    $this->deleteJson("/api/v1/lundi/eleves/{$marie}")->assertNotFound();
    $this->getJson("/api/v1/lundi/caisse/inscriptions/{$inscriptionMarie}")->assertNotFound();
    l11Encaisser($inscriptionMarie, 5000, 'lundi')->assertNotFound();
    $this->get("/api/v1/lundi/caisse/recus/{$this->recuMarie}/pdf")->assertNotFound();
    l11Refuse($this->getJson("/api/v1/lundi/remboursements/inscriptions/{$inscriptionMarie}/paiements"));

    // Par l'adresse des Étoiles, où elle n'a pas de compte.
    $this->getJson("/api/v1/etoiles/eleves/{$marie}")->assertNotFound();
    $this->putJson("/api/v1/etoiles/eleves/{$marie}", ['nom' => 'PIRATE'])->assertNotFound();
    $this->getJson("/api/v1/etoiles/caisse/inscriptions/{$inscriptionMarie}")->assertNotFound();
    l11Encaisser($inscriptionMarie, 5000)->assertNotFound();
    $this->get("/api/v1/etoiles/caisse/recus/{$this->recuMarie}/pdf")->assertNotFound();

    // Rien n'a bougé aux Étoiles.
    expect(DB::table('eleves')->where('id', $marie)->value('nom'))->toBe('NGONO')
        ->and(DB::table('eleves')->where('id', $marie)->value('deleted_at'))->toBeNull()
        ->and(DB::table('paiements')->count())->toBe($paiementsAvant);
});

it('2b. IDOR école par le corps de la demande : un parent des Étoiles ne peut pas être rattaché à un élève d\'une autre école', function () {
    nouvelleDemande();   // la demande précédente avait fixé les Étoiles comme école courante
    $pirate = membreDe($this->lundi, 'secretaire', ['telephone' => null]);
    $this->donnerDroit($pirate, 'eleves');
    $this->connecter($pirate);
    $eleveLundi = $this->postJson('/api/v1/lundi/eleves', [
        'nom' => 'ESSOMBA', 'prenom' => 'Eric', 'sexe' => 'M', 'date_naissance' => '2013-05-02',
        'tuteurs' => [['nom' => 'ESSOMBA', 'prenom' => 'Parent', 'telephone' => '655000111', 'lien' => 'pere']],
    ])->assertCreated()->json('data.id');
    $tuteurMarie = (int) DB::table('eleve_tuteurs')->where('eleve_id', $this->eleves['Marie'])->value('tuteur_id');

    // Elle glisse le numéro de la fiche de la maman de Marie (Étoiles) pour lire ses coordonnées.
    $this->postJson("/api/v1/lundi/eleves/{$eleveLundi}/tuteurs", ['tuteur_id' => $tuteurMarie, 'lien' => 'mere'])
        ->assertStatus(422)->assertJsonPath('errors.tuteur_id.0', 'Ce parent n\'existe pas dans votre école.');
    l11Refuse($this->getJson("/api/v1/lundi/tuteurs/{$tuteurMarie}"));

    expect(DB::table('eleve_tuteurs')->where('eleve_id', $eleveLundi)->where('tuteur_id', $tuteurMarie)->exists())->toBeFalse();
});

// ─── 3. Rôles (hunt-auth-bypass : contrôle par fonction) ────────────────

it('3. Rôle : un enseignant ne peut ni préparer, ni publier les bulletins, ni encaisser, ni toucher aux frais', function () {
    $this->connecter($this->kamga);
    $paiementsAvant = DB::table('paiements')->count();
    $corpsBulletins = ['classe_id' => $this->quatriemeA['id'], 'trimestre_id' => $this->trimestre1];

    $this->postJson('/api/v1/etoiles/bulletins/publier', $corpsBulletins)->assertForbidden();
    $this->postJson('/api/v1/etoiles/bulletins/preparer', $corpsBulletins)->assertForbidden();
    $this->putJson('/api/v1/etoiles/bulletins/'.bnIdDe('Luc').'/appreciation', ['appreciation' => 'Texte pirate'])->assertForbidden();
    l11Encaisser($this->inscriptions['Paul'], 5000)->assertForbidden();
    $this->getJson('/api/v1/etoiles/caisse/eleves')->assertForbidden();
    $this->putJson("/api/v1/etoiles/frais/{$this->niveau4e}", ['annee_scolaire_id' => $this->annee->id, 'total' => 1000, 'tranches' => [
        ['libelle' => 'Tout', 'montant' => 1000, 'date_limite' => '2026-09-05'],
    ]])->assertForbidden();
    $this->getJson('/api/v1/etoiles/journal')->assertForbidden();
    $this->postJson('/api/v1/etoiles/secretaires', ['nom' => 'X'])->assertForbidden();

    expect(DB::table('bulletins')->where('statut', 'publie')->count())->toBe(0)
        ->and(DB::table('bulletins')->where('appreciation', 'Texte pirate')->exists())->toBeFalse()
        ->and(DB::table('paiements')->count())->toBe($paiementsAvant)
        ->and(DB::table('frais_scolaires')->where('niveau_id', $this->niveau4e)->value('montant_total'))->toBe(150000);
});

it('3b. Rôle : un parent et une secrétaire sans le droit ne publient pas les bulletins', function () {
    $corps = ['classe_id' => $this->quatriemeA['id'], 'trimestre_id' => $this->trimestre1];

    $this->connecter($this->parentMarie);
    $this->postJson('/api/v1/etoiles/bulletins/publier', $corps)->assertForbidden();
    l11Encaisser($this->inscriptions['Marie'], 1000)->assertForbidden();

    // La caissière a « caisse » et « eleves », pas « bulletins.publier ».
    $this->connecter($this->caissiere);
    $this->postJson('/api/v1/etoiles/bulletins/publier', $corps)->assertForbidden();

    expect(DB::table('bulletins')->where('statut', 'publie')->count())->toBe(0);
});

// ─── 4. Paiement Nelsius (hunt-business-logic, hunt-race-condition) ─────

it('4. Paiement : un faux avis Nelsius (signature absente, inventée, d\'un autre secret ou corps changé) ne marque rien comme payé', function () {
    $reference = l11PaiementEnAttente();
    $this->nelsius['status'] = 'completed';   // si la signature était ignorée, l'argent entrerait
    $paiementsAvant = DB::table('paiements')->count();
    $corps = l11CorpsAvis($reference);

    l11Avis($corps, null)->assertStatus(401);
    l11Avis($corps, '')->assertStatus(401);
    l11Avis($corps, str_repeat('0', 64))->assertStatus(401);
    l11Avis($corps, hash_hmac('sha256', $corps, 'secret-devine'))->assertStatus(401);
    l11Avis($corps, strtoupper(hash_hmac('sha256', $corps, L11_SECRET_WEBHOOK)))->assertStatus(401);
    // Corps signé honnêtement, puis changé en route (autre référence, autre montant).
    $signe = (string) json_encode(['event' => 'payment.failed', 'data' => ['reference' => 'FS-AUTRE']]);
    l11Avis($corps, hash_hmac('sha256', $signe, L11_SECRET_WEBHOOK))->assertStatus(401);
    // Adresse du compte du propriétaire (abonnements), sans signature.
    l11Avis($corps, null, '/api/v1/webhooks/nelsius')->assertStatus(401);

    l11RienEncaisse($reference, $paiementsAvant);
    $this->connecter($this->parentMarie);
    $this->getJson("/api/v1/etoiles/parent/eleves/{$this->eleves['Marie']}/scolarite")->assertOk()->assertJsonPath('data.situation.reste', 10000);
});

it('4b. Paiement : un avis bien signé mais que Nelsius ne confirme pas n\'encaisse rien', function () {
    $reference = l11PaiementEnAttente();
    $paiementsAvant = DB::table('paiements')->count();
    $corps = l11CorpsAvis($reference);

    // L'attaquant connaît le secret (fuite) mais Nelsius dit « pending » : le contenu de l'avis n'est pas cru.
    l11Avis($corps, hash_hmac('sha256', $corps, L11_SECRET_WEBHOOK))->assertOk();

    l11RienEncaisse($reference, $paiementsAvant);
});

it('4c. Paiement : un avis rejoué trois fois n\'encaisse qu\'une seule fois', function () {
    $reference = l11PaiementEnAttente();
    $this->nelsius['status'] = 'completed';
    $paiementsAvant = DB::table('paiements')->count();
    $corps = l11CorpsAvis($reference);
    $signature = hash_hmac('sha256', $corps, L11_SECRET_WEBHOOK);

    foreach (range(1, 3) as $_) {
        l11Avis($corps, $signature)->assertOk();
    }

    expect(DB::table('transactions')->where('reference_externe', $reference)->count())->toBe(1)
        ->and(DB::table('paiements')->count())->toBe($paiementsAvant + 1)
        ->and(DB::table('paiements_en_ligne')->where('reference', $reference)->value('statut'))->toBe('reussi');
    $this->connecter($this->parentMarie);
    $this->getJson("/api/v1/etoiles/parent/eleves/{$this->eleves['Marie']}/scolarite")->assertOk()->assertJsonPath('data.situation.reste', 0);
});

it('4d. Paiement : la page de retour rejouée après l\'avis n\'encaisse pas une deuxième fois', function () {
    $reference = l11PaiementEnAttente();
    $this->nelsius['status'] = 'completed';
    $corps = l11CorpsAvis($reference);
    l11Avis($corps, hash_hmac('sha256', $corps, L11_SECRET_WEBHOOK))->assertOk();

    $this->connecter($this->parentMarie);
    foreach (range(1, 2) as $_) {
        nouvelleDemande();
        $this->getJson("/api/v1/etoiles/parent/paiements-en-ligne/{$reference}")->assertOk()->assertJsonPath('data.statut', 'reussi');
    }

    expect(DB::table('transactions')->where('reference_externe', $reference)->count())->toBe(1);
});

// ─── 5. Force brute (hunt-brute-force) ───────────────────────────────────

it('5. Force brute : après 5 mots de passe faux, 429, même en changeant l\'en-tête X-Forwarded-For', function () {
    l11CompteAvecMotDePasse('secretaire.lot11@etoiles.test');

    foreach (range(1, 5) as $i) {
        l11Connexion('secretaire.lot11@etoiles.test', 'mauvais'.$i, ['X-Forwarded-For' => "203.0.113.{$i}"])->assertStatus(422);
    }

    // L'attaquant change encore l'adresse « annoncée » et tente le bon mot de passe : toujours bloqué.
    l11Connexion('secretaire.lot11@etoiles.test', L11_MDP, ['X-Forwarded-For' => '198.51.100.7', 'X-Real-IP' => '198.51.100.7'])->assertStatus(429);
    $this->assertGuest('web');
});

it('5b. Force brute : sur le compte, 429 après 20 essais même depuis 20 vraies adresses IP', function () {
    l11CompteAvecMotDePasse('secretaire.lot11@etoiles.test');

    foreach (range(1, 20) as $i) {
        test()->withServerVariables(['REMOTE_ADDR' => '10.11.0.'.$i]);
        l11Connexion('secretaire.lot11@etoiles.test', 'mauvais')->assertStatus(422);
    }
    test()->withServerVariables(['REMOTE_ADDR' => '10.11.1.1']);
    l11Connexion('secretaire.lot11@etoiles.test', L11_MDP)->assertStatus(429);
});

it('5c. Force brute : le code de 6 chiffres du parent bloque à 429 au 5e faux, même avec le bon code ensuite', function () {
    $tuteurMarie = (int) DB::table('eleve_tuteurs')->where('eleve_id', $this->eleves['Marie'])->value('tuteur_id');
    $this->connecter($this->admin);
    $code = $this->postJson("/api/v1/etoiles/tuteurs/{$tuteurMarie}/acces")->assertOk()->json('data.code');
    $faux = $code === '000000' ? '111111' : '000000';
    $entrer = function (string $essai, string $ip) {
        l11Invite();

        return test()->withHeaders(['Referer' => 'http://localhost', 'X-Forwarded-For' => $ip])
            ->postJson('/api/v1/connexion-parent', ['ecole' => 'etoiles', 'telephone' => '699111222', 'code' => $essai]);
    };

    foreach (range(1, 4) as $i) {
        $entrer($faux, "203.0.113.{$i}")->assertStatus(422);
    }
    $entrer($faux, '203.0.113.5')->assertStatus(429);
    $entrer($code, '198.51.100.9')->assertStatus(429);
    $this->assertGuest('web');
});

it('5d. Force brute : le code reçu par e-mail meurt après 5 faux, et l\'adresse répond 429 au 11e essai en une minute', function () {
    l11CompteAvecMotDePasse('secretaire.lot11@etoiles.test');
    foreach (range(1, 5) as $_) {
        test()->withServerVariables(['REMOTE_ADDR' => '10.12.0.1']);
        l11Connexion('secretaire.lot11@etoiles.test', 'mauvais')->assertStatus(422);
    }
    test()->withServerVariables(['REMOTE_ADDR' => '10.12.0.2']);
    l11Connexion('secretaire.lot11@etoiles.test', L11_MDP)->assertStatus(202)->assertJsonPath('data.code_requis', true);

    // 5 codes faux : le 5e tue le code (410), même le vrai code ne marche plus.
    foreach (range(1, 4) as $_) {
        $this->postJson('/api/v1/connexion/code', ['code' => '000001'])->assertStatus(422);
    }
    $this->postJson('/api/v1/connexion/code', ['code' => '000001'])->assertStatus(410);

    // L'attaquant continue d'envoyer des codes : la route se ferme (429) au 11e envoi.
    foreach (range(6, 10) as $_) {
        $this->postJson('/api/v1/connexion/code', ['code' => '000002'])->assertStatus(410);
    }
    $this->postJson('/api/v1/connexion/code', ['code' => '000003'])->assertStatus(429);
    $this->assertGuest('web');
});

// ─── 6. Session (hunt-session) ───────────────────────────────────────────

it('6. Session : le cookie de session volé n\'est plus accepté après la déconnexion', function () {
    config(['session.driver' => 'database']);
    l11CompteAvecMotDePasse('secretaire.lot11@etoiles.test');

    $session = l11IdSession(l11Connexion('secretaire.lot11@etoiles.test', L11_MDP)->assertOk());

    // Témoin : avant la déconnexion, ce cookie seul ouvre bien le compte.
    l11AvecCookie($session, 'GET', '/api/v1/moi')->assertOk()->assertJsonPath('data.email', 'secretaire.lot11@etoiles.test');
    // Contrôle négatif : un cookie inventé n'ouvre rien.
    l11AvecCookie(Str::random(40), 'GET', '/api/v1/moi')->assertUnauthorized();

    l11AvecCookie($session, 'POST', '/api/v1/deconnexion')->assertOk();

    // Attaque : le voleur rejoue l'ancien cookie.
    l11AvecCookie($session, 'GET', '/api/v1/moi')->assertUnauthorized();
    l11AvecCookie($session, 'GET', '/api/v1/etoiles/caisse/eleves')->assertUnauthorized();
    expect(DB::table('sessions')->where('id', $session)->whereNotNull('user_id')->exists())->toBeFalse();
});

it('6b. Session : l\'identifiant d\'avant la connexion ne devient pas une session connectée (pas de fixation)', function () {
    config(['session.driver' => 'database']);
    l11CompteAvecMotDePasse('secretaire.lot11@etoiles.test');

    // L'attaquant obtient un identifiant de session anonyme et l'impose à la victime.
    $avant = l11IdSession(l11AvecCookie(null, 'GET', '/sanctum/csrf-cookie'));
    l11Invite();
    $apres = l11IdSession(test()->withHeader('Referer', 'http://localhost')->withCredentials()->withCookie((string) config('session.cookie'), $avant)
        ->postJson('/api/v1/connexion', ['ecole' => 'etoiles', 'email' => 'secretaire.lot11@etoiles.test', 'mot_de_passe' => L11_MDP])->assertOk());

    expect($apres)->not->toBe($avant);
    l11AvecCookie($avant, 'GET', '/api/v1/moi')->assertUnauthorized();
    l11AvecCookie($apres, 'GET', '/api/v1/moi')->assertOk();
});

it('6c. Session : après un changement de mot de passe, l\'ancienne session d\'un autre appareil est fermée', function () {
    config(['session.driver' => 'database']);
    l11CompteAvecMotDePasse('secretaire.lot11@etoiles.test');
    $voleur = l11IdSession(l11Connexion('secretaire.lot11@etoiles.test', L11_MDP)->assertOk());
    $victime = l11IdSession(l11Connexion('secretaire.lot11@etoiles.test', L11_MDP)->assertOk());
    l11AvecCookie($voleur, 'GET', '/api/v1/moi')->assertOk();

    l11AvecCookie($victime, 'PUT', '/api/v1/compte/mot-de-passe', [
        'actuel' => L11_MDP, 'mot_de_passe' => 'Nouveau-Secret-2027!', 'mot_de_passe_confirmation' => 'Nouveau-Secret-2027!',
    ])->assertOk();

    l11AvecCookie($voleur, 'GET', '/api/v1/moi')->assertUnauthorized();
});

it('6d. Session : une secrétaire désactivée perd l\'accès même avec une session encore ouverte', function () {
    $this->connecter($this->caissiere);
    $this->getJson('/api/v1/etoiles/caisse/eleves')->assertOk();

    $this->connecter($this->admin);
    $this->postJson("/api/v1/etoiles/secretaires/{$this->caissiere->id}/desactiver", ['motif' => 'Fin de contrat'])->assertOk();

    $this->connecter($this->caissiere->fresh());
    $this->getJson('/api/v1/etoiles/caisse/eleves')->assertNotFound();
    l11Encaisser($this->inscriptions['Paul'], 1000)->assertNotFound();
});
