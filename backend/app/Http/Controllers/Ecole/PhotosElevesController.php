<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Eleves\Actions\GererPhotoEleve;
use App\Domaines\Eleves\Fichiers\PhotoEleve;
use App\Domaines\Eleves\Modeles\Eleve;
use App\Http\Controllers\Controller;
use App\Socle\Fichiers\TelechargementControle;
use Closure;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Http\UploadedFile;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Photo FACULTATIVE de l'élève (décision 074).
 *
 * Voir : personnel avec le droit « eleves » ou parent de cet élève (règle
 * dans PhotoEleve), toujours par TelechargementControle.
 * Changer ou retirer : droit « eleves » seulement (voir routes).
 */
class PhotosElevesController extends Controller
{
    /** 2 Mo, en kilo-octets comme l'attend la règle « max » de Laravel. */
    private const TAILLE_MAX_KO = 2048;

    private const MESSAGE_FORMAT = 'La photo doit être une image JPG, PNG ou WEBP.';

    public function afficher(Request $request, Eleve $eleve, TelechargementControle $controle): StreamedResponse
    {
        if ($eleve->photo_chemin === null) {
            throw new NotFoundHttpException;
        }

        $utilisateur = $request->user();

        return $controle->telecharger(new PhotoEleve($eleve), $utilisateur instanceof Utilisateur ? $utilisateur : null);
    }

    public function enregistrer(Request $request, Eleve $eleve, GererPhotoEleve $action): JsonResponse
    {
        $request->validate([
            'photo' => [
                'bail', 'required', 'file', 'max:'.self::TAILLE_MAX_KO,
                // Type lu dans le contenu du fichier (pas dans son nom) : un SVG
                // ou un script renommé en .jpg est refusé.
                function (string $champ, mixed $fichier, Closure $refuser) {
                    if (! $fichier instanceof UploadedFile || GererPhotoEleve::extensionReelle($fichier) === null) {
                        $refuser(self::MESSAGE_FORMAT);
                    }
                },
                'dimensions:min_width=50,min_height=50,max_width=4000,max_height=4000',
            ],
        ], [
            'photo.required' => 'Choisissez une photo.',
            'photo.file' => self::MESSAGE_FORMAT,
            'photo.uploaded' => 'La photo n\'a pas pu être envoyée : réessayez avec une image de 2 Mo au plus.',
            'photo.max' => 'La photo ne doit pas dépasser 2 Mo.',
            'photo.dimensions' => 'La photo doit mesurer entre 50 et 4000 pixels de côté.',
        ]);

        $eleve = $action->enregistrer($eleve, $request->file('photo'));

        return response()->json(['data' => ElevesController::presenter($eleve->load('tuteurs', 'inscriptionEnCours.classe'))]);
    }

    public function supprimer(Eleve $eleve, GererPhotoEleve $action): Response
    {
        $action->retirer($eleve);

        return response()->noContent();
    }
}
