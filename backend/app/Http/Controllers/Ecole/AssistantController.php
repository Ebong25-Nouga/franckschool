<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Acces\DroitsEffectifs;
use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\IA\Actions\EnregistrerFichePapier;
use App\Domaines\IA\Actions\LireFichePapier;
use App\Domaines\IA\Actions\RepondreQuestion;
use App\Domaines\IA\CompteurIA;
use App\Http\Controllers\Controller;
use App\Socle\Ecole\EcoleCourante;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;

/**
 * Assistant IA de la secrétaire (décision 112). L'IA lit, répond et prépare ;
 * elle n'enregistre rien. La seule écriture est « enregistrer », faite par la
 * secrétaire avec son droit « inscriptions », après relecture.
 */
class AssistantController extends Controller
{
    private const TAILLE_MAX_KO = 8192;

    public function __construct(private CompteurIA $compteur, private DroitsEffectifs $droits, private EcoleCourante $ecole) {}

    /** Menu et compteur. Les autres comptes reçoivent simplement « fermé ». */
    public function etat(Request $request): JsonResponse
    {
        $etat = $this->compteur->etat();

        return response()->json(['data' => [...$etat, 'ouvert' => $etat['ouvert'] && $this->estSecretaire($request)]]);
    }

    public function question(Request $request, RepondreQuestion $action): JsonResponse
    {
        $auteur = $this->secretaire($request);
        $d = $request->validate([
            'texte' => ['required', 'string', 'max:3000'],
            // Dernier texte proposé : « rends-le plus court ».
            'precedent' => ['nullable', 'string', 'max:6000'],
        ], ['texte.required' => 'Écrivez votre question.']);

        return response()->json(['data' => $action->executer($auteur, $d['texte'], $d['precedent'] ?? null), 'compteur' => $this->compteur->etat()]);
    }

    public function lireFiche(Request $request, LireFichePapier $action): JsonResponse
    {
        $auteur = $this->secretaire($request);
        $request->validate(['fiche' => ['required', 'file', 'mimetypes:image/jpeg,image/png,image/webp,application/pdf', 'max:'.self::TAILLE_MAX_KO]], [
            'fiche.required' => 'Choisissez la photo de la fiche papier.',
            'fiche.uploaded' => 'La photo n\'est pas arrivée. Réessayez avec une photo plus légère.',
            'fiche.mimetypes' => 'La fiche doit être une photo (JPG, PNG, WebP) ou un PDF.',
            'fiche.max' => 'La fiche ne doit pas dépasser 8 Mo.',
        ]);
        /** @var UploadedFile $fiche */
        $fiche = $request->file('fiche');

        return response()->json(['data' => $action->executer($auteur, $fiche), 'compteur' => $this->compteur->etat()]);
    }

    public function enregistrerFiche(Request $request, int $demande, EnregistrerFichePapier $action): JsonResponse
    {
        $auteur = $this->secretaire($request);
        $nombre = $action->executer($demande, ElevesController::validerFichePapier($request, LireFichePapier::ELEVES_MAX), $auteur);

        return response()->json(['data' => ['enregistres' => $nombre]], 201);
    }

    private function estSecretaire(Request $request): bool
    {
        $u = $request->user();

        return $u instanceof Utilisateur && in_array('secretaire', $this->droits->typesDeComptes($u, $this->ecole->id()), true);
    }

    private function secretaire(Request $request): Utilisateur
    {
        $u = $request->user();

        return $u instanceof Utilisateur && $this->estSecretaire($request)
            ? $u : throw new AccessDeniedHttpException(__('L\'assistant IA est réservé aux secrétaires.'));
    }
}
