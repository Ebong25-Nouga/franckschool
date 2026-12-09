<?php

use App\Domaines\Eleves\Modeles\Eleve;
use App\Domaines\Eleves\Modeles\Tuteur;
use App\Socle\Fichiers\RangementFichiers;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\Sanctum;

/*
 * Lot 2 — photo de l'élève, FACULTATIVE (décision 074) : JPG, PNG ou WEBP,
 * 2 Mo au plus, une vraie image. Rangée sur le disque privé, servie
 * seulement par TelechargementControle. Numéros inventés.
 */

beforeEach(function () {
    preparerCatalogue();
    Storage::fake(RangementFichiers::DISQUE_PRIVE);
    $this->etoiles = creerEcole(['nom' => 'Collège Les Étoiles', 'slug' => 'etoiles', 'code' => 'CBE', 'type' => 'secondaire_general', 'sous_systeme' => 'francophone']);
    $this->lundi = creerEcole(['nom' => 'Lycée du Lundi', 'slug' => 'lundi', 'code' => 'LDL', 'type' => 'secondaire_general', 'sous_systeme' => 'francophone']);
    $this->admin = membreDe($this->etoiles, 'administrateur', ['nom' => 'ESSOMBA', 'prenom' => 'Claire']);
    enTantQuePho($this->admin);
    $this->eleve = test()->postJson('/api/v1/etoiles/eleves', [
        'nom' => 'Abena', 'prenom' => 'Marie', 'sexe' => 'F', 'date_naissance' => '2014-03-12',
        'tuteurs' => [['nom' => 'ABENA', 'prenom' => 'Pauline', 'telephone' => '677123456', 'lien' => 'mere']],
    ])->assertCreated()->json('data');
});

function enTantQuePho($u): void
{
    Sanctum::actingAs($u);
    nouvelleDemande();
}

function envoyerPho(int $eleveId, ?UploadedFile $fichier, string $ecole = 'etoiles'): TestResponse
{
    return test()->post("/api/v1/{$ecole}/eleves/{$eleveId}/photo", ['photo' => $fichier], ['Accept' => 'application/json']);
}

function cheminPho(int $eleveId): ?string
{
    return Eleve::withoutGlobalScopes()->whereKey($eleveId)->value('photo_chemin');
}

it('enregistre une photo et l’indique sur la fiche, sans la rendre obligatoire', function () {
    expect($this->eleve['a_photo'])->toBeFalse();

    envoyerPho($this->eleve['id'], UploadedFile::fake()->image('marie.jpg', 300, 400))
        ->assertOk()->assertJsonPath('data.a_photo', true);

    $chemin = cheminPho($this->eleve['id']);
    expect($chemin)->toStartWith("etablissements/{$this->etoiles->id}/photos_eleves/")->toEndWith('.jpg')
        ->not->toContain('marie');
    Storage::disk(RangementFichiers::DISQUE_PRIVE)->assertExists($chemin);
    $this->getJson("/api/v1/etoiles/eleves/{$this->eleve['id']}")->assertJsonPath('data.a_photo', true);
});

it('accepte PNG et WEBP et choisit l’extension d’après le contenu', function (string $nom, string $extension) {
    envoyerPho($this->eleve['id'], UploadedFile::fake()->image($nom, 200, 200))->assertOk();

    expect(cheminPho($this->eleve['id']))->toEndWith(".{$extension}");
})->with([['photo.png', 'png'], ['photo.webp', 'webp']]);

it('refuse ce qui n’est pas une vraie image de moins de 2 Mo', function (callable $fichier, string $message) {
    envoyerPho($this->eleve['id'], $fichier())->assertUnprocessable()->assertJsonValidationErrors(['photo' => $message]);

    expect(cheminPho($this->eleve['id']))->toBeNull();
    expect(Storage::disk(RangementFichiers::DISQUE_PRIVE)->allFiles())->toBe([]);
})->with([
    'rien' => [fn () => null, 'Choisissez une photo.'],
    'trop lourde' => [fn () => UploadedFile::fake()->image('grande.jpg', 400, 400)->size(2049), 'La photo ne doit pas dépasser 2 Mo.'],
    'un PDF' => [fn () => UploadedFile::fake()->create('fiche.pdf', 10, 'application/pdf'), 'La photo doit être une image JPG, PNG ou WEBP.'],
    'un SVG' => [fn () => UploadedFile::fake()->createWithContent('logo.svg', '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'La photo doit être une image JPG, PNG ou WEBP.'],
    'un faux JPG' => [fn () => UploadedFile::fake()->createWithContent('piege.jpg', '<?php echo "pirate"; ?>'), 'La photo doit être une image JPG, PNG ou WEBP.'],
    'un GIF' => [fn () => UploadedFile::fake()->image('anime.gif', 100, 100), 'La photo doit être une image JPG, PNG ou WEBP.'],
]);

it('remplace la photo et supprime l’ancien fichier', function () {
    envoyerPho($this->eleve['id'], UploadedFile::fake()->image('a.jpg', 200, 200))->assertOk();
    $ancien = cheminPho($this->eleve['id']);

    envoyerPho($this->eleve['id'], UploadedFile::fake()->image('b.png', 200, 200))->assertOk();
    $nouveau = cheminPho($this->eleve['id']);

    expect($nouveau)->not->toBe($ancien);
    Storage::disk(RangementFichiers::DISQUE_PRIVE)->assertMissing($ancien)->assertExists($nouveau);
});

it('retire la photo : la fiche redevient sans photo et le fichier disparaît', function () {
    envoyerPho($this->eleve['id'], UploadedFile::fake()->image('a.jpg', 200, 200))->assertOk();
    $chemin = cheminPho($this->eleve['id']);

    $this->deleteJson("/api/v1/etoiles/eleves/{$this->eleve['id']}/photo")->assertNoContent();

    expect(cheminPho($this->eleve['id']))->toBeNull();
    Storage::disk(RangementFichiers::DISQUE_PRIVE)->assertMissing($chemin);
    $this->getJson("/api/v1/etoiles/eleves/{$this->eleve['id']}/photo")->assertNotFound();
    // Retirer une photo absente ne casse rien.
    $this->deleteJson("/api/v1/etoiles/eleves/{$this->eleve['id']}/photo")->assertNoContent();
});

it('montre la photo au personnel autorisé, en téléchargement sûr', function () {
    envoyerPho($this->eleve['id'], UploadedFile::fake()->image('a.jpg', 200, 200))->assertOk();

    $reponse = $this->get("/api/v1/etoiles/eleves/{$this->eleve['id']}/photo")->assertOk();

    expect($reponse->headers->get('Content-Security-Policy'))->toBe("default-src 'none'; sandbox")
        ->and($reponse->headers->get('X-Content-Type-Options'))->toBe('nosniff')
        ->and($reponse->headers->get('Content-Disposition'))->toContain('Photo - ABENA Marie.jpg');
});

it('montre la photo au parent qui a l’accès à l’espace parent, et à lui seul', function () {
    envoyerPho($this->eleve['id'], UploadedFile::fake()->image('a.jpg', 200, 200))->assertOk();
    $parent = membreDe($this->etoiles, 'parent');
    $autreParent = membreDe($this->etoiles, 'parent');
    $tuteurId = $this->eleve['tuteur_principal']['id'];
    Tuteur::withoutGlobalScopes()->whereKey($tuteurId)->update(['utilisateur_id' => $parent->id]);

    // Lien sans accès à l'espace parent : refusé.
    DB::table('eleve_tuteurs')->where('tuteur_id', $tuteurId)->update(['acces_espace_parent' => false]);
    enTantQuePho($parent);
    $this->get("/api/v1/etoiles/eleves/{$this->eleve['id']}/photo")->assertNotFound();

    DB::table('eleve_tuteurs')->where('tuteur_id', $tuteurId)->update(['acces_espace_parent' => true]);
    enTantQuePho($parent);
    $this->get("/api/v1/etoiles/eleves/{$this->eleve['id']}/photo")->assertOk();

    enTantQuePho($autreParent);
    $this->get("/api/v1/etoiles/eleves/{$this->eleve['id']}/photo")->assertNotFound();

    // Le parent ne peut ni changer ni retirer la photo.
    enTantQuePho($parent);
    envoyerPho($this->eleve['id'], UploadedFile::fake()->image('b.jpg', 200, 200))->assertForbidden();
    $this->deleteJson("/api/v1/etoiles/eleves/{$this->eleve['id']}/photo")->assertForbidden();
});

it('cache la photo aux autres écoles et aux personnes sans le droit', function () {
    envoyerPho($this->eleve['id'], UploadedFile::fake()->image('a.jpg', 200, 200))->assertOk();

    nouvelleDemande();
    $autre = membreDe($this->lundi, 'administrateur');
    enTantQuePho($autre);
    $this->get("/api/v1/lundi/eleves/{$this->eleve['id']}/photo")->assertNotFound();
    envoyerPho($this->eleve['id'], UploadedFile::fake()->image('b.jpg', 200, 200), 'lundi')->assertNotFound();

    nouvelleDemande();
    $professeur = membreDe($this->etoiles, 'professeur');
    enTantQuePho($professeur);
    $this->get("/api/v1/etoiles/eleves/{$this->eleve['id']}/photo")->assertNotFound();
});

it('refuse la photo sans personne connectée', function () {
    $this->app['auth']->forgetGuards();
    $this->getJson("/api/v1/etoiles/eleves/{$this->eleve['id']}/photo")->assertUnauthorized();
});

it('redessine l’image : ce qui est collé après les pixels ne reste pas', function () {
    $image = imagecreatetruecolor(120, 120);
    ob_start();
    imagejpeg($image);
    $piege = ob_get_clean()."\n<?php echo 'pirate'; ?><script>alert(1)</script>";
    imagedestroy($image);

    envoyerPho($this->eleve['id'], UploadedFile::fake()->createWithContent('piege.jpg', $piege))->assertOk();

    $contenu = Storage::disk(RangementFichiers::DISQUE_PRIVE)->get(cheminPho($this->eleve['id']));
    expect($contenu)->not->toContain('<?php')->not->toContain('<script')
        ->and(getimagesizefromstring($contenu)[2])->toBe(IMAGETYPE_JPEG);
});

it('refuse une image trop grande en pixels', function () {
    envoyerPho($this->eleve['id'], UploadedFile::fake()->image('immense.png', 4001, 60))
        ->assertUnprocessable()->assertJsonValidationErrors(['photo' => 'La photo doit mesurer entre 50 et 4000 pixels de côté.']);
});
