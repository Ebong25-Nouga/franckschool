<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Bulletins\Modeles\Bulletin;
use App\Domaines\Eleves\Modeles\Eleve;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Espace parent : bulletins PUBLIÉS de son enfant (lot 4c, B15).
 *
 * Exemple : Mme NGONO voit le bulletin du 1er trimestre de Marie dès sa
 * publication ; un brouillon ou une version remplacée ne lui est jamais montré.
 * Un parent ne voit que les enfants dont le lien ouvre l'espace parent ;
 * pour tout autre élève, la réponse est 404.
 */
class BulletinsParentController extends Controller
{
    public function lister(Request $request, Eleve $eleve): JsonResponse
    {
        $utilisateur = $request->user();

        if (! $utilisateur instanceof Utilisateur) {
            throw new AccessDeniedHttpException;
        }

        $estParent = $eleve->tuteurs()->where('tuteurs.utilisateur_id', $utilisateur->id)
            ->wherePivot('acces_espace_parent', true)->exists();

        if (! $estParent) {
            throw new NotFoundHttpException;
        }

        $bulletins = Bulletin::where('statut', Bulletin::PUBLIE)
            ->whereIn('inscription_id', $eleve->inscriptions()->select('id'))
            ->with(['inscription.eleve', 'classe', 'periode', 'lignes'])
            ->orderByDesc('publie_at')->get();

        return response()->json(['data' => $bulletins->map(fn (Bulletin $b) => BulletinsController::detail($b))->values()->all()]);
    }
}
