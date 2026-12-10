<?php

namespace App\Domaines\Eleves\Actions;

use App\Domaines\Eleves\Fichiers\PhotoEleve;
use App\Domaines\Eleves\Modeles\Eleve;
use App\Socle\Fichiers\RangementFichiers;
use finfo;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use InvalidArgumentException;
use RuntimeException;
use Throwable;

/**
 * Photo FACULTATIVE de l'élève (décision 074) : enregistrer, remplacer, retirer.
 *
 * Le fichier neuf est écrit d'abord ; la fiche est mise à jour sous verrou ;
 * l'ancien fichier n'est effacé qu'une fois la fiche enregistrée. Si la fiche
 * ne peut pas être enregistrée, le fichier neuf est effacé : jamais de
 * fichier orphelin ni de fiche qui pointe vers un fichier absent.
 */
class GererPhotoEleve
{
    /** Formats acceptés, lus dans le CONTENU du fichier, jamais dans son nom. */
    public const EXTENSIONS = [IMAGETYPE_JPEG => 'jpg', IMAGETYPE_PNG => 'png', IMAGETYPE_WEBP => 'webp'];

    private const QUALITE_JPG = 90;

    private const QUALITE_WEBP = 90;

    /**
     * Extension d'après le contenu : le fichier doit être lisible comme une
     * image JPG, PNG ou WEBP (getimagesize), et l'analyse du contenu (finfo)
     * doit donner le même type. Sinon null : un SVG, un PDF ou un script
     * renommé en .jpg est refusé.
     */
    public static function extensionReelle(UploadedFile $fichier): ?string
    {
        $chemin = $fichier->getRealPath();
        $image = $chemin === false ? false : @getimagesize($chemin);

        if ($image === false || ! isset(self::EXTENSIONS[$image[2]])) {
            return null;
        }

        $typeContenu = (new finfo(FILEINFO_MIME_TYPE))->file($chemin);

        return $typeContenu === image_type_to_mime_type($image[2]) ? self::EXTENSIONS[$image[2]] : null;
    }

    public function enregistrer(Eleve $eleve, UploadedFile $fichier): Eleve
    {
        $extension = self::extensionReelle($fichier)
            ?? throw new InvalidArgumentException('La photo doit être une image JPG, PNG ou WEBP.');
        $chemin = RangementFichiers::nouveauChemin($eleve->etablissement_id, PhotoEleve::CATEGORIE, $extension);

        if (! Storage::disk(RangementFichiers::DISQUE_PRIVE)->put($chemin, self::reencoder($fichier, $extension))) {
            throw new RuntimeException('La photo n\'a pas pu être enregistrée sur le disque.');
        }

        try {
            $ancien = $this->changerChemin($eleve, $chemin);
        } catch (Throwable $erreur) {
            Storage::disk(RangementFichiers::DISQUE_PRIVE)->delete($chemin);

            throw $erreur;
        }

        $this->effacer($ancien, $eleve->etablissement_id);

        return $eleve->refresh();
    }

    /**
     * Image redessinée par le serveur : les données cachées (position GPS des
     * photos de téléphone, appareil, date) et tout contenu collé après l'image
     * disparaissent ; seuls les pixels sont gardés. Sert aussi aux
     * justificatifs d'absence en image (GererJustifications).
     */
    public static function reencoder(UploadedFile $fichier, string $extension): string
    {
        $image = @imagecreatefromstring((string) file_get_contents((string) $fichier->getRealPath()))
            ?: throw new InvalidArgumentException('La photo doit être une image JPG, PNG ou WEBP.');

        imagealphablending($image, false);
        imagesavealpha($image, true);
        ob_start();

        try {
            $ecrite = match ($extension) {
                'jpg' => imagejpeg($image, null, self::QUALITE_JPG),
                'png' => imagepng($image),
                'webp' => imagewebp($image, null, self::QUALITE_WEBP),
            };
            $contenu = (string) ob_get_contents();
        } finally {
            ob_end_clean();
            imagedestroy($image);
        }

        return $ecrite && $contenu !== '' ? $contenu
            : throw new RuntimeException('La photo n\'a pas pu être préparée.');
    }

    public function retirer(Eleve $eleve): void
    {
        $this->effacer($this->changerChemin($eleve, null), $eleve->etablissement_id);
    }

    /** Écrit le nouveau chemin sous verrou et renvoie l'ancien. */
    private function changerChemin(Eleve $eleve, ?string $chemin): ?string
    {
        return DB::transaction(function () use ($eleve, $chemin) {
            $fiche = Eleve::lockForUpdate()->findOrFail($eleve->id);
            $ancien = $fiche->photo_chemin;
            $fiche->photo_chemin = $chemin;
            $fiche->save();

            return $ancien;
        });
    }

    /** N'efface que dans le dossier de l'école de l'élève (double garde). */
    private function effacer(?string $chemin, int $etablissementId): void
    {
        if ($chemin === null || ! RangementFichiers::estDansLeDossierDe($chemin, $etablissementId)) {
            return;
        }

        // La fiche est déjà enregistrée : un échec ici ne doit pas faire échouer
        // la demande, mais il est noté pour retrouver le fichier resté seul.
        if (! Storage::disk(RangementFichiers::DISQUE_PRIVE)->delete($chemin)) {
            Log::warning('Ancienne photo d\'élève non effacée.', ['chemin' => $chemin, 'etablissement_id' => $etablissementId]);
        }
    }
}
