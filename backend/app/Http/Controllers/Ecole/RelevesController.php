<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\Evaluations\Actions\CircuitReleve;
use App\Domaines\Evaluations\Actions\GererEvaluations;
use App\Domaines\Evaluations\Actions\ListerReleves;
use App\Domaines\Evaluations\Modeles\Evaluation;
use App\Domaines\Evaluations\Modeles\HistoriqueNote;
use App\Domaines\Evaluations\Modeles\Note;
use App\Domaines\Structure\Modeles\Matiere;
use App\Domaines\Structure\Modeles\PeriodeScolaire;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Relevés de notes côté direction (lot 4b, décisions 061 et 080). Droit « notes.valider ».
 *
 * Un relevé = les évaluations d'une matière pour une séquence. Il n'a pas de
 * table : son état se calcule à partir du statut de ses évaluations.
 *
 *  - GET  releves?sequence_id=&classe_id=          tous les relevés de la séquence ;
 *  - GET  releves/{matiere}/{periode}               la fiche : élèves, notes, historique ;
 *  - POST releves/{matiere}/{periode}/valider       soumise → validée ;
 *  - POST releves/{matiere}/{periode}/corriger      soumise ou envoyée en partie → à corriger ;
 *  - POST releves/{matiere}/{periode}/rouvrir       validée → à corriger (motif).
 */
class RelevesController extends Controller
{
    private const HISTORIQUE_MAX = 200;

    public function lister(Request $request, ListerReleves $liste): JsonResponse
    {
        $donnees = $request->validate([
            'sequence_id' => ['required', 'integer'],
            'classe_id' => ['nullable', 'integer'],
        ], ['sequence_id.required' => 'Choisissez une séquence.']);

        $sequence = PeriodeScolaire::where('id', $donnees['sequence_id'])->where('type', 'sequence')->first();

        if ($sequence === null) {
            throw ValidationException::withMessages(['sequence_id' => __('Choisissez une séquence.')]);
        }

        $matieres = Matiere::query()
            ->whereHas('classe', fn ($q) => $q->where('annee_scolaire_id', $sequence->annee_scolaire_id))
            ->when(isset($donnees['classe_id']), fn ($q) => $q->where('classe_id', $donnees['classe_id']))
            ->with('classe')->orderBy('classe_id')->orderBy('ordre_affichage')->orderBy('nom')->get();

        return response()->json([
            'sequence' => ['id' => $sequence->id, 'numero' => $sequence->numero, 'libelle' => $sequence->libelle, 'saisie_ouverte' => $sequence->saisieOuverte(), 'dates_saisie' => $sequence->fenetreSaisie()],
            'data' => $liste->pour($matieres, $sequence),
        ]);
    }

    public function afficher(Matiere $matiere, PeriodeScolaire $periode, GererEvaluations $gestion): JsonResponse
    {
        $matiere->loadMissing('classe');

        if ($matiere->classe === null) {
            throw new NotFoundHttpException;
        }

        $sequence = $gestion->sequenceDe($matiere, $periode->id, 'releve');
        $evaluations = Evaluation::where('matiere_id', $matiere->id)->where('periode_id', $sequence->id)->orderBy('date_evaluation')->orderBy('id')->get();
        // La direction voit les notes envoyées ; un brouillon reste chez l'enseignant (décision 083).
        $notes = Note::whereIn('evaluation_id', $evaluations->modelKeys())->whereNotNull('envoyee_at')->get()->groupBy('inscription_id');
        $inscriptions = Inscription::query()
            ->whereIn('inscriptions.statut', Inscription::STATUTS_EN_COURS)
            ->where('inscriptions.classe_id', $matiere->classe_id)
            ->join('eleves', 'eleves.id', '=', 'inscriptions.eleve_id')
            ->orderBy('eleves.nom')->orderBy('eleves.prenom')
            ->select('inscriptions.*')->with('eleve')->get();
        // Une note tapée mais pas encore envoyée n'apparaît pas non plus dans l'historique.
        $historique = HistoriqueNote::whereIn('evaluation_id', $evaluations->modelKeys())
            ->whereNotExists(fn ($q) => $q->from('notes')
                ->whereColumn('notes.evaluation_id', 'historique_notes.evaluation_id')
                ->whereColumn('notes.inscription_id', 'historique_notes.inscription_id')
                ->whereNull('notes.envoyee_at'))
            ->with(['auteur', 'inscription.eleve'])->orderByDesc('id')->limit(self::HISTORIQUE_MAX)->get();

        return response()->json([
            'matiere' => ['id' => $matiere->id, 'nom' => $matiere->nom, 'coefficient' => $matiere->coefficient],
            'classe' => ['id' => $matiere->classe->id, 'nom' => $matiere->classe->nom],
            'sequence' => ['id' => $sequence->id, 'libelle' => $sequence->libelle, 'saisie_ouverte' => $sequence->saisieOuverte(), 'dates_saisie' => $sequence->fenetreSaisie()],
            'etat' => CircuitReleve::etat($evaluations->pluck('statut')),
            'evaluations' => $evaluations->map(fn (Evaluation $e) => [
                'id' => $e->id, 'type' => $e->type, 'libelle' => $e->libelle,
                'date_evaluation' => $e->date_evaluation->toDateString(),
                'note_sur' => $e->note_sur, 'poids' => $e->poids, 'statut' => $e->statut, 'motif_rejet' => $e->motif_rejet,
            ])->values()->all(),
            'eleves' => $inscriptions->map(fn (Inscription $i) => [
                'inscription_id' => $i->id,
                'eleve' => ['id' => $i->eleve->id, 'nom' => $i->eleve->nom, 'prenom' => $i->eleve->prenom],
                'notes' => $notes->get($i->id, collect())->map(fn (Note $n) => [
                    'evaluation_id' => $n->evaluation_id, 'statut' => $n->statut, 'valeur' => $n->valeur,
                    'envoyee_le' => $n->envoyee_at?->toIso8601String(), 'zero_automatique' => $n->zero_automatique,
                ])->values()->all(),
            ])->values()->all(),
            'historique' => $historique->map(fn (HistoriqueNote $h) => [
                'evaluation_id' => $h->evaluation_id,
                'eleve' => $h->inscription?->eleve?->nomComplet(),
                'ancien' => ['statut' => $h->ancien_statut, 'valeur' => $h->ancienne_valeur],
                'nouveau' => ['statut' => $h->nouveau_statut, 'valeur' => $h->nouvelle_valeur],
                'motif' => $h->motif,
                'par' => $h->auteur?->nomComplet(),
                'le' => $h->created_at?->toIso8601String(),
            ])->values()->all(),
        ]);
    }

    public function valider(Request $request, Matiere $matiere, PeriodeScolaire $periode, CircuitReleve $circuit): JsonResponse
    {
        $circuit->valider($matiere, $periode, $this->utilisateur($request));

        return response()->json(['message' => __('Relevé validé.')]);
    }

    public function corriger(Request $request, Matiere $matiere, PeriodeScolaire $periode, CircuitReleve $circuit): JsonResponse
    {
        $donnees = $request->validate(['commentaire' => ['required', 'string', 'max:500']], [
            'commentaire.required' => 'Dites à l\'enseignant ce qu\'il faut corriger.',
        ]);
        $circuit->demanderCorrection($matiere, $periode, $donnees['commentaire']);

        return response()->json(['message' => __('Relevé renvoyé à l\'enseignant pour correction.')]);
    }

    public function rouvrir(Request $request, Matiere $matiere, PeriodeScolaire $periode, CircuitReleve $circuit): JsonResponse
    {
        $donnees = $request->validate(['motif' => ['required', 'string', 'max:500']], [
            'motif.required' => 'Dites pourquoi ce relevé est rouvert.',
        ]);
        $circuit->rouvrir($matiere, $periode, $donnees['motif']);

        return response()->json(['message' => __('Relevé rouvert : l\'enseignant peut corriger ses notes.')]);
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
