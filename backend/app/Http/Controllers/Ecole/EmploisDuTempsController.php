<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Enseignants\Modeles\Professeur;
use App\Domaines\Enseignants\Modeles\ProfesseurMatiere;
use App\Domaines\Structure\Modeles\Classe;
use App\Domaines\Structure\Modeles\Matiere;
use App\Domaines\VieScolaire\Actions\EnregistrerCours;
use App\Domaines\VieScolaire\Actions\GererPauses;
use App\Domaines\VieScolaire\Modeles\Cours;
use App\Domaines\VieScolaire\Modeles\Pause;
use App\Http\Controllers\Controller;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Validation\ValidationException;

/**
 * Page « Emplois du temps » (décisions 036, 037, 058 et 066) :
 * « 1. Voir : par classe / par enseignant », « 2. Choisir », la grille.
 * La secrétaire qui a le droit « emplois » ajoute, déplace ou retire un cours ;
 * l'emploi du temps d'un enseignant se déduit de ceux des classes.
 */
class EmploisDuTempsController extends Controller
{
    public function lister(Request $request): JsonResponse
    {
        $request->validate([
            'classe_id' => ['required_without:professeur_id', 'prohibits:professeur_id', 'integer'],
            'professeur_id' => ['required_without:classe_id', 'integer'],
        ], [
            'classe_id.required_without' => 'Choisissez une classe ou un enseignant.',
            'professeur_id.required_without' => 'Choisissez une classe ou un enseignant.',
        ]);

        $requete = Cours::query()->whereHas('classe')->whereHas('matiere');

        if ($request->filled('classe_id')) {
            $requete->where('classe_id', $request->integer('classe_id'));
        } else {
            // Un enseignant d'une autre école : « Élément introuvable. »
            $professeur = Professeur::findOrFail($request->integer('professeur_id'));
            $requete->whereIn('matiere_id', ProfesseurMatiere::query()->enCours()
                ->where('professeur_id', $professeur->id)->select('matiere_id'));
        }

        $cours = $requete->with(['classe', 'matiere'])->orderBy('jour_semaine')->orderBy('heure_debut')->get();

        return response()->json(['data' => $this->presenterTout($cours), 'pauses' => $this->pauses()]);
    }

    public function creer(Request $request, EnregistrerCours $action): JsonResponse
    {
        $donnees = $request->validate($this->regles(), $this->messages());

        $cours = $action->creer($this->matiere($donnees['matiere_id']), $donnees['jour_semaine'], $donnees['heure_debut'], $donnees['heure_fin']);

        return response()->json(['data' => $this->presenterTout(new Collection([$cours->load(['classe', 'matiere'])]))[0]], 201);
    }

    public function modifier(Request $request, Cours $cours, EnregistrerCours $action): JsonResponse
    {
        $donnees = $request->validate([...$this->regles(), 'prevenir_parents' => ['sometimes', 'boolean']], $this->messages());

        $action->modifier($cours, $this->matiere($donnees['matiere_id']), $donnees['jour_semaine'],
            $donnees['heure_debut'], $donnees['heure_fin'], $donnees['prevenir_parents'] ?? true);

        return response()->json(['data' => $this->presenterTout(new Collection([$cours->fresh(['classe', 'matiere'])]))[0]]);
    }

    public function supprimer(Cours $cours, EnregistrerCours $action): Response
    {
        $action->supprimer($cours);

        return response()->noContent();
    }

    /** Les pauses de l'école, pour la page de réglage (décision 073). */
    public function listerPauses(): JsonResponse
    {
        return response()->json(['data' => $this->pauses()]);
    }

    public function creerPause(Request $request, GererPauses $action): JsonResponse
    {
        $donnees = $request->validate([
            'jours' => ['required', 'array', 'min:1', 'max:6'],
            'jours.*' => ['integer', 'between:1,6', 'distinct'],
            ...$this->reglesPause(),
        ], $this->messagesPause());

        $pauses = $action->creer($donnees['jours'], $donnees['heure_debut'], $donnees['heure_fin'], $donnees['libelle'] ?? null);

        return response()->json(['data' => array_map(fn (Pause $p) => $this->presenterPause($p), $pauses)], 201);
    }

    public function modifierPause(Request $request, Pause $pause, GererPauses $action): JsonResponse
    {
        $donnees = $request->validate(['jour_semaine' => ['required', 'integer', 'between:1,6'], ...$this->reglesPause()], $this->messagesPause());

        $pause = $action->modifier($pause, $donnees['jour_semaine'], $donnees['heure_debut'], $donnees['heure_fin'], $donnees['libelle'] ?? null);

        return response()->json(['data' => $this->presenterPause($pause)]);
    }

    public function supprimerPause(Pause $pause, GererPauses $action): Response
    {
        $action->supprimer($pause);

        return response()->noContent();
    }

    /** « Lundi : tout supprimer » pour une classe (décision 073). */
    public function viderJournee(Request $request, EnregistrerCours $action): JsonResponse
    {
        $donnees = $request->validate([
            'classe_id' => ['required', 'integer'],
            'jour_semaine' => ['required', 'integer', 'between:1,6'],
        ], ['jour_semaine.between' => 'Jour : du lundi au samedi.']);

        $classe = Classe::with('annee')->find($donnees['classe_id'])
            ?? throw ValidationException::withMessages(['classe_id' => __('Cette classe n\'existe pas dans votre école.')]);

        return response()->json(['supprimes' => $action->viderJournee($classe, $donnees['jour_semaine'])]);
    }

    /** @return list<array<string, mixed>> */
    private function pauses(): array
    {
        return Pause::orderBy('jour_semaine')->orderBy('heure_debut')->get()
            ->map(fn (Pause $p) => $this->presenterPause($p))->all();
    }

    /** @return array<string, mixed> */
    private function presenterPause(Pause $pause): array
    {
        return [
            'id' => $pause->id,
            'jour_semaine' => $pause->jour_semaine,
            'jour' => Cours::JOURS[$pause->jour_semaine],
            'heure_debut' => $pause->heure_debut,
            'heure_fin' => $pause->heure_fin,
            'libelle' => $pause->libelle,
        ];
    }

    /** @return array<string, list<mixed>> */
    private function reglesPause(): array
    {
        return [
            'heure_debut' => ['required', 'date_format:H:i', 'after_or_equal:'.Cours::PREMIERE_HEURE],
            'heure_fin' => ['required', 'date_format:H:i', 'after:heure_debut', 'before_or_equal:'.Cours::DERNIERE_HEURE],
            'libelle' => ['sometimes', 'nullable', 'string', 'max:50'],
        ];
    }

    /** @return array<string, string> */
    private function messagesPause(): array
    {
        return [
            ...$this->messages(),
            'jours.required' => 'Choisissez au moins un jour.',
            'jours.*.between' => 'Jour : du lundi au samedi.',
            'jours.*.distinct' => 'Ce jour est choisi deux fois.',
            'heure_debut.after_or_equal' => 'Les pauses ont lieu entre '.Cours::PREMIERE_HEURE.' et '.Cours::DERNIERE_HEURE.'.',
            'heure_fin.before_or_equal' => 'Les pauses ont lieu entre '.Cours::PREMIERE_HEURE.' et '.Cours::DERNIERE_HEURE.'.',
        ];
    }

    /** @return array<string, list<mixed>> */
    private function regles(): array
    {
        return [
            'matiere_id' => ['required', 'integer'],
            'jour_semaine' => ['required', 'integer', 'between:1,6'],
            'heure_debut' => ['required', 'date_format:H:i', 'after_or_equal:'.Cours::PREMIERE_HEURE],
            'heure_fin' => ['required', 'date_format:H:i', 'after:heure_debut', 'before_or_equal:'.Cours::DERNIERE_HEURE],
        ];
    }

    /** @return array<string, string> */
    private function messages(): array
    {
        $plage = 'Les cours ont lieu entre '.Cours::PREMIERE_HEURE.' et '.Cours::DERNIERE_HEURE.'.';

        return [
            'matiere_id.required' => 'Choisissez la matière du cours.',
            'jour_semaine.required' => 'Choisissez le jour.',
            'jour_semaine.between' => 'Jour : du lundi au samedi.',
            'heure_debut.date_format' => 'Heure de début au format 07:30.',
            'heure_fin.date_format' => 'Heure de fin au format 09:30.',
            'heure_debut.after_or_equal' => $plage,
            'heure_fin.before_or_equal' => $plage,
            'heure_fin.after' => 'L\'heure de fin doit venir après l\'heure de début.',
        ];
    }

    private function matiere(int $id): Matiere
    {
        $matiere = Matiere::with('classe.annee')->find($id);

        if ($matiere === null || $matiere->classe === null) {
            throw ValidationException::withMessages(['matiere_id' => __('Cette matière n\'existe pas dans votre école.')]);
        }

        return $matiere;
    }

    /**
     * L'enseignant de chaque cours, en une seule requête.
     *
     * @param  Collection<int, Cours>  $cours
     * @return list<array<string, mixed>>
     */
    private function presenterTout(Collection $cours): array
    {
        $enseignants = ProfesseurMatiere::query()
            ->whereIn('matiere_id', $cours->pluck('matiere_id')->unique())->whereNull('date_fin')
            ->with('professeur.compte')->get()->keyBy('matiere_id');

        return $cours->map(function (Cours $c) use ($enseignants) {
            $professeur = $enseignants->get($c->matiere_id)?->professeur;

            return [
                'id' => $c->id,
                'jour_semaine' => $c->jour_semaine,
                'jour' => Cours::JOURS[$c->jour_semaine],
                'heure_debut' => $c->heure_debut,
                'heure_fin' => $c->heure_fin,
                'classe' => ['id' => $c->classe->id, 'nom' => $c->classe->nom, 'salle' => $c->classe->salle],
                'matiere' => ['id' => $c->matiere->id, 'code' => $c->matiere->code, 'nom' => $c->matiere->nom],
                'enseignant' => $professeur === null ? null : ['id' => $professeur->id, 'nom' => $professeur->nomAffiche()],
                'modifie_le' => $c->modifie_le?->toIso8601String(),
                'changement' => $c->changement,
            ];
        })->values()->all();
    }
}
