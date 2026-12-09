<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Eleves\Actions\GererParcours;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\Structure\Modeles\Classe;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Parcours d'un élève pendant l'année (étape 2c, décision 072) :
 * changement de classe, départ, départ annulé, décisions de fin d'année.
 * Droit « inscriptions ».
 */
class ParcoursController extends Controller
{
    private const MOTIF_MIN = 5;

    private const MOTIF_MAX = 500;

    private const DECISIONS_MAX = 200;

    public function changerClasse(Request $request, Inscription $inscription, GererParcours $action): JsonResponse
    {
        $donnees = $request->validate([
            'classe_id' => ['required', 'integer'],
            'date_effet' => ['sometimes', 'nullable', 'date_format:Y-m-d', 'before_or_equal:today'],
            'motif' => ['required', 'string', 'min:'.self::MOTIF_MIN, 'max:'.self::MOTIF_MAX],
        ], [
            'motif.required' => 'Dites pourquoi l\'élève change de classe.',
            'motif.min' => 'Dites pourquoi l\'élève change de classe (au moins '.self::MOTIF_MIN.' caractères).',
            'date_effet.before_or_equal' => 'La date du changement ne peut pas être dans le futur.',
        ]);

        $inscription = $action->changerDeClasse($inscription, $donnees, $this->auteur($request));

        return response()->json(['data' => InscriptionsController::presenter($inscription)]);
    }

    public function enregistrerDepart(Request $request, Inscription $inscription, GererParcours $action): JsonResponse
    {
        $donnees = $request->validate([
            'type' => ['required', Rule::in(array_keys(Inscription::DEPARTS))],
            'date_sortie' => ['sometimes', 'nullable', 'date_format:Y-m-d', 'before_or_equal:today'],
            'motif_sortie' => ['required', 'string', 'min:'.self::MOTIF_MIN, 'max:'.self::MOTIF_MAX],
        ], [
            'type.required' => 'Type de départ : transferee, abandon ou exclue.',
            'type.in' => 'Type de départ : transferee, abandon ou exclue.',
            'motif_sortie.required' => 'Dites pourquoi l\'élève quitte l\'école.',
            'motif_sortie.min' => 'Dites pourquoi l\'élève quitte l\'école (au moins '.self::MOTIF_MIN.' caractères).',
            'date_sortie.before_or_equal' => 'La date du départ ne peut pas être dans le futur.',
        ]);

        $inscription = $action->enregistrerDepart($inscription, $donnees, $this->auteur($request));

        return response()->json(['data' => InscriptionsController::presenter($inscription)]);
    }

    public function annulerDepart(Inscription $inscription, GererParcours $action): JsonResponse
    {
        return response()->json(['data' => InscriptionsController::presenter($action->annulerDepart($inscription))]);
    }

    public function decider(Request $request, Classe $classe, GererParcours $action): JsonResponse
    {
        $donnees = $request->validate([
            'decisions' => ['required', 'array', 'min:1', 'max:'.self::DECISIONS_MAX],
            'decisions.*.inscription_id' => ['required', 'integer', 'distinct'],
            'decisions.*.decision' => ['present', 'nullable', Rule::in(Inscription::DECISIONS)],
        ], [
            'decisions.*.inscription_id.distinct' => 'Cet élève apparaît deux fois.',
            'decisions.*.decision.in' => 'Décision : admis, redouble ou exclu.',
        ]);

        $inscriptions = $action->deciderFinAnnee($classe, $donnees['decisions']);

        return response()->json(['data' => array_map(fn (Inscription $i) => InscriptionsController::presenter($i), $inscriptions)]);
    }

    private function auteur(Request $request): ?Utilisateur
    {
        $auteur = $request->user();

        return $auteur instanceof Utilisateur ? $auteur : null;
    }
}
