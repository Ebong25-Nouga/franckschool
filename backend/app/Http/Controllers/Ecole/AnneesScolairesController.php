<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Structure\Actions\ActiverAnneeScolaire;
use App\Domaines\Structure\Actions\CreerAnneeScolaire;
use App\Domaines\Structure\Actions\ModifierDatesSequences;
use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Domaines\Structure\Modeles\PeriodeScolaire;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Page « Années scolaires » : liste des années, création (avec les dates des
 * 6 séquences), modification des dates, passage à l'année suivante.
 * Lecture : tout membre de l'école. Le reste : droit annees.gerer.
 */
class AnneesScolairesController extends Controller
{
    public function lister(): JsonResponse
    {
        $annees = AnneeScolaire::with('periodes')->orderByDesc('date_debut')->get();

        return response()->json(['data' => $annees->map(fn (AnneeScolaire $a) => $this->presenter($a))]);
    }

    public function creer(Request $request, CreerAnneeScolaire $action): JsonResponse
    {
        $donnees = $request->validate([
            'libelle' => ['required', 'string', 'max:20'],
            ...$this->reglesSequences(),
        ]);

        $annee = $action->executer($donnees['libelle'], $donnees['sequences']);

        return response()->json(['data' => $this->presenter($annee)], 201);
    }

    public function modifierSequences(Request $request, AnneeScolaire $annee, ModifierDatesSequences $action): JsonResponse
    {
        $donnees = $request->validate($this->reglesSequences());

        return response()->json(['data' => $this->presenter($action->executer($annee, $donnees['sequences']))]);
    }

    public function activer(AnneeScolaire $annee, ActiverAnneeScolaire $action): JsonResponse
    {
        return response()->json(['data' => $this->presenter($action->executer($annee))]);
    }

    /** @return array<string, list<string>> */
    private function reglesSequences(): array
    {
        return [
            'sequences' => ['required', 'array', 'size:'.PeriodeScolaire::NOMBRE_DE_SEQUENCES],
            'sequences.*' => ['required', 'array:debut,fin'],
            'sequences.*.debut' => ['required', 'date_format:Y-m-d'],
            'sequences.*.fin' => ['required', 'date_format:Y-m-d'],
        ];
    }

    /** @return array<string, mixed> */
    private function presenter(AnneeScolaire $annee): array
    {
        $periode = fn (PeriodeScolaire $p) => [
            'id' => $p->id,
            'numero' => $p->numero,
            'libelle' => $p->libelle,
            'date_debut' => $p->date_debut->toDateString(),
            'date_fin' => $p->date_fin->toDateString(),
            'statut' => $p->statut,
            'saisie_par' => $p->saisie_par,
            'saisie_debut' => $p->saisie_debut?->toDateString(),
            'saisie_fin' => $p->saisie_fin?->toDateString(),
        ];

        return [
            'id' => $annee->id,
            'libelle' => $annee->libelle,
            'date_debut' => $annee->date_debut->toDateString(),
            'date_fin' => $annee->date_fin->toDateString(),
            'statut' => $annee->statut,
            'trimestres' => $annee->periodes->where('type', 'trimestre')->values()->map($periode),
            'sequences' => $annee->periodes->where('type', 'sequence')->values()->map($periode),
        ];
    }
}
