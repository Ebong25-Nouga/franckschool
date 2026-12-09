<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Eleves\Actions\GererTuteurs;
use App\Domaines\Eleves\Modeles\Eleve;
use App\Domaines\Eleves\Modeles\Tuteur;
use App\Http\Controllers\Controller;
use App\Socle\Contacts\RegleTelephone;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Page « Parents et tuteurs » (étape 2a, décisions 022 à 024 et 070) :
 * la fiche de chaque parent et ses enfants inscrits dans l'école.
 * Tout passe par le droit « parents ». Le compte de l'espace parent et la
 * remise du code arrivent avec la connexion (lot 9).
 */
class TuteursController extends Controller
{
    private const PAR_PAGE = 50;

    private const PAR_PAGE_MAX = 200;

    public function lister(Request $request): JsonResponse
    {
        $filtres = $request->validate([
            'recherche' => ['sometimes', 'nullable', 'string', 'max:100'],
            'par_page' => ['sometimes', 'integer', 'min:1', 'max:'.self::PAR_PAGE_MAX],
        ]);

        $page = Tuteur::query()
            ->when($filtres['recherche'] ?? null, function ($requete, string $texte) {
                $motif = '%'.addcslashes(trim($texte), '%_\\').'%';
                $chiffres = preg_replace('/\D+/', '', $texte) ?? '';
                $requete->where(function ($ou) use ($motif, $chiffres) {
                    $ou->where('nom', 'like', $motif)->orWhere('prenom', 'like', $motif);
                    if (strlen($chiffres) >= 3) {
                        $ou->orWhere('telephone', 'like', '%'.$chiffres.'%');
                    }
                });
            })
            ->with('eleves')
            ->orderBy('nom')->orderBy('prenom')
            ->paginate((int) ($filtres['par_page'] ?? self::PAR_PAGE));

        return response()->json([
            'data' => collect($page->items())->map(fn (Tuteur $t) => self::presenter($t))->all(),
            'meta' => ['total' => $page->total(), 'page' => $page->currentPage(), 'par_page' => $page->perPage()],
        ]);
    }

    public function afficher(Tuteur $tuteur): JsonResponse
    {
        return response()->json(['data' => self::presenter($tuteur->load('eleves'))]);
    }

    public function modifier(Request $request, Tuteur $tuteur, GererTuteurs $action): JsonResponse
    {
        $donnees = $request->validate([
            'nom' => ['sometimes', 'required', 'string', 'max:100'],
            'prenom' => ['sometimes', 'nullable', 'string', 'max:100'],
            'telephone' => ['sometimes', 'required', 'string', 'max:30', new RegleTelephone],
            'telephone_secondaire' => ['sometimes', 'nullable', 'string', 'max:30', new RegleTelephone],
            'email' => ['sometimes', 'nullable', 'email:rfc', 'max:150'],
            'profession' => ['sometimes', 'nullable', 'string', 'max:100'],
            'adresse' => ['sometimes', 'nullable', 'string', 'max:255'],
        ], [
            'telephone.required' => 'Le téléphone du parent est obligatoire : c\'est par lui qu\'on le reconnaît.',
        ]);

        return $this->afficher($action->modifierFiche($tuteur, $donnees));
    }

    /** @return array<string, mixed> */
    public static function presenter(Tuteur $tuteur): array
    {
        return [
            'id' => $tuteur->id,
            'nom' => $tuteur->nom,
            'prenom' => $tuteur->prenom,
            'telephone' => $tuteur->telephone,
            'telephone_secondaire' => $tuteur->telephone_secondaire,
            'email' => $tuteur->email,
            'profession' => $tuteur->profession,
            'adresse' => $tuteur->adresse,
            'a_un_compte' => $tuteur->utilisateur_id !== null,
            'enfants' => $tuteur->eleves
                ->sortBy(fn (Eleve $e) => [$e->nom, $e->prenom])
                ->map(fn (Eleve $e) => [
                    'id' => $e->id,
                    'matricule' => $e->matricule,
                    'nom' => $e->nom,
                    'prenom' => $e->prenom,
                    'lien' => $e->lien->lien,
                    'est_principal' => $e->lien->est_principal,
                    'acces_espace_parent' => $e->lien->acces_espace_parent,
                ])->values()->all(),
        ];
    }
}
