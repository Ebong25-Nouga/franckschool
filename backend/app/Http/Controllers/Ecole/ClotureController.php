<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Caisse\Actions\CloturerCaisse;
use App\Domaines\Caisse\Modeles\ClotureCaisse;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;

/**
 * Clôture de caisse (décision 088).
 *  - droit « clotures » : voir ce que la caisse devrait contenir, clôturer ;
 *  - droit « journal.voir » (administration) : voir et commenter une clôture.
 */
class ClotureController extends Controller
{
    /** Fond de caisse proposé la première fois : 50 000 FCFA. */
    private const FOND_PAR_DEFAUT = 50_000;

    private const FOND_MAX = 10_000_000;

    /** Nombre maximum de billets ou pièces d'une même valeur. */
    private const NOMBRE_MAX = 100_000;

    private const HISTORIQUE = 60;

    /** Ce que la caisse devrait contenir maintenant, et les dernières clôtures. */
    public function apercu(CloturerCaisse $action): JsonResponse
    {
        $clotures = ClotureCaisse::with('auteur', 'controleur')->latest('id')->limit(self::HISTORIQUE)->get();

        return response()->json(['data' => [
            'en_cours' => $action->apercu(),
            'fond_propose' => $clotures->first()->fond_caisse ?? self::FOND_PAR_DEFAUT,
            'coupures' => ClotureCaisse::COUPURES,
            'clotures' => $clotures->map(fn (ClotureCaisse $c) => self::presenter($c))->values()->all(),
        ]]);
    }

    public function cloturer(Request $request, CloturerCaisse $action): JsonResponse
    {
        $d = $request->validate([
            'fond_caisse' => ['required', 'integer', 'min:0', 'max:'.self::FOND_MAX],
            'billetage' => ['present', 'array'],
            'billetage.*' => ['integer', 'min:0', 'max:'.self::NOMBRE_MAX],
            'explication' => ['nullable', 'string', 'max:500'],
        ], [
            'fond_caisse.required' => 'Indiquez le fond de caisse.',
            'fond_caisse.max' => 'Le fond de caisse est trop grand.',
            'billetage.*.max' => 'Ce nombre de billets ou de pièces est trop grand.',
        ]);

        $billetage = [];
        foreach ($d['billetage'] as $coupure => $nombre) {
            if (! in_array((int) $coupure, ClotureCaisse::COUPURES, true) || (string) (int) $coupure !== (string) $coupure) {
                throw ValidationException::withMessages(['billetage' => __('Ce billet ou cette pièce n\'existe pas.')]);
            }
            if ((int) $nombre > 0) {
                $billetage[(string) $coupure] = (int) $nombre;
            }
        }
        $explication = trim((string) ($d['explication'] ?? ''));

        $cloture = $action->cloturer($this->utilisateur($request), (int) $d['fond_caisse'], $billetage, $explication === '' ? null : $explication);

        return response()->json(['data' => self::presenter($cloture->load('auteur', 'controleur'))], 201);
    }

    public function controler(Request $request, ClotureCaisse $cloture, CloturerCaisse $action): JsonResponse
    {
        $commentaire = $request->validate(['commentaire' => ['required', 'string', 'min:3', 'max:500']], [
            'commentaire.required' => 'Écrivez votre commentaire (3 caractères au moins).',
            'commentaire.min' => 'Écrivez votre commentaire (3 caractères au moins).',
        ])['commentaire'];

        $cloture = $action->controler($this->utilisateur($request), $cloture, trim($commentaire));

        return response()->json(['data' => self::presenter($cloture->load('auteur', 'controleur'))]);
    }

    /** @return array<string, mixed> */
    public static function presenter(ClotureCaisse $c): array
    {
        return [
            'id' => $c->id,
            'date' => $c->created_at->toIso8601String(),
            'par' => $c->auteur->nomComplet(),
            'nombre_operations' => $c->nombre_operations,
            'fond_caisse' => $c->fond_caisse,
            'entrees_especes' => $c->entrees_especes,
            'sorties_especes' => $c->sorties_especes,
            'attendu' => $c->attendu_especes,
            'compte' => $c->compte_especes,
            'ecart' => $c->ecart,
            'net_electronique' => $c->net_electronique,
            'billetage' => $c->billetage,
            'explication' => $c->explication,
            'controle' => $c->controle_le === null ? null : [
                'par' => $c->controleur?->nomComplet(), 'le' => $c->controle_le->toIso8601String(), 'commentaire' => $c->commentaire_controle,
            ],
        ];
    }

    private function utilisateur(Request $request): Utilisateur
    {
        $u = $request->user();

        return $u instanceof Utilisateur ? $u : throw new AccessDeniedHttpException;
    }
}
