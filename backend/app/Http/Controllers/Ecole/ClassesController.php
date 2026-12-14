<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Structure\Actions\EnregistrerClasse;
use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Domaines\Structure\Modeles\Classe;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * Page « Classes » : classes d'une année (l'année active si rien n'est
 * précisé), avec leur professeur principal (étape 1c).
 * Lecture : tout membre de l'école. Création et modification :
 * droit « classes ».
 */
class ClassesController extends Controller
{
    public function lister(Request $request): JsonResponse
    {
        $request->validate(['annee' => ['sometimes', 'integer']]);

        $annee = $request->filled('annee')
            ? AnneeScolaire::findOrFail($request->integer('annee'))
            : AnneeScolaire::where('statut', 'active')->first();

        $classes = $annee === null ? collect() : Classe::where('annee_scolaire_id', $annee->id)
            ->with('niveau', 'serie', 'professeurPrincipal.compte')
            ->withCount(['matieres', 'inscriptions as effectif_compte' => fn ($inscriptions) => $inscriptions->enCours()])->withSum('matieres', 'coefficient')
            ->get()
            ->sortBy([fn ($a, $b) => [$a->niveau->sous_systeme, $a->niveau->enseignement, $a->niveau->ordre, $a->nom]
                <=> [$b->niveau->sous_systeme, $b->niveau->enseignement, $b->niveau->ordre, $b->nom]])
            ->values();

        return response()->json(['data' => $classes->map(fn (Classe $c) => self::presenter($c))]);
    }

    public function creer(Request $request, EnregistrerClasse $action): JsonResponse
    {
        $donnees = $request->validate([
            'annee_scolaire_id' => ['required', 'integer'],
            'niveau_id' => ['required', 'integer'],
            ...$this->regles(),
            'nom' => ['required', 'string', 'max:50'],
            'capacite' => ['required', 'integer', 'min:1', 'max:'.Classe::CAPACITE_MAXIMALE],
        ], $this->messages());

        return response()->json(['data' => self::presenter($action->executer($donnees))], 201);
    }

    public function modifier(Request $request, Classe $classe, EnregistrerClasse $action): JsonResponse
    {
        $donnees = $request->validate([
            'annee_scolaire_id' => ['prohibited'],
            'niveau_id' => ['sometimes', 'required', 'integer'],
            ...$this->regles(),
            'nom' => ['sometimes', 'required', 'string', 'max:50'],
            'capacite' => ['sometimes', 'required', 'integer', 'min:1', 'max:'.Classe::CAPACITE_MAXIMALE],
            'prevenir_parents' => ['sometimes', 'boolean'],
        ], $this->messages() + ['annee_scolaire_id.prohibited' => 'Une classe ne change pas d\'année.']);

        return response()->json(['data' => self::presenter($action->executer($donnees, $classe))]);
    }

    /** @return array<string, list<string>> */
    private function regles(): array
    {
        return [
            'serie_id' => ['sometimes', 'nullable', 'integer'],
            'salle' => ['sometimes', 'nullable', 'string', 'max:50'],
            'professeur_principal_id' => ['sometimes', 'nullable', 'integer'],
        ];
    }

    /** @return array<string, string> */
    private function messages(): array
    {
        return ['capacite.min' => 'Capacité entre 1 et 120.', 'capacite.max' => 'Capacité entre 1 et 120.'];
    }

    /** @return array<string, mixed> */
    public static function presenter(Classe $classe): array
    {
        return [
            'id' => $classe->id,
            'annee_scolaire_id' => $classe->annee_scolaire_id,
            'nom' => $classe->nom,
            'niveau' => $classe->niveau->only(['id', 'libelle', 'sous_systeme', 'enseignement', 'cycle']),
            'serie' => $classe->serie?->only(['id', 'libelle']),
            'salle' => $classe->salle,
            'capacite' => $classe->capacite,
            'effectif' => (int) ($classe->getAttributes()['effectif_compte'] ?? $classe->effectif()),
            'professeur_principal' => $classe->professeurPrincipal === null ? null : [
                'id' => $classe->professeurPrincipal->id,
                'nom' => $classe->professeurPrincipal->nomAffiche(),
            ],
            'nombre_matieres' => (int) ($classe->matieres_count ?? $classe->matieres()->count()),
            'total_coefficients' => (float) ($classe->matieres_sum_coefficient ?? $classe->matieres()->sum('coefficient')),
        ];
    }
}
