<?php

namespace App\Http\Controllers\Plateforme;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Bulletins\Actions\ImporterBulletin;
use App\Domaines\Bulletins\Actions\ValiderBulletin;
use App\Domaines\Bulletins\Modeles\ModeleBulletin;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Http\Controllers\Controller;
use App\Socle\Ecole\EcoleCourante;
use App\Socle\Fichiers\RangementFichiers;
use App\Socle\Fichiers\TelechargementControle;
use Closure;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Page « Bulletins des écoles » du Super Admin (décision 081).
 * Choisir une école → importer son bulletin → voir le rendu du serveur → Valider.
 */
class BulletinsEcolesController extends Controller
{
    /** 10 Mo, en kilo-octets comme l'attend la règle « max » de Laravel. */
    private const TAILLE_MAX_KO = 10240;

    private const MESSAGE_FORMAT = 'Le bulletin doit être un PDF, une image PNG ou une image JPG.';

    public function __construct(private readonly EcoleCourante $ecole) {}

    /** Les écoles, avec la version du bulletin validé de chacune (ou rien : bulletin FRANCK SCHOOL). */
    public function ecoles(): JsonResponse
    {
        $valides = $this->ecole->sansFiltre(fn () => ModeleBulletin::query()
            ->where('statut', ModeleBulletin::VALIDE)
            ->pluck('version', 'etablissement_id'));

        $ecoles = Etablissement::query()->orderBy('nom')->get(['id', 'nom', 'slug'])
            ->map(fn (Etablissement $e) => [
                'id' => $e->id,
                'nom' => $e->nom,
                'slug' => $e->slug,
                'version_validee' => $valides[$e->id] ?? null,
            ]);

        return response()->json(['data' => $ecoles]);
    }

    /** Les versions importées pour une école, la plus récente d'abord. */
    public function versions(int $ecole): JsonResponse
    {
        $etablissement = Etablissement::query()->findOrFail($ecole);

        $versions = $this->ecole->dans($etablissement->id, fn () => ModeleBulletin::query()
            ->orderByDesc('version')->get()->map(fn (ModeleBulletin $m) => self::presenter($m)));

        return response()->json(['data' => $versions]);
    }

    public function importer(Request $request, int $ecole, ImporterBulletin $action): JsonResponse
    {
        $etablissement = Etablissement::query()->findOrFail($ecole);

        $request->validate([
            'fichier' => [
                'bail', 'required', 'file', 'max:'.self::TAILLE_MAX_KO,
                function (string $champ, mixed $fichier, Closure $refuser) {
                    if (! $fichier instanceof UploadedFile || ImporterBulletin::typeReel($fichier) === null) {
                        $refuser(self::MESSAGE_FORMAT);
                    }
                },
            ],
        ], [
            'fichier.required' => 'Choisissez le bulletin à importer.',
            'fichier.file' => self::MESSAGE_FORMAT,
            'fichier.uploaded' => 'Le fichier n\'a pas pu être envoyé : réessayez avec un fichier de 10 Mo au plus.',
            'fichier.max' => 'Le bulletin ne doit pas dépasser 10 Mo.',
        ]);

        $modele = $action->importer($etablissement, $request->file('fichier'), $this->superAdmin($request));

        return response()->json(['data' => self::presenter($modele)], 201);
    }

    public function valider(Request $request, int $modele, ValiderBulletin $action): JsonResponse
    {
        $modele = $action->valider($this->trouver($modele), $this->superAdmin($request));

        return response()->json(['data' => self::presenter($modele)]);
    }

    /** Case 1 (« fichier » importé) ou case 2 (« rendu » du serveur). */
    public function fichier(int $modele, string $quoi): StreamedResponse
    {
        $modele = $this->trouver($modele);
        $chemin = match ($quoi) {
            'fichier' => $modele->fichier_chemin,
            'rendu' => $modele->rendu_chemin,
            default => null,
        };

        $disque = Storage::disk(RangementFichiers::DISQUE_PRIVE);
        if ($chemin === null || ! RangementFichiers::estDansLeDossierDe($chemin, $modele->etablissement_id) || ! $disque->exists($chemin)) {
            throw new NotFoundHttpException;
        }

        $extension = pathinfo($chemin, PATHINFO_EXTENSION);

        return $disque->download($chemin, "Bulletin - version {$modele->version} - {$quoi}.{$extension}", TelechargementControle::EN_TETES);
    }

    /** @return array<string, mixed> */
    public static function presenter(ModeleBulletin $m): array
    {
        return [
            'id' => $m->id,
            'etablissement_id' => $m->etablissement_id,
            'version' => $m->version,
            'statut' => $m->statut,
            'fichier_nom' => $m->fichier_nom,
            'fichier_type' => $m->fichier_type,
            'fichier_taille' => $m->fichier_taille,
            'largeur' => $m->largeur,
            'hauteur' => $m->hauteur,
            'trouves' => $m->zones['trouves'] ?? [],
            'manquants' => $m->zones['manquants'] ?? [],
            'a_un_rendu' => $m->rendu_chemin !== null,
            'valide_at' => $m->valide_at?->toIso8601String(),
            'created_at' => $m->created_at->toIso8601String(),
        ];
    }

    private function trouver(int $id): ModeleBulletin
    {
        return $this->ecole->sansFiltre(fn () => ModeleBulletin::query()->findOrFail($id));
    }

    private function superAdmin(Request $request): Utilisateur
    {
        $utilisateur = $request->user();
        if (! $utilisateur instanceof Utilisateur) {
            throw new NotFoundHttpException;
        }

        return $utilisateur;
    }
}
