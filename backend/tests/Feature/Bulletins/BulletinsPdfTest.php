<?php

use App\Domaines\Bulletins\Actions\GarderPdfBulletin;
use App\Domaines\Bulletins\Modeles\Bulletin;
use App\Domaines\Bulletins\Modeles\ModeleBulletin;
use App\Domaines\Bulletins\Pdf\FabriquerPdfBulletin;
use App\Socle\Fichiers\RangementFichiers;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Tests\Outils\EcoleAvecCours;

require_once __DIR__.'/../../Outils/bulletins.php';

/*
 * Lot 4c, étape 3 — le bulletin en PDF (dompdf).
 * Règles : une page par élève, jamais deux ; au moins 15 lignes de matières ;
 * le bulletin importé de l'école s'il convient, sinon le bulletin standard.
 */

uses(EcoleAvecCours::class);

beforeEach(function () {
    Storage::fake(RangementFichiers::DISQUE_PRIVE);
    $this->preparerEcoleAvecCours();
    bnPreparerPeriodes();
});

/** Nombre de pages d'un PDF (objets « /Type /Page », pas « /Pages »). */
function pdfPages(string $pdf): int
{
    return preg_match_all('#/Type\s*/Page[^s]#', $pdf);
}

/** @return list<Bulletin> les bulletins de la classe, dans l'ordre des élèves */
function pdfBulletins(string $statut = 'brouillon'): array
{
    return ecole()->dans(test()->etoiles->id, fn () => Bulletin::where('statut', $statut)->orderBy('id')->get()->all());
}

/** Ajoute des matières à la 4e A (coefficient 1), avec leurs relevés validés du trimestre 1. */
function pdfAjouterMatieres(int $nombre): void
{
    $t = test();
    foreach (range(1, $nombre) as $i) {
        $code = 'MZ'.chr(64 + intdiv($i - 1, 26) + 1).chr(65 + ($i - 1) % 26);   // MZAA, MZAB…
        DB::table('matieres')->insert([
            'etablissement_id' => $t->etoiles->id, 'classe_id' => $t->quatriemeA['id'], 'code' => $code,
            'nom' => "Matière numéro {$i}", 'coefficient' => 1, 'groupe' => 2, 'ordre_affichage' => 10 + $i,
            'created_at' => now(), 'updated_at' => now(),
        ]);
        bnReleve($code, 1, ['Luc' => 12, 'Marie' => 11, 'Paul' => 9]);
        bnReleve($code, 2, ['Luc' => 12, 'Marie' => 11, 'Paul' => 9]);
    }
}

/** Bulletin importé et validé de l'école : fond PNG 1240 × 1754 et ses zones. */
function pdfModeleImporte(int $lignes): ModeleBulletin
{
    $t = test();
    $image = imagecreatetruecolor(124, 175);
    imagefill($image, 0, 0, imagecolorallocate($image, 255, 255, 255));
    ob_start();
    imagepng($image);
    $png = (string) ob_get_clean();
    $fond = RangementFichiers::nouveauChemin($t->etoiles->id, ModeleBulletin::CATEGORIE, 'png');
    Storage::disk(RangementFichiers::DISQUE_PRIVE)->put($fond, $png);

    return ecole()->dans($t->etoiles->id, function () use ($fond, $lignes) {
        $modele = ModeleBulletin::create([
            'version' => 1, 'fichier_chemin' => $fond, 'fichier_nom' => 'bulletin.png', 'fichier_type' => 'png', 'fichier_taille' => 100,
            'fond_chemin' => $fond, 'largeur' => 1240, 'hauteur' => 1754, 'statut' => ModeleBulletin::A_VALIDER,
            'zones' => [
                'champs' => ['nom' => ['x' => 300, 'y' => 250, 'l' => 800, 'h' => 40], 'moyenne' => ['x' => 300, 'y' => 1500, 'l' => 200, 'h' => 40]],
                'tableau' => [
                    'colonnes' => ['matiere' => ['x' => 100, 'l' => 600], 'note' => ['x' => 720, 'l' => 150], 'coef' => ['x' => 900, 'l' => 100]],
                    'lignes' => array_map(fn (int $i) => ['y' => 500 + 50 * $i, 'h' => 45], range(0, $lignes - 1)),
                ],
            ],
        ]);
        $modele->forceFill(['statut' => ModeleBulletin::VALIDE, 'valide_at' => now()])->save();

        return $modele;
    });
}

it('fait un bulletin standard d\'une page avec au moins 15 lignes, et la mention BROUILLON avant publication', function () {
    bnTrimestreComplet();
    bnPreparer()->assertOk();

    $reponse = $this->get('/api/v1/etoiles/bulletins/'.bnIdDe('Luc').'/pdf')->assertOk();

    expect($reponse->headers->get('Content-Type'))->toBe('application/pdf')
        ->and($reponse->headers->get('Content-Disposition'))->toContain('Brouillon')
        ->and($reponse->headers->get('Cache-Control'))->toContain('no-store');
    $pdf = (string) $reponse->getContent();
    expect($pdf)->toStartWith('%PDF')->and(pdfPages($pdf))->toBe(1);

    $html = ecole()->dans($this->etoiles->id, fn () => app(FabriquerPdfBulletin::class)->html(collect([pdfBulletins()[0]]), null, true));
    expect($html)->toContain('ABENA Luc')->toContain('BROUILLON')->toContain('1er ex æquo')->toContain('13,00')
        ->and(substr_count($html, '<tr class="'))->toBe(FabriquerPdfBulletin::LIGNES_MIN);  // 2 matières + 13 lignes vides
});

it('garde tout sur une seule page même avec 30 matières', function () {
    bnTrimestreComplet();
    pdfAjouterMatieres(28);
    bnPreparer()->assertOk();

    $pdf = (string) $this->get('/api/v1/etoiles/bulletins/'.bnIdDe('Paul').'/pdf')->assertOk()->getContent();

    expect(pdfPages($pdf))->toBe(1);
});

it('fait le PDF de toute la classe, une page par élève', function () {
    bnTrimestreComplet();
    $url = "/api/v1/etoiles/bulletins/pdf?classe_id={$this->quatriemeA['id']}&trimestre_id={$this->trimestre1}";

    $this->getJson($url)->assertStatus(409);                       // rien de publié
    bnPreparer()->assertOk();
    expect(pdfPages((string) $this->get($url.'&statut=brouillon')->assertOk()->getContent()))->toBe(3);

    bnPublier()->assertOk();
    $reponse = $this->get($url)->assertOk();
    expect(pdfPages((string) $reponse->getContent()))->toBe(3)
        ->and($reponse->headers->get('Content-Disposition'))->toContain('Bulletins 4e A');
});

it('garde le PDF publié une seule fois, et le donne au parent de l\'élève seulement', function () {
    bnTrimestreComplet();
    bnPreparer()->assertOk();
    $brouillonMarie = bnIdDe('Marie');
    $urlParent = fn (string $prenom, int $id) => "/api/v1/etoiles/parent/eleves/{$this->eleves[$prenom]}/bulletins/{$id}/pdf";

    $this->connecter($this->parentMarie);
    $this->get($urlParent('Marie', $brouillonMarie))->assertNotFound();   // pas encore publié

    $this->connecter($this->admin);
    bnPublier()->assertOk();
    $idMarie = bnIdDe('Marie', 'publie');

    $this->connecter($this->parentMarie);
    $premier = $this->get($urlParent('Marie', $idMarie))->assertOk();
    expect(pdfPages($premier->streamedContent()))->toBe(1);

    $bulletin = DB::table('bulletins')->where('id', $idMarie)->first();
    $fichier = Storage::disk(RangementFichiers::DISQUE_PRIVE)->get($bulletin->fichier_chemin);
    expect($bulletin->fichier_chemin)->toStartWith("etablissements/{$this->etoiles->id}/bulletins/")
        ->and($bulletin->empreinte_sha256)->toBe(hash('sha256', $fichier));

    // La secrétaire reçoit le même fichier, sans nouvelle fabrication.
    $this->connecter($this->admin);
    expect($this->get("/api/v1/etoiles/bulletins/{$idMarie}/pdf")->assertOk()->streamedContent())->toBe($fichier)
        ->and(DB::table('bulletins')->where('id', $idMarie)->value('fichier_chemin'))->toBe($bulletin->fichier_chemin);

    // Le parent de Marie ne voit ni le bulletin de Luc, ni la route de l'école.
    $this->connecter($this->parentMarie);
    $idLuc = bnIdDe('Luc', 'publie');
    $this->get($urlParent('Luc', $idLuc))->assertNotFound();
    $this->get($urlParent('Marie', $idLuc))->assertNotFound();
    $this->get("/api/v1/etoiles/bulletins/{$idMarie}/pdf")->assertForbidden();
});

it('écrit sur le bulletin importé de l\'école quand il a assez de lignes', function () {
    $modele = pdfModeleImporte(15);
    bnTrimestreComplet();
    bnPreparer()->assertOk();

    expect(DB::table('bulletins')->where('id', bnIdDe('Luc'))->value('modele_bulletin_id'))->toBe($modele->id);
    $fabrique = app(FabriquerPdfBulletin::class);
    [$retenu, $html] = ecole()->dans($this->etoiles->id, function () use ($fabrique) {
        $bulletins = collect([pdfBulletins()[0]]);
        $retenu = $fabrique->modeleUtilisable($bulletins);

        return [$retenu, $fabrique->html($bulletins, $retenu, false)];
    });
    expect($retenu?->id)->toBe($modele->id)
        ->and($html)->toContain('data:image/png;base64,')->toContain('ABENA Luc')->toContain('Mathématiques')
        ->not->toContain('BROUILLON');

    $pdf = (string) $this->get('/api/v1/etoiles/bulletins/'.bnIdDe('Luc').'/pdf')->assertOk()->getContent();
    expect(pdfPages($pdf))->toBe(1);
});

it('reprend le bulletin standard si le bulletin importé n\'a pas assez de lignes', function () {
    pdfModeleImporte(1);                     // 1 ligne pour 2 matières
    bnTrimestreComplet();
    bnPreparer()->assertOk();

    $retenu = ecole()->dans($this->etoiles->id, fn () => app(FabriquerPdfBulletin::class)->modeleUtilisable(collect([pdfBulletins()[0]])));

    expect($retenu)->toBeNull();
});

it('ne donne pas les PDF à une autre école', function () {
    bnTrimestreComplet();
    bnPreparer()->assertOk();
    bnPublier()->assertOk();
    $id = bnIdDe('Luc', 'publie');

    nouvelleDemande();
    $this->connecter(membreDe($this->lundi, 'administrateur'));
    $this->get("/api/v1/lundi/bulletins/{$id}/pdf")->assertNotFound();
    $this->get("/api/v1/lundi/parent/eleves/{$this->eleves['Luc']}/bulletins/{$id}/pdf")->assertNotFound();
    expect(DB::table('bulletins')->where('id', $id)->value('fichier_chemin'))->toBeNull();
});

it('sort le bulletin dans la langue du lecteur et garde un officiel figé par langue', function () {
    bnTrimestreComplet();
    bnPreparer()->assertOk();
    $fabrique = app(FabriquerPdfBulletin::class);

    // Les étiquettes suivent la langue de l'écran.
    $fr = ecole()->dans($this->etoiles->id, fn () => $fabrique->html(collect([pdfBulletins()[0]]), null, false));
    expect($fr)->toContain('BULLETIN DE NOTES')->toContain('Matière')->toContain('Appréciation');

    app()->setLocale('en');
    $en = ecole()->dans($this->etoiles->id, fn () => $fabrique->html(collect([pdfBulletins()[0]]), null, false));
    expect($en)->toContain('REPORT CARD')->toContain('Subject')->toContain('Remark')
        ->not->toContain('BULLETIN DE NOTES')->not->toContain('Matière');
    app()->setLocale('fr');

    // Le bulletin officiel publié : un fichier figé par langue, chacun sa propre empreinte.
    bnPublier()->assertOk();
    $id = bnIdDe('Marie', 'publie');
    $garde = app(GarderPdfBulletin::class);

    $bulletin = ecole()->dans($this->etoiles->id, fn () => Bulletin::findOrFail($id));
    app()->setLocale('fr');
    ecole()->dans($this->etoiles->id, fn () => $garde->pour($bulletin, 'fr'));
    app()->setLocale('en');   // un parent anglophone télécharge
    ecole()->dans($this->etoiles->id, fn () => $garde->pour($bulletin->refresh(), 'en'));
    expect(app()->getLocale())->toBe('en');   // la langue de l'écran est remise après

    $b = DB::table('bulletins')->where('id', $id)->first();
    $fichierFr = Storage::disk(RangementFichiers::DISQUE_PRIVE)->get($b->fichier_chemin);
    $fichierEn = Storage::disk(RangementFichiers::DISQUE_PRIVE)->get($b->fichier_chemin_en);
    expect($b->fichier_chemin)->not->toBeNull()
        ->and($b->fichier_chemin_en)->not->toBeNull()->not->toBe($b->fichier_chemin)
        ->and($b->empreinte_sha256)->toBe(hash('sha256', $fichierFr))
        ->and($b->empreinte_sha256_en)->toBe(hash('sha256', $fichierEn))
        ->and($b->empreinte_sha256_en)->not->toBe($b->empreinte_sha256);

    app()->setLocale('fr');
});
