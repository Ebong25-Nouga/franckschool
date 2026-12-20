<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Journal\LectureJournal;
use App\Domaines\Journal\Modeles\JournalActivite;
use App\Http\Controllers\Controller;
use App\Socle\Ecole\EcoleCourante;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Journal de l'école (page « Historique » de la direction, droit
 * « journal.voir ») : seulement les lignes de CETTE école.
 * « Mon activité » : chaque membre, ses propres lignes seulement.
 */
class JournalController extends Controller
{
    public function lister(Request $request, EcoleCourante $ecole): JsonResponse
    {
        return $this->reponse(JournalActivite::where('etablissement_id', $ecole->id()), $request);
    }

    /** « Mon activité » (lot 9e) : chaque membre lit seulement ses propres lignes, dans cette école. */
    public function miennes(Request $request, EcoleCourante $ecole): JsonResponse
    {
        return $this->reponse(
            JournalActivite::where('etablissement_id', $ecole->id())->where('utilisateur_id', $request->user()?->id),
            $request,
        );
    }

    /** @param  Builder<JournalActivite>  $requete */
    private function reponse(Builder $requete, Request $request): JsonResponse
    {
        $page = LectureJournal::page($requete, $request->validate(LectureJournal::REGLES));

        return response()->json([
            'data' => collect($page->items())->map(fn (JournalActivite $l) => LectureJournal::presenter($l))->all(),
            'meta' => ['total' => $page->total(), 'page' => $page->currentPage(), 'par_page' => $page->perPage()],
        ]);
    }
}
