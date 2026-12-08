<?php

namespace App\Http\Controllers\Plateforme;

use App\Domaines\Structure\Modeles\Niveau;
use App\Domaines\Structure\Modeles\Serie;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Unique;

/**
 * Page « Niveaux et séries » du Super Admin (décision 067). On ajoute, on
 * renomme, on range et on désactive ; on ne supprime jamais (une classe peut
 * déjà utiliser le niveau). La section et l'enseignement d'un niveau ne
 * changent plus après sa création.
 */
class NiveauxEtSeriesController extends Controller
{
    public function lister(): JsonResponse
    {
        return response()->json(['data' => [
            'niveaux' => Niveau::orderBy('sous_systeme')->orderBy('enseignement')->orderBy('ordre')->get(),
            'series' => Serie::orderBy('sous_systeme')->orderBy('enseignement')->orderBy('libelle')->get(),
        ]]);
    }

    public function creerNiveau(Request $request): JsonResponse
    {
        $donnees = $request->validate([
            'sous_systeme' => ['required', Rule::in(Niveau::SOUS_SYSTEMES)],
            'enseignement' => ['required', Rule::in(Niveau::ENSEIGNEMENTS)],
            'libelle' => ['required', 'string', 'max:30', $this->libelleLibre('niveaux', $request)],
            'cycle' => ['nullable', Rule::in(Niveau::CYCLES)],
            'ordre' => ['required', 'integer', 'min:1', 'max:50'],
        ], $this->messages());

        return response()->json(['data' => Niveau::create($donnees)->refresh()], 201);
    }

    public function modifierNiveau(Request $request, Niveau $niveau): JsonResponse
    {
        $donnees = $request->validate([
            'libelle' => ['sometimes', 'required', 'string', 'max:30', $this->libelleLibre('niveaux', $niveau, $niveau->id)],
            'cycle' => ['sometimes', 'nullable', Rule::in(Niveau::CYCLES)],
            'ordre' => ['sometimes', 'required', 'integer', 'min:1', 'max:50'],
            'actif' => ['sometimes', 'required', 'boolean'],
        ], $this->messages());

        $niveau->update($donnees);

        return response()->json(['data' => $niveau]);
    }

    public function creerSerie(Request $request): JsonResponse
    {
        $donnees = $request->validate([
            'sous_systeme' => ['required', Rule::in(Niveau::SOUS_SYSTEMES)],
            'enseignement' => ['required', Rule::in(Niveau::ENSEIGNEMENTS)],
            'libelle' => ['required', 'string', 'max:30', $this->libelleLibre('series', $request)],
        ], $this->messages());

        return response()->json(['data' => Serie::create($donnees)->refresh()], 201);
    }

    public function modifierSerie(Request $request, Serie $serie): JsonResponse
    {
        $donnees = $request->validate([
            'libelle' => ['sometimes', 'required', 'string', 'max:30', $this->libelleLibre('series', $serie, $serie->id)],
            'actif' => ['sometimes', 'required', 'boolean'],
        ], $this->messages());

        $serie->update($donnees);

        return response()->json(['data' => $serie]);
    }

    /** Pas deux fois le même libellé dans la même section et le même enseignement. */
    private function libelleLibre(string $table, Request|Niveau|Serie $source, ?int $sauf = null): Unique
    {
        return Rule::unique($table, 'libelle')
            ->where('sous_systeme', (string) $source->sous_systeme)
            ->where('enseignement', (string) $source->enseignement)
            ->ignore($sauf);
    }

    /** @return array<string, string> */
    private function messages(): array
    {
        return ['libelle.unique' => 'Ce libellé existe déjà dans cette section et cet enseignement.'];
    }
}
