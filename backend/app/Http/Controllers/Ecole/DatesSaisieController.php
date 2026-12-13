<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Structure\Actions\ReglerDatesSaisie;
use App\Domaines\Structure\Modeles\PeriodeScolaire;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Dates de saisie des notes d'un trimestre (décision 083), droit « notes ».
 *
 * Exemple : PUT /periodes/{trimestre}/saisie
 *   { "saisie_par": "sequence", "sequences": [{"debut": "2026-10-20", "fin": "2026-11-20"}, {…}] }
 *   { "saisie_par": "trimestre", "debut": "2026-09-01", "fin": "2026-12-15" }
 */
class DatesSaisieController extends Controller
{
    public function regler(Request $request, PeriodeScolaire $periode, ReglerDatesSaisie $action): JsonResponse
    {
        $donnees = $request->validate([
            'saisie_par' => ['required', Rule::in(PeriodeScolaire::SAISIE_PAR)],
            'debut' => ['required_if:saisie_par,trimestre', 'prohibited_unless:saisie_par,trimestre', 'date_format:Y-m-d'],
            'fin' => ['required_if:saisie_par,trimestre', 'prohibited_unless:saisie_par,trimestre', 'date_format:Y-m-d', 'after_or_equal:debut'],
            'sequences' => ['required_if:saisie_par,sequence', 'prohibited_unless:saisie_par,sequence', 'array', 'size:'.PeriodeScolaire::SEQUENCES_PAR_TRIMESTRE],
            'sequences.*' => ['required', 'array:debut,fin'],
            'sequences.*.debut' => ['required', 'date_format:Y-m-d'],
            'sequences.*.fin' => ['required', 'date_format:Y-m-d', 'after_or_equal:sequences.*.debut'],
        ], [
            'saisie_par.in' => 'Choisissez : dates par séquence, ou une seule période pour le trimestre.',
            'debut.required_if' => 'Indiquez le premier jour de saisie.',
            'fin.required_if' => 'Indiquez le dernier jour de saisie.',
            'fin.after_or_equal' => 'Le dernier jour vient après le premier.',
            'sequences.required_if' => 'Indiquez les dates des deux séquences.',
            'sequences.*.fin.after_or_equal' => 'Le dernier jour vient après le premier.',
            '*.date_format' => 'La date est au format AAAA-MM-JJ.',
            'sequences.*.*.date_format' => 'La date est au format AAAA-MM-JJ.',
        ]);

        return response()->json(['data' => $this->presenter($action->executer($periode, $donnees))]);
    }

    public function afficher(PeriodeScolaire $periode): JsonResponse
    {
        abort_unless($periode->type === 'trimestre', 404);

        return response()->json(['data' => $this->presenter($periode)]);
    }

    /** @return array<string, mixed> */
    private function presenter(PeriodeScolaire $trimestre): array
    {
        $sequences = PeriodeScolaire::where('parent_id', $trimestre->id)->where('type', 'sequence')
            ->with('trimestre')->orderBy('numero')->get();

        return [
            'trimestre' => ['id' => $trimestre->id, 'numero' => $trimestre->numero, 'libelle' => $trimestre->libelle],
            'saisie_par' => $trimestre->saisie_par,
            'sequences' => $sequences->map(fn (PeriodeScolaire $s) => [
                'id' => $s->id, 'numero' => $s->numero, 'libelle' => $s->libelle,
                'dates_saisie' => $s->fenetreSaisie(),
                'saisie_ouverte' => $s->saisieOuverte(),
            ])->all(),
        ];
    }
}
