<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Journal\LectureJournal;
use App\Domaines\Journal\Modeles\JournalActivite;
use App\Http\Controllers\Controller;
use App\Socle\Ecole\EcoleCourante;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Journal de l'école (page « Historique » de la direction, droit
 * « journal.voir ») : seulement les lignes de CETTE école.
 */
class JournalController extends Controller
{
    public function lister(Request $request, EcoleCourante $ecole): JsonResponse
    {
        $page = LectureJournal::page(JournalActivite::where('etablissement_id', $ecole->id()), $request->validate(LectureJournal::REGLES));

        return response()->json([
            'data' => collect($page->items())->map(fn (JournalActivite $l) => LectureJournal::presenter($l))->all(),
            'meta' => ['total' => $page->total(), 'page' => $page->currentPage(), 'par_page' => $page->perPage()],
        ]);
    }
}
