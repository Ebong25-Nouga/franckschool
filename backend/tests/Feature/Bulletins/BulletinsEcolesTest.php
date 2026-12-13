<?php

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Bulletins\Lecture\LecteurBulletin;
use App\Domaines\Bulletins\Lecture\LecteurTesseract;
use App\Domaines\Bulletins\Lecture\MotLu;
use App\Domaines\Bulletins\Lecture\TrouverZones;
use App\Domaines\Bulletins\Modeles\ModeleBulletin;
use App\Socle\Fichiers\RangementFichiers;
use Illuminate\Database\QueryException;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Process;
use Illuminate\Support\Facades\Storage;
use Illuminate\Testing\TestResponse;
use Laravel\Sanctum\Sanctum;

/*
 * Bulletins des écoles (décision 081) : le Super Admin importe le bulletin
 * d'UNE école, le serveur le lit (Tesseract, sans intelligence artificielle),
 * montre le rendu avec un élève d'exemple, puis « Valider » : seule la
 * secrétaire de cette école reçoit ce bulletin. Numéros inventés.
 */

beforeEach(function () {
    preparerCatalogue();
    Storage::fake(RangementFichiers::DISQUE_PRIVE);
    $this->etoiles = creerEcole(['nom' => 'Collège Les Étoiles', 'slug' => 'etoiles', 'code' => 'CBE', 'type' => 'secondaire_general', 'sous_systeme' => 'francophone']);
    $this->lundi = creerEcole(['nom' => 'Lycée du Lundi', 'slug' => 'lundi', 'code' => 'LDL', 'type' => 'secondaire_general', 'sous_systeme' => 'francophone']);
    $this->super = Utilisateur::factory()->superAdmin()->create()->fresh();
});

// ─── Outils du test ───────────────────────────────────────────────────────

function enTantQueBlt(Utilisateur $u): void
{
    Sanctum::actingAs($u);
    nouvelleDemande();
}

function importerBlt(int $ecoleId, ?UploadedFile $fichier): TestResponse
{
    return test()->post("/api/v1/plateforme/bulletins-ecoles/{$ecoleId}", ['fichier' => $fichier], ['Accept' => 'application/json']);
}

function droitBlt(Utilisateur $u, string $code): void
{
    DB::table('utilisateur_permissions')->insert([
        'etablissement_id' => $u->etablissement_id, 'utilisateur_id' => $u->id,
        'permission_id' => DB::table('permissions')->where('code', $code)->value('id'),
    ]);
}

/** Lecteur factice : renvoie toujours les mêmes mots (pas besoin de Tesseract). */
function lecteurFactice(array $mots): void
{
    app()->instance(LecteurBulletin::class, new class($mots) implements LecteurBulletin
    {
        public function __construct(private array $mots) {}

        public function lire(string $cheminImage): array
        {
            return $this->mots;
        }
    });
}

/** Les mots d'un bulletin simple, tels qu'un lecteur les rendrait (A4 : 1240 × 1754). */
function motsBlt(): array
{
    return [
        new MotLu('Nom', 80, 250, 70, 30), new MotLu('et', 160, 250, 30, 30), new MotLu('prénoms', 200, 250, 130, 30), new MotLu(':', 335, 250, 8, 30),
        new MotLu('Matricule', 800, 250, 150, 30), new MotLu(':', 955, 250, 8, 30),
        new MotLu('Classe', 80, 320, 110, 30), new MotLu(':', 195, 320, 8, 30),
        new MotLu('Matières', 100, 450, 140, 30), new MotLu('Note', 700, 450, 80, 30), new MotLu('Coef', 900, 450, 80, 30),
        new MotLu('Moyenne', 80, 1050, 140, 30), new MotLu('générale', 230, 1050, 140, 30), new MotLu(':', 375, 1050, 8, 30),
        new MotLu('Rang', 800, 1050, 80, 30), new MotLu(':', 885, 1050, 8, 30),
    ];
}

/** Un vrai bulletin vide, dessiné en PNG : étiquettes et tableau à 8 lignes. */
function imageBulletinBlt(): string
{
    $image = imagecreatetruecolor(1240, 1754);
    imagefill($image, 0, 0, imagecolorallocate($image, 255, 255, 255));
    $noir = imagecolorallocate($image, 0, 0, 0);
    $police = resource_path('polices/DejaVuSans.ttf');
    $ecrire = fn (string $texte, int $x, int $y) => imagettftext($image, 21, 0, $x, $y, $noir, $police, $texte);

    $ecrire('BULLETIN DE NOTES', 420, 120);
    $ecrire('Nom et prénoms :', 80, 280);
    $ecrire('Matricule :', 800, 280);
    $ecrire('Classe :', 80, 350);
    $ecrire('Matières', 100, 478);
    $ecrire('Note', 700, 478);
    $ecrire('Coef', 900, 478);
    imagesetthickness($image, 3);
    foreach ([430, 500, 560, 620, 680, 740, 800, 860, 920, 980] as $y) {
        imageline($image, 80, $y, 1160, $y, $noir);
    }
    $ecrire('Moyenne générale :', 80, 1080);
    $ecrire('Rang :', 800, 1080);

    ob_start();
    imagepng($image);

    return (string) ob_get_clean();
}

/** Un petit PDF écrit à la main (police Helvetica, sans accent). */
function pdfBulletinBlt(): string
{
    $flux = 'BT /F1 26 Tf 50 770 Td (Nom et prenoms :) Tj ET '
        .'BT /F1 26 Tf 50 720 Td (Classe :) Tj ET '
        .'BT /F1 22 Tf 60 620 Td (Matieres) Tj 300 0 Td (Note) Tj 120 0 Td (Coef) Tj ET '
        .'BT /F1 22 Tf 50 200 Td (Moyenne generale :) Tj ET '
        .'BT /F1 22 Tf 350 200 Td (Rang :) Tj ET';
    $objets = [
        '<< /Type /Catalog /Pages 2 0 R >>',
        '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
        '<< /Length '.strlen($flux)." >>\nstream\n{$flux}\nendstream",
        '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ];

    $pdf = "%PDF-1.4\n";
    $positions = [];
    foreach ($objets as $i => $objet) {
        $positions[] = strlen($pdf);
        $pdf .= ($i + 1)." 0 obj\n{$objet}\nendobj\n";
    }
    $xref = strlen($pdf);
    $pdf .= 'xref
0 '.(count($objets) + 1)."\n0000000000 65535 f \n";
    foreach ($positions as $position) {
        $pdf .= sprintf("%010d 00000 n \n", $position);
    }

    return $pdf.'trailer << /Size '.(count($objets) + 1)." /Root 1 0 R >>\nstartxref\n{$xref}\n%%EOF\n";
}

function tesseractPresent(): bool
{
    return Process::run(['which', 'tesseract'])->successful();
}

// ─── Lecture réelle par Tesseract ─────────────────────────────────────────

it('lit un vrai bulletin PNG avec Tesseract et trouve où écrire chaque donnée', function () {
    enTantQueBlt($this->super);

    $reponse = importerBlt($this->etoiles->id, UploadedFile::fake()->createWithContent('bulletin-etoiles.png', imageBulletinBlt()))
        ->assertCreated()
        ->assertJsonPath('data.statut', 'a_valider')
        ->assertJsonPath('data.version', 1)
        ->assertJsonPath('data.largeur', 1240)
        ->assertJsonPath('data.a_un_rendu', true)
        ->json('data');

    expect($reponse['trouves'])->toContain('nom', 'matricule', 'classe', 'moyenne', 'rang', 'tableau')
        ->and($reponse['manquants'])->toBe([]);

    $modele = ModeleBulletin::withoutGlobalScopes()->findOrFail($reponse['id']);
    $nom = $modele->zones['champs']['nom'];
    // Après « Nom et prénoms : », avant « Matricule ».
    expect($nom['x'])->toBeGreaterThan(250)->toBeLessThan(450)
        ->and($nom['x'] + $nom['l'])->toBeLessThan(800)
        ->and($modele->zones['tableau']['lignes'])->toHaveCount(8)
        ->and(array_keys($modele->zones['tableau']['colonnes']))->toEqualCanonicalizing(['matiere', 'note', 'coef']);

    foreach ([$modele->fichier_chemin, $modele->fond_chemin, $modele->rendu_chemin] as $chemin) {
        expect($chemin)->toStartWith("etablissements/{$this->etoiles->id}/modeles_bulletin/")->not->toContain('etoiles');
        Storage::disk(RangementFichiers::DISQUE_PRIVE)->assertExists($chemin);
    }
})->skip(fn () => ! tesseractPresent(), 'Tesseract n\'est pas installé sur cette machine.');

it('lit aussi un bulletin PDF (première page)', function () {
    enTantQueBlt($this->super);

    $reponse = importerBlt($this->etoiles->id, UploadedFile::fake()->createWithContent('bulletin.pdf', pdfBulletinBlt()))
        ->assertCreated()->json('data');

    expect($reponse['fichier_type'])->toBe('pdf')
        ->and($reponse['statut'])->toBe('a_valider')
        ->and($reponse['trouves'])->toContain('nom', 'classe', 'tableau')
        // A4 à 150 points par pouce : 1240 × 1754 (à un pixel près).
        ->and($reponse['largeur'])->toBe(1240)
        ->and($reponse['hauteur'])->toBeGreaterThanOrEqual(1753)->toBeLessThanOrEqual(1755);
})->skip(fn () => ! tesseractPresent(), 'Tesseract n\'est pas installé sur cette machine.');

it('lit la sortie de Tesseract mot par mot et écarte les mots douteux', function () {
    $tsv = "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext\n"
        ."5\t1\t1\t1\t1\t1\t80\t250\t70\t30\t96.1\tNom\n"
        ."5\t1\t1\t1\t1\t2\t400\t250\t20\t30\t12.0\t~\n"
        ."4\t1\t1\t1\t1\t0\t80\t250\t300\t30\t-1\t\n";

    $mots = LecteurTesseract::depuisTsv($tsv);

    expect($mots)->toHaveCount(1)
        ->and([$mots[0]->texte, $mots[0]->x, $mots[0]->y, $mots[0]->l, $mots[0]->h])->toBe(['Nom', 80, 250, 70, 30]);
});

// ─── Règles fixes de placement ────────────────────────────────────────────

it('place chaque donnée à droite de son étiquette, sans déborder sur la suivante', function () {
    $resultat = app(TrouverZones::class)->trouver(motsBlt(), 1240, 1754);
    $champs = $resultat['zones']['champs'];

    // « Nom et prénoms : » est sauté en entier ; on s'arrête avant « Matricule ».
    expect($champs['nom']['x'])->toBe(343 + 15)
        ->and($champs['nom']['x'] + $champs['nom']['l'])->toBe(800 - 15)
        ->and($champs['classe']['x'])->toBe(203 + 15)
        // « Moyenne générale » : la donnée vient après « générale : ».
        ->and($champs['moyenne']['x'])->toBe(383 + 15)
        ->and($resultat['manquants'])->toBe([])
        ->and($resultat['zones']['tableau']['colonnes']['note'])->toBe(['x' => 693, 'l' => 900 - 15 - 693]);
});

it('dit ce qui manque quand le bulletin ne contient pas les étiquettes attendues', function () {
    $resultat = app(TrouverZones::class)->trouver([new MotLu('Bonjour', 80, 80, 140, 30)], 1240, 1754);

    expect($resultat['trouves'])->toBe([])
        ->and($resultat['manquants'])->toBe(['nom', 'classe', 'moyenne', 'rang', 'tableau']);
});

// ─── Import et validation ─────────────────────────────────────────────────

it('ne permet pas de valider un bulletin que le serveur n\'a pas su lire', function () {
    lecteurFactice([]);
    enTantQueBlt($this->super);

    $modele = importerBlt($this->etoiles->id, UploadedFile::fake()->image('flou.jpg', 1240, 1754))
        ->assertCreated()
        ->assertJsonPath('data.statut', 'lecture_incomplete')
        ->assertJsonPath('data.a_un_rendu', false)
        ->assertJsonPath('data.manquants', ['nom', 'classe', 'moyenne', 'rang', 'tableau'])
        ->json('data');

    $this->postJson("/api/v1/plateforme/bulletins-ecoles/modeles/{$modele['id']}/valider")
        ->assertConflict()
        ->assertJsonPath('message', 'Le serveur n\'a pas trouvé le nom et le tableau des matières sur ce bulletin : importez un fichier plus net.');
    $this->getJson("/api/v1/plateforme/bulletins-ecoles/modeles/{$modele['id']}/rendu")->assertNotFound();
});

it('valide le bulletin pour cette école seulement et garde l\'ancien comme « remplacé »', function () {
    lecteurFactice(motsBlt());
    enTantQueBlt($this->super);

    $v1 = importerBlt($this->etoiles->id, UploadedFile::fake()->image('v1.png', 1240, 1754))->assertCreated()->json('data');
    $this->postJson("/api/v1/plateforme/bulletins-ecoles/modeles/{$v1['id']}/valider")->assertOk()->assertJsonPath('data.statut', 'valide');

    $v2 = importerBlt($this->etoiles->id, UploadedFile::fake()->image('v2.png', 1240, 1754))->assertCreated()->assertJsonPath('data.version', 2)->json('data');
    $this->postJson("/api/v1/plateforme/bulletins-ecoles/modeles/{$v2['id']}/valider")->assertOk();
    $this->postJson("/api/v1/plateforme/bulletins-ecoles/modeles/{$v1['id']}/valider")->assertConflict();

    $versions = $this->getJson("/api/v1/plateforme/bulletins-ecoles/{$this->etoiles->id}")->assertOk()->json('data');
    expect(collect($versions)->pluck('statut', 'version')->all())->toBe([2 => 'valide', 1 => 'remplace']);

    $ecoles = collect($this->getJson('/api/v1/plateforme/bulletins-ecoles')->assertOk()->json('data'))->keyBy('slug');
    expect($ecoles['etoiles']['version_validee'])->toBe(2)
        ->and($ecoles['lundi']['version_validee'])->toBeNull();
});

it('donne le bulletin validé à la secrétaire de cette école, pas aux autres écoles', function () {
    lecteurFactice(motsBlt());
    enTantQueBlt($this->super);
    $modele = importerBlt($this->etoiles->id, UploadedFile::fake()->image('v1.png', 1240, 1754))->json('data');
    $this->postJson("/api/v1/plateforme/bulletins-ecoles/modeles/{$modele['id']}/valider")->assertOk();

    $secretaire = membreDe($this->etoiles, 'secretaire', ['nom' => 'MBALLA', 'prenom' => 'Rose', 'telephone' => '699111222']);
    droitBlt($secretaire, 'bulletins');
    enTantQueBlt($secretaire);
    $this->getJson('/api/v1/etoiles/modele-bulletin')->assertOk()
        ->assertJsonPath('data.version', 1)
        ->assertJsonPath('data.largeur', 1240)
        ->assertJsonStructure(['data' => ['champs' => ['nom', 'classe', 'moyenne', 'rang'], 'tableau' => ['colonnes', 'lignes']]]);
    $this->get('/api/v1/etoiles/modele-bulletin/fond')->assertOk()->assertHeader('Cache-Control', 'max-age=0, no-store, private');

    nouvelleDemande();
    $autre = membreDe($this->lundi, 'secretaire', ['telephone' => '655000111']);
    droitBlt($autre, 'bulletins');
    enTantQueBlt($autre);
    $this->getJson('/api/v1/lundi/modele-bulletin')->assertOk()->assertJsonPath('data', null);
    $this->get('/api/v1/lundi/modele-bulletin/fond')->assertNotFound();
});

it('refuse le bulletin aux comptes sans le droit « bulletins »', function () {
    $prof = membreDe($this->etoiles, 'professeur', ['telephone' => '677123456']);
    enTantQueBlt($prof);

    $this->getJson('/api/v1/etoiles/modele-bulletin')->assertForbidden();
});

it('réserve la page au Super Admin', function () {
    enTantQueBlt(membreDe($this->etoiles, 'administrateur', ['telephone' => '677123456']));

    $this->getJson('/api/v1/plateforme/bulletins-ecoles')->assertForbidden();
    importerBlt($this->etoiles->id, UploadedFile::fake()->image('v1.png', 1240, 1754))->assertForbidden();
    expect(ModeleBulletin::withoutGlobalScopes()->count())->toBe(0);
});

it('refuse ce qui n\'est pas un vrai PDF, PNG ou JPG de 10 Mo au plus', function (callable $fichier, string $message) {
    lecteurFactice(motsBlt());
    enTantQueBlt($this->super);

    importerBlt($this->etoiles->id, $fichier())->assertUnprocessable()->assertJsonValidationErrors(['fichier' => $message]);

    expect(ModeleBulletin::withoutGlobalScopes()->count())->toBe(0)
        ->and(Storage::disk(RangementFichiers::DISQUE_PRIVE)->allFiles())->toBe([]);
})->with([
    'rien' => [fn () => null, 'Choisissez le bulletin à importer.'],
    'trop lourd' => [fn () => UploadedFile::fake()->create('gros.pdf', 10241, 'application/pdf'), 'Le bulletin ne doit pas dépasser 10 Mo.'],
    'un SVG' => [fn () => UploadedFile::fake()->createWithContent('b.svg', '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'), 'Le bulletin doit être un PDF, une image PNG ou une image JPG.'],
    'un faux PNG' => [fn () => UploadedFile::fake()->createWithContent('piege.png', '<?php echo "pirate"; ?>'), 'Le bulletin doit être un PDF, une image PNG ou une image JPG.'],
    'un faux PDF' => [fn () => UploadedFile::fake()->createWithContent('abime.pdf', "%PDF-1.4\nrien du tout"), 'Ce PDF n\'a pas pu être ouvert. Essayez une image PNG ou JPG.'],
]);

it('montre au Super Admin le fichier importé et le rendu du serveur', function () {
    lecteurFactice(motsBlt());
    enTantQueBlt($this->super);
    $modele = importerBlt($this->etoiles->id, UploadedFile::fake()->image('v1.png', 1240, 1754))->json('data');

    $this->get("/api/v1/plateforme/bulletins-ecoles/modeles/{$modele['id']}/fichier")->assertOk();
    $this->get("/api/v1/plateforme/bulletins-ecoles/modeles/{$modele['id']}/rendu")->assertOk();
    $this->get("/api/v1/plateforme/bulletins-ecoles/modeles/{$modele['id']}/fond")->assertNotFound();
    $this->get('/api/v1/plateforme/bulletins-ecoles/modeles/999999/rendu')->assertNotFound();
});

it('garantit dans la base une seule version validée par école', function () {
    lecteurFactice(motsBlt());
    enTantQueBlt($this->super);
    $v1 = importerBlt($this->etoiles->id, UploadedFile::fake()->image('v1.png', 1240, 1754))->json('data');
    $v2 = importerBlt($this->etoiles->id, UploadedFile::fake()->image('v2.png', 1240, 1754))->json('data');
    $this->postJson("/api/v1/plateforme/bulletins-ecoles/modeles/{$v1['id']}/valider")->assertOk();

    expect(fn () => DB::table('modeles_bulletin')->where('id', $v2['id'])->update(['statut' => 'valide', 'valide_at' => now()]))
        ->toThrow(QueryException::class);
});

// ─── Protections ajoutées après la relecture ──────────────────────────────

it('refuse une image qui n\'a pas la forme d\'une page (protection de la mémoire)', function () {
    lecteurFactice(motsBlt());
    enTantQueBlt($this->super);

    importerBlt($this->etoiles->id, UploadedFile::fake()->image('bande.png', 300, 4000))
        ->assertUnprocessable()
        ->assertJsonValidationErrors(['fichier' => 'Le bulletin doit avoir la forme d\'une page (A4 par exemple) et 5000 pixels de côté au plus.']);
    expect(Storage::disk(RangementFichiers::DISQUE_PRIVE)->allFiles())->toBe([]);
});

it('ne lit qu\'un bulletin à la fois sur le serveur', function () {
    lecteurFactice(motsBlt());
    enTantQueBlt($this->super);
    $verrou = Cache::lock('bulletins-import', 120);
    $verrou->get();

    importerBlt($this->etoiles->id, UploadedFile::fake()->image('v1.png', 1240, 1754))
        ->assertConflict()->assertJsonPath('message', 'Un autre bulletin est en cours de lecture. Réessayez dans une minute.');

    $verrou->release();
    importerBlt($this->etoiles->id, UploadedFile::fake()->image('v1.png', 1240, 1754))->assertCreated();
});

it('refuse de valider une version plus ancienne que celle déjà validée', function () {
    lecteurFactice(motsBlt());
    enTantQueBlt($this->super);
    $v1 = importerBlt($this->etoiles->id, UploadedFile::fake()->image('v1.png', 1240, 1754))->json('data');
    $v2 = importerBlt($this->etoiles->id, UploadedFile::fake()->image('v2.png', 1240, 1754))->json('data');
    $this->postJson("/api/v1/plateforme/bulletins-ecoles/modeles/{$v2['id']}/valider")->assertOk();

    $this->postJson("/api/v1/plateforme/bulletins-ecoles/modeles/{$v1['id']}/valider")
        ->assertConflict()
        ->assertJsonPath('message', 'Une version plus récente de ce bulletin est déjà validée : importez le bulletin à nouveau.');
});

it('ne prend pas « Nom de l\'établissement » pour le nom de l\'élève, ni un mot « Matières » seul pour le tableau', function () {
    $mots = [
        new MotLu('Nom', 80, 100, 70, 30), new MotLu('de', 160, 100, 40, 30), new MotLu('l\'établissement', 210, 100, 220, 30), new MotLu(':', 435, 100, 8, 30),
        new MotLu('Matières', 500, 180, 140, 30), new MotLu('enseignées', 650, 180, 160, 30),
        new MotLu('Nom', 80, 250, 70, 30), new MotLu(':', 155, 250, 8, 30),
    ];

    $resultat = app(TrouverZones::class)->trouver($mots, 1240, 1754);

    expect($resultat['zones']['champs']['nom']['y'])->toBeGreaterThan(200)
        ->and($resultat['zones']['tableau'])->toBeNull()
        ->and($resultat['manquants'])->toContain('tableau');
});
