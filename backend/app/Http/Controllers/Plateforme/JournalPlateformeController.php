<?php

namespace App\Http\Controllers\Plateforme;

use App\Domaines\Journal\LectureJournal;
use App\Domaines\Journal\Modeles\JournalActivite;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Journal de toutes les écoles, pour le Super Admin (page « Journal » de la
 * plateforme) : « Collège Les Étoiles · Jean MANGA · 4e : 150 000 → 160 000 ».
 */
class JournalPlateformeController extends Controller
{
    public function lister(Request $request): JsonResponse
    {
        $filtres = $request->validate([...LectureJournal::REGLES, 'ecole_id' => ['sometimes', 'nullable', 'integer']]);
        $requete = JournalActivite::query()
            ->when($filtres['ecole_id'] ?? null, fn ($q, int $id) => $q->where('etablissement_id', $id));
        $page = LectureJournal::page($requete, $filtres);

        return response()->json([
            'data' => collect($page->items())->map(fn (JournalActivite $l) => LectureJournal::presenter($l, avecAdresseIp: true))->all(),
            'meta' => ['total' => $page->total(), 'page' => $page->currentPage(), 'par_page' => $page->perPage()],
        ]);
    }
}
