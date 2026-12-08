<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Enseignants\Modeles\Professeur;
use App\Domaines\Enseignants\Modeles\ProfesseurMatiere;
use App\Domaines\Structure\Modeles\Matiere;
use App\Domaines\VieScolaire\Actions\EnregistrerCours;
use App\Domaines\VieScolaire\Modeles\Cours;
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

        return response()->json(['data' => $this->presenterTout($cours)]);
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
            throw ValidationException::withMessages(['matiere_id' => 'Cette matière n\'existe pas dans votre école.']);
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
