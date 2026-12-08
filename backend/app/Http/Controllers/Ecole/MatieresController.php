<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Structure\Actions\EnregistrerMatiere;
use App\Domaines\Structure\Modeles\Classe;
use App\Domaines\Structure\Modeles\Matiere;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Page « Matières » : matières, coefficients et groupes d'une classe.
 * Lecture : tout membre de l'école. Création et modification : droit « matieres ».
 */
class MatieresController extends Controller
{
    public function lister(Classe $classe): JsonResponse
    {
        return response()->json(['data' => $classe->matieres->map(fn (Matiere $m) => self::presenter($m))]);
    }

    public function creer(Request $request, Classe $classe, EnregistrerMatiere $action): JsonResponse
    {
        $donnees = $request->validate($this->regles(true), $this->messages());

        return response()->json(['data' => self::presenter($action->executer($classe, $donnees))], 201);
    }

    public function modifier(Request $request, Classe $classe, Matiere $matiere, EnregistrerMatiere $action): JsonResponse
    {
        $donnees = $request->validate($this->regles(false), $this->messages());

        return response()->json(['data' => self::presenter($action->executer($classe, $donnees, $matiere))]);
    }

    /** @return array<string, list<mixed>> */
    private function regles(bool $creation): array
    {
        $obligatoire = $creation ? ['required'] : ['sometimes', 'required'];

        return [
            'code' => [...$obligatoire, 'string', 'regex:/^\s*[A-Za-z]{2,6}\s*$/'],
            'nom' => [...$obligatoire, 'string', 'max:100'],
            'coefficient' => [...$obligatoire, 'integer', 'min:1', 'max:10'],
            'groupe' => [...$obligatoire, Rule::in(Matiere::GROUPES)],
            'ordre_affichage' => ['sometimes', 'integer', 'min:0', 'max:999'],
        ];
    }

    /** @return array<string, string> */
    private function messages(): array
    {
        $coefficient = 'Coefficient entier entre 1 et 10.';

        return [
            'code.regex' => 'Code de 2 à 6 lettres, exemple : MATH.',
            'coefficient.integer' => $coefficient, 'coefficient.min' => $coefficient, 'coefficient.max' => $coefficient,
            'groupe.in' => 'Groupe 1, 2 ou 3.',
        ];
    }

    /** @return array<string, mixed> */
    public static function presenter(Matiere $matiere): array
    {
        return [
            'id' => $matiere->id,
            'classe_id' => $matiere->classe_id,
            'code' => $matiere->code,
            'nom' => $matiere->nom,
            'coefficient' => (int) $matiere->coefficient,
            'groupe' => $matiere->groupe,
            'ordre_affichage' => $matiere->ordre_affichage,
        ];
    }
}
