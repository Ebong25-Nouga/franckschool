<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\Enseignants\Modeles\Professeur;
use App\Domaines\Enseignants\Modeles\ProfesseurMatiere;
use App\Domaines\Evaluations\Actions\CircuitReleve;
use App\Domaines\Evaluations\Actions\GererEvaluations;
use App\Domaines\Evaluations\Actions\ListerReleves;
use App\Domaines\Evaluations\Actions\SaisirNotes;
use App\Domaines\Evaluations\Modeles\Evaluation;
use App\Domaines\Evaluations\Modeles\Note;
use App\Domaines\Structure\Modeles\Matiere;
use App\Domaines\Structure\Modeles\PeriodeScolaire;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Espace enseignant : « Mes notes » (lots 4a et 4b, décisions 061 et 080).
 *
 *  - GET    mes-releves?sequence_id=                      mes relevés et leur état ;
 *  - POST   releves/{matiere}/{periode}/soumettre         envoyer les notes tapées (en plusieurs fois) ;
 *  - GET    matieres/{matiere}/evaluations?sequence_id=   mes évaluations de la séquence ;
 *  - POST   matieres/{matiere}/evaluations                créer une évaluation ;
 *  - PUT    evaluations/{evaluation}                      la modifier (brouillon) ;
 *  - DELETE evaluations/{evaluation}                      la supprimer (brouillon) ;
 *  - GET    evaluations/{evaluation}/notes                les élèves et leurs notes ;
 *  - PUT    evaluations/{evaluation}/notes                enregistrer des notes (brouillon ;
 *                                                         une note envoyée ne change plus).
 *
 * Pas de droit à cocher : la règle est « assurer cette matière » (403 sinon).
 */
class MesNotesController extends Controller
{
    /** « Mes relevés » : une ligne par matière enseignée, pour la séquence choisie. */
    public function releves(Request $request, ListerReleves $liste): JsonResponse
    {
        $donnees = $request->validate(['sequence_id' => ['required', 'integer']], ['sequence_id.required' => 'Choisissez une séquence.']);
        $professeur = Professeur::where('utilisateur_id', $this->utilisateur($request)->id)->first();

        if ($professeur === null || ! $professeur->estActif()) {
            throw new AccessDeniedHttpException(__('Cet espace est réservé aux enseignants de l\'école.'));
        }

        $sequence = PeriodeScolaire::where('id', $donnees['sequence_id'])->where('type', 'sequence')->first();

        if ($sequence === null) {
            throw ValidationException::withMessages(['sequence_id' => __('Choisissez une séquence.')]);
        }

        $matieres = Matiere::whereIn('id', ProfesseurMatiere::query()->enCours()->where('professeur_id', $professeur->id)->select('matiere_id'))
            ->whereHas('classe', fn ($q) => $q->where('annee_scolaire_id', $sequence->annee_scolaire_id))
            ->with('classe')->orderBy('classe_id')->orderBy('ordre_affichage')->orderBy('nom')->get();

        return response()->json([
            'sequence' => ['id' => $sequence->id, 'numero' => $sequence->numero, 'libelle' => $sequence->libelle, 'saisie_ouverte' => $sequence->saisieOuverte(), 'dates_saisie' => $sequence->fenetreSaisie()],
            'data' => $liste->pour($matieres, $sequence),
        ]);
    }

    /**
     * L'enseignant envoie ses notes, même s'il manque des élèves (décision 083) :
     * « 25 notes envoyées. Il manque encore 5 notes… ». Complet → relevé soumis.
     */
    public function soumettre(Request $request, Matiere $matiere, PeriodeScolaire $periode, CircuitReleve $circuit): JsonResponse
    {
        $resultat = $circuit->soumettre($matiere, $periode, $this->utilisateur($request));
        $n = $resultat['envoyees'];
        $m = $resultat['manquantes'];

        $message = $resultat['etat'] === 'soumise'
            ? 'Relevé soumis à la direction.'
            : "{$n} ".($n > 1 ? 'notes envoyées' : 'note envoyée').". Il manque encore {$m} ".($m > 1 ? 'notes' : 'note').' : ajoutez-les tant que la saisie est ouverte.';

        return response()->json(['message' => $message, 'data' => $resultat]);
    }

    public function lister(Request $request, Matiere $matiere, GererEvaluations $action): JsonResponse
    {
        $donnees = $request->validate(['sequence_id' => ['required', 'integer']], [
            'sequence_id.required' => 'Choisissez une séquence.',
        ]);
        $action->enseignantDe($matiere, $this->utilisateur($request));
        $sequence = $action->sequenceDe($matiere, (int) $donnees['sequence_id']);

        $inscrits = Inscription::where('classe_id', $matiere->classe_id)->whereIn('statut', Inscription::STATUTS_EN_COURS);
        // « 2 / 3 notes » : seulement les élèves encore dans la classe.
        $evaluations = Evaluation::where('matiere_id', $matiere->id)->where('periode_id', $sequence->id)
            ->withCount(['notes' => fn ($q) => $q->whereIn('inscription_id', (clone $inscrits)->select('id'))])
            ->orderBy('date_evaluation')->orderBy('id')->get();
        $effectif = $inscrits->count();

        return response()->json([
            'matiere' => ['id' => $matiere->id, 'nom' => $matiere->nom, 'classe' => ['id' => $matiere->classe->id, 'nom' => $matiere->classe->nom]],
            'sequence' => ['id' => $sequence->id, 'numero' => $sequence->numero, 'libelle' => $sequence->libelle, 'saisie_ouverte' => $sequence->saisieOuverte(), 'dates_saisie' => $sequence->fenetreSaisie()],
            'effectif' => $effectif,
            'data' => $evaluations->map(fn (Evaluation $e) => [...$this->presenter($e), 'notes_saisies' => $e->notes_count])->all(),
        ]);
    }

    public function creer(Request $request, Matiere $matiere, GererEvaluations $action): JsonResponse
    {
        $donnees = $request->validate([
            'sequence_id' => ['required', 'integer'],
            ...$this->regles(true),
        ], $this->messages());

        $evaluation = $action->creer($matiere, $this->utilisateur($request), $donnees);

        return response()->json(['data' => $this->presenter($evaluation->refresh())], 201);
    }

    public function modifier(Request $request, Evaluation $evaluation, GererEvaluations $action): JsonResponse
    {
        $donnees = $request->validate($this->regles(false), $this->messages());

        $evaluation = $action->modifier($evaluation, $this->utilisateur($request), $donnees);

        return response()->json(['data' => $this->presenter($evaluation)]);
    }

    public function supprimer(Request $request, Evaluation $evaluation, GererEvaluations $action): Response
    {
        $action->supprimer($evaluation, $this->utilisateur($request));

        return response()->noContent();
    }

    public function notes(Request $request, Evaluation $evaluation, GererEvaluations $action, SaisirNotes $saisie): JsonResponse
    {
        $this->verifierLecture($request, $evaluation, $action);

        return response()->json(['data' => $this->presenterNotes($evaluation, $saisie)]);
    }

    public function enregistrerNotes(Request $request, Evaluation $evaluation, SaisirNotes $saisie): JsonResponse
    {
        $donnees = $request->validate([
            'notes' => ['present', 'array', 'max:200'],
            'notes.*.inscription_id' => ['required', 'integer'],
            'notes.*.statut' => ['required', Rule::in([...Note::STATUTS, SaisirNotes::AUCUNE])],
            'notes.*.valeur' => [
                'nullable', 'numeric', 'min:0', 'max:'.Evaluation::NOTE_SUR_MAX, 'decimal:0,2',
                'required_if:notes.*.statut,saisie', 'prohibited_if:notes.*.statut,'.SaisirNotes::AUCUNE,
            ],
            'notes.*.appreciation' => ['nullable', 'string', 'max:255'],
            'motif' => ['nullable', 'string', 'max:500'],
        ], [
            'notes.present' => 'Envoyez la liste des notes.',
            'notes.*.statut.in' => 'Tapez un nombre, 0 compris.',
            'notes.*.valeur.required_if' => 'Tapez un nombre, 0 compris.',
            'notes.*.valeur.prohibited_if' => 'Une case vide n\'a pas de note.',
            'notes.*.valeur.numeric' => 'La note est un nombre, par exemple 12,5.',
            'notes.*.valeur.min' => 'La note ne peut pas être négative.',
            'notes.*.valeur.decimal' => 'La note a au plus deux chiffres après la virgule.',
        ]);

        $saisie->executer($evaluation, $this->utilisateur($request), array_values($donnees['notes']), $donnees['motif'] ?? null);

        return response()->json(['data' => $this->presenterNotes($evaluation->refresh(), $saisie)]);
    }

    /** @return array<string, list<mixed>> */
    private function regles(bool $creation): array
    {
        $requis = $creation ? 'required' : 'sometimes';

        return [
            'type' => [$requis, Rule::in(Evaluation::TYPES)],
            'libelle' => [$requis, 'string', 'max:100'],
            'date_evaluation' => [$requis, 'date_format:Y-m-d'],
            'note_sur' => [$creation ? 'nullable' : 'sometimes', 'numeric', 'min:1', 'max:'.Evaluation::NOTE_SUR_MAX, 'decimal:0,2'],
            'poids' => [$creation ? 'nullable' : 'sometimes', 'numeric', 'min:0.25', 'max:'.Evaluation::POIDS_MAX, 'decimal:0,2'],
        ];
    }

    /** @return array<string, string> */
    private function messages(): array
    {
        return [
            'sequence_id.required' => 'Choisissez une séquence.',
            'type.in' => 'Choisissez : interrogation, devoir, composition, examen ou autre.',
            'libelle.required' => "Donnez un nom à l'évaluation, par exemple « Devoir 1 ».",
            'date_evaluation.date_format' => 'La date est au format AAAA-MM-JJ.',
            'note_sur.min' => 'Le barème est d\'au moins 1.',
            'note_sur.max' => 'Le barème ne dépasse pas '.Evaluation::NOTE_SUR_MAX.'.',
            'poids.min' => 'Le poids est d\'au moins 0,25.',
            'poids.max' => 'Le poids ne dépasse pas '.Evaluation::POIDS_MAX.'.',
        ];
    }

    /** Lecture : l'enseignant de la matière, même si la saisie est close. */
    private function verifierLecture(Request $request, Evaluation $evaluation, GererEvaluations $action): void
    {
        $evaluation->loadMissing(['matiere.classe', 'periode']);

        if ($evaluation->matiere === null || $evaluation->matiere->classe === null) {
            throw new NotFoundHttpException;
        }

        $action->enseignantDe($evaluation->matiere, $this->utilisateur($request));
    }

    /** @return array<string, mixed> */
    private function presenter(Evaluation $e): array
    {
        return [
            'id' => $e->id, 'matiere_id' => $e->matiere_id, 'sequence_id' => $e->periode_id,
            'type' => $e->type, 'libelle' => $e->libelle,
            'date_evaluation' => $e->date_evaluation->toDateString(),
            'note_sur' => $e->note_sur, 'poids' => $e->poids,
            'statut' => $e->statut, 'modifiable' => $e->estModifiable(), 'motif_rejet' => $e->motif_rejet,
        ];
    }

    /** @return array<string, mixed> */
    private function presenterNotes(Evaluation $evaluation, SaisirNotes $saisie): array
    {
        $evaluation->loadMissing('matiere');
        $notes = Note::where('evaluation_id', $evaluation->id)->get()->keyBy('inscription_id');

        return [
            'evaluation' => $this->presenter($evaluation),
            'eleves' => $saisie->elevesDe($evaluation)->map(function (Inscription $i) use ($notes) {
                $n = $notes->get($i->id);

                return [
                    'inscription_id' => $i->id,
                    'eleve' => ['id' => $i->eleve->id, 'nom' => $i->eleve->nom, 'prenom' => $i->eleve->prenom],
                    'statut' => $n?->statut, 'valeur' => $n?->valeur, 'appreciation' => $n?->appreciation,
                    'envoyee' => $n?->estEnvoyee() ?? false, 'zero_automatique' => $n?->zero_automatique ?? false,
                ];
            })->values()->all(),
        ];
    }

    private function utilisateur(Request $request): Utilisateur
    {
        $utilisateur = $request->user();

        if (! $utilisateur instanceof Utilisateur) {
            throw new AccessDeniedHttpException;
        }

        return $utilisateur;
    }
}
