<?php

namespace App\Domaines\Bulletins\Actions;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Bulletins\Lecture\DessinerApercu;
use App\Domaines\Bulletins\Lecture\LecteurBulletin;
use App\Domaines\Bulletins\Lecture\LectureImpossible;
use App\Domaines\Bulletins\Lecture\MotLu;
use App\Domaines\Bulletins\Lecture\TrouverZones;
use App\Domaines\Bulletins\Modeles\ModeleBulletin;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Socle\Ecole\EcoleCourante;
use App\Socle\Fichiers\RangementFichiers;
use finfo;
use GdImage;
use Illuminate\Http\UploadedFile;
use Illuminate\Process\Exceptions\ProcessTimedOutException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Process;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use RuntimeException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;
use Throwable;

/**
 * Le Super Admin importe le bulletin d'une école (décision 081).
 *
 *  1. le fichier est gardé tel quel, sur le disque privé de l'école ;
 *  2. la 1re page devient une image de fond (PDF : outil pdftoppm) ;
 *  3. Tesseract lit les mots ; TrouverZones note où écrire chaque donnée ;
 *  4. DessinerApercu remplit l'image avec un élève d'exemple (case 2).
 *
 * Statut : « a_valider » si le nom et le tableau des matières sont trouvés,
 * sinon « lecture_incomplete » (pas de validation possible).
 */
final class ImporterBulletin
{
    /** Type lu dans le CONTENU du fichier, jamais dans son nom. */
    public const TYPES = ['application/pdf' => 'pdf', 'image/png' => 'png', 'image/jpeg' => 'jpg'];

    /** PDF : le plus grand côté de la page devient 1754 pixels (A4 : 1240 × 1754), quelle que soit sa taille. */
    private const COTE_PDF = 1754;

    private const LARGEUR_MIN = 1240;

    private const LARGEUR_MAX = 1754;

    /**
     * Protection de la mémoire, vérifiée AVANT d'ouvrir l'image : au plus
     * 12 millions de pixels (un A4 scanné à 300 points par pouce en a 8,7),
     * 5000 pixels de côté, et une forme proche d'une page (rapport ≤ 2).
     */
    private const PIXELS_MAX = 12_000_000;

    private const COTE_MAX = 5000;

    private const RAPPORT_MAX = 2.0;

    private const DELAI_PDF_SECONDES = 30;

    /** Une seule lecture à la fois sur le serveur : la lecture occupe le processeur. */
    private const VERROU = 'bulletins-import';

    private const VERROU_SECONDES = 120;

    public function __construct(
        private readonly EcoleCourante $ecole,
        private readonly LecteurBulletin $lecteur,
        private readonly TrouverZones $trouverZones,
        private readonly DessinerApercu $apercu,
    ) {}

    public static function typeReel(UploadedFile $fichier): ?string
    {
        $chemin = $fichier->getRealPath();
        if ($chemin === false) {
            return null;
        }

        return self::TYPES[(new finfo(FILEINFO_MIME_TYPE))->file($chemin)] ?? null;
    }

    public function importer(Etablissement $ecole, UploadedFile $fichier, Utilisateur $par): ModeleBulletin
    {
        $type = self::typeReel($fichier) ?? throw ValidationException::withMessages([
            'fichier' => __('Le bulletin doit être un PDF, une image PNG ou une image JPG.'),
        ]);

        $verrou = Cache::lock(self::VERROU, self::VERROU_SECONDES);
        if (! $verrou->get()) {
            throw new ConflictHttpException(__('Un autre bulletin est en cours de lecture. Réessayez dans une minute.'));
        }

        set_time_limit(self::VERROU_SECONDES);
        $dossier = sys_get_temp_dir().'/franckschool-bulletin-'.Str::uuid();
        File::ensureDirectoryExists($dossier, 0700);

        try {
            $fond = $this->imageDeFond($fichier, $type, $dossier);
            $cheminFond = "{$dossier}/fond.png";

            if (! imagepng($fond, $cheminFond)) {
                throw new RuntimeException('L\'image du bulletin n\'a pas pu être préparée.');
            }

            $lecture = $this->trouverZones->trouver($this->lireSansErreur($cheminFond), imagesx($fond), imagesy($fond), $fond);
            $lisible = array_diff(TrouverZones::INDISPENSABLES, $lecture['trouves']) === [];
            $rendu = $lisible ? $this->apercu->dessiner($fond, $lecture['zones']) : null;

            return $this->ecole->dans($ecole->id, fn () => $this->enregistrer(
                $ecole, $fichier, $type, $cheminFond, $rendu, $fond, $lecture, $lisible, $par,
            ));
        } finally {
            File::deleteDirectory($dossier);
            $verrou->release();
        }
    }

    /** @return list<MotLu> */
    private function lireSansErreur(string $cheminImage): array
    {
        try {
            return $this->lecteur->lire($cheminImage);
        } catch (LectureImpossible $e) {
            report($e);

            return [];
        }
    }

    private function imageDeFond(UploadedFile $fichier, string $type, string $dossier): GdImage
    {
        $source = (string) $fichier->getRealPath();

        if ($type === 'pdf') {
            $source = $this->pageDuPdf($source, $dossier);
        }

        $taille = @getimagesize($source);
        if ($taille === false || ! in_array($taille[2], [IMAGETYPE_PNG, IMAGETYPE_JPEG], true)) {
            throw ValidationException::withMessages(['fichier' => __('Ce fichier n\'a pas pu être ouvert comme bulletin.')]);
        }

        [$largeur, $hauteur] = [max(1, $taille[0]), max(1, $taille[1])];
        if ($largeur * $hauteur > self::PIXELS_MAX || max($largeur, $hauteur) > self::COTE_MAX
            || max($largeur / $hauteur, $hauteur / $largeur) > self::RAPPORT_MAX) {
            throw ValidationException::withMessages(['fichier' => __('Le bulletin doit avoir la forme d\'une page (A4 par exemple) et 5000 pixels de côté au plus.')]);
        }

        $image = @imagecreatefromstring((string) file_get_contents($source));
        if ($image === false) {
            throw ValidationException::withMessages(['fichier' => __('Ce fichier n\'a pas pu être ouvert comme bulletin.')]);
        }

        return $this->normaliser($image);
    }

    /** 1re page du PDF en PNG, taille bornée (-scale-to) : une page géante ne peut pas remplir la mémoire. */
    private function pageDuPdf(string $source, string $dossier): string
    {
        $refus = ValidationException::withMessages(['fichier' => __('Ce PDF n\'a pas pu être ouvert. Essayez une image PNG ou JPG.')]);

        try {
            $resultat = Process::timeout(self::DELAI_PDF_SECONDES)->path($dossier)->run([
                'pdftoppm', '-png', '-scale-to', (string) self::COTE_PDF, '-f', '1', '-l', '1', '-singlefile', $source, "{$dossier}/page",
            ]);
        } catch (ProcessTimedOutException) {
            throw $refus;
        }

        $page = "{$dossier}/page.png";
        if (! $resultat->successful() || ! is_file($page)) {
            throw $refus;
        }

        return $page;
    }

    /** Fond blanc (pas de transparence), couleurs vraies, largeur entre 1240 et 2480 pixels. */
    private function normaliser(GdImage $image): GdImage
    {
        $largeur = imagesx($image);
        $cible = max(self::LARGEUR_MIN, min(self::LARGEUR_MAX, $largeur));
        $hauteur = (int) round(imagesy($image) * $cible / $largeur);

        $propre = imagecreatetruecolor($cible, $hauteur);
        imagefill($propre, 0, 0, (int) imagecolorallocate($propre, 255, 255, 255));
        imagecopyresampled($propre, $image, 0, 0, 0, 0, $cible, $hauteur, $largeur, imagesy($image));

        return $propre;
    }

    /** @param array{zones: array<string, mixed>, trouves: list<string>, manquants: list<string>} $lecture */
    private function enregistrer(
        Etablissement $ecole, UploadedFile $fichier, string $type, string $cheminFond,
        ?GdImage $rendu, GdImage $fond, array $lecture, bool $lisible, Utilisateur $par,
    ): ModeleBulletin {
        $disque = Storage::disk(RangementFichiers::DISQUE_PRIVE);
        $chemins = [
            'fichier' => RangementFichiers::nouveauChemin($ecole->id, ModeleBulletin::CATEGORIE, $type),
            'fond' => RangementFichiers::nouveauChemin($ecole->id, ModeleBulletin::CATEGORIE, 'png'),
            'rendu' => $rendu === null ? null : RangementFichiers::nouveauChemin($ecole->id, ModeleBulletin::CATEGORIE, 'png'),
        ];

        try {
            self::ecrire($chemins['fichier'], fopen((string) $fichier->getRealPath(), 'rb'));
            self::ecrire($chemins['fond'], fopen($cheminFond, 'rb'));
            if ($rendu !== null && $chemins['rendu'] !== null) {
                self::ecrire($chemins['rendu'], self::enPng($rendu));
            }

            return DB::transaction(function () use ($ecole, $fichier, $type, $chemins, $fond, $lecture, $lisible, $par) {
                // Verrou sur l'école : deux imports en même temps ne prennent pas le même numéro.
                Etablissement::query()->whereKey($ecole->id)->lockForUpdate()->first();
                $version = (int) ModeleBulletin::query()->max('version') + 1;

                return ModeleBulletin::create([
                    'version' => $version,
                    'fichier_chemin' => $chemins['fichier'],
                    'fichier_nom' => self::nomPropre($fichier->getClientOriginalName()),
                    'fichier_type' => $type,
                    'fichier_taille' => (int) $fichier->getSize(),
                    'fond_chemin' => $chemins['fond'],
                    'rendu_chemin' => $chemins['rendu'],
                    'largeur' => imagesx($fond),
                    'hauteur' => imagesy($fond),
                    'zones' => $lecture['zones'] + ['trouves' => $lecture['trouves'], 'manquants' => $lecture['manquants']],
                    'statut' => $lisible ? ModeleBulletin::A_VALIDER : ModeleBulletin::LECTURE_INCOMPLETE,
                    'importe_par' => $par->id,
                ]);
            });
        } catch (Throwable $e) {
            try {
                $disque->delete(array_values(array_filter($chemins)));
            } catch (Throwable $nettoyage) {
                report($nettoyage);
            }

            throw $e;
        }
    }

    /** @param resource|string|false $contenu */
    private static function ecrire(string $chemin, mixed $contenu): void
    {
        $ecrit = $contenu !== false && Storage::disk(RangementFichiers::DISQUE_PRIVE)->put($chemin, $contenu);
        if (is_resource($contenu)) {
            fclose($contenu);
        }
        if (! $ecrit) {
            throw new RuntimeException("Le fichier du bulletin n'a pas pu être enregistré ({$chemin}).");
        }
    }

    /** Nom donné par l'ordinateur de l'utilisateur : UTF-8 valide, sans caractère de contrôle, 255 caractères au plus. */
    private static function nomPropre(string $nom): string
    {
        $nom = trim((string) preg_replace('/[\x00-\x1F\x7F]/u', '', mb_scrub($nom, 'UTF-8')));

        return mb_substr($nom === '' ? 'bulletin' : $nom, 0, 255);
    }

    private static function enPng(GdImage $image): string
    {
        ob_start();
        imagepng($image);

        return (string) ob_get_clean();
    }
}
