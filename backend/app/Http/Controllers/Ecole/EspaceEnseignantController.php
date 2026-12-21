<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\Enseignants\Modeles\Professeur;
use App\Domaines\Enseignants\Modeles\ProfesseurMatiere;
use App\Domaines\Evaluations\Actions\ListerReleves;
use App\Domaines\Evaluations\Modeles\Evaluation;
use App\Domaines\Evaluations\Modeles\Note;
use App\Domaines\Structure\Modeles\Classe;
use App\Domaines\Structure\Modeles\Matiere;
use App\Domaines\Structure\Modeles\PeriodeScolaire;
use App\Domaines\VieScolaire\Actions\SuiviAppels;
use App\Domaines\VieScolaire\Modeles\AbsenceRetard;
use App\Domaines\VieScolaire\Modeles\Cours;
use App\Http\Controllers\Controller;
use App\Socle\Temps\HeureLocale;
use Illuminate\Database\Eloquent\Collection as Liste;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;

/**
 * Espace enseignant sur le serveur (lot 9e-2). Pas de droit à cocher :
 * la règle est « faire cours dans la classe » ou « en être le titulaire ».
 *
 *  - GET enseignant/classes                    mes classes, mes matières, mes heures ;
 *  - GET enseignant/classes/{classe}/eleves    les élèves d'une de mes classes ;
 *  - GET enseignant/emploi-du-temps            mes cours de la semaine ;
 *  - GET enseignant/classe-principale          résultats provisoires de ma classe principale
 *                                              (consultation seulement, règle du 25/11/2026) ;
 *  - GET enseignant/classe-principale/appels   les appels du jour de cette classe.
 */
class EspaceEnseignantController extends Controller
{
    public function classes(Request $request): JsonResponse
    {
        $professeur = $this->professeur($request);
        $matieres = $this->mesMatieres($professeur);
        $minutes = Cours::whereIn('matiere_id', $matieres->modelKeys())->get()
            ->groupBy('matiere_id')->map(fn (Collection $c) => $c->sum(fn (Cours $x) => $this->minutes($x)));
        $principale = $this->titulaireDe($professeur);
        $classes = $matieres->pluck('classe')->unique('id')->values();
        if ($principale !== null && ! $classes->contains('id', $principale->id)) {
            $classes->push($principale);
        }
        $effectifs = $this->effectifs($classes->pluck('id')->all());

        return response()->json([
            'titulaire' => $principale === null ? null : ['id' => $principale->id, 'nom' => $principale->nom],
            'data' => $classes->sortBy('nom')->map(fn (Classe $c) => [
                'id' => $c->id,
                'nom' => $c->nom,
                'salle' => $c->salle,
                'effectif' => (int) ($effectifs[$c->id] ?? 0),
                'principale' => $c->id === $principale?->id,
                'matieres' => $matieres->where('classe_id', $c->id)->map(fn (Matiere $m) => [
                    'id' => $m->id, 'nom' => $m->nom, 'coefficient' => (float) $m->coefficient,
                    'heures' => $this->heures((int) ($minutes[$m->id] ?? 0)),
                ])->values()->all(),
            ])->values()->all(),
        ]);
    }

    public function eleves(Request $request, Classe $classe): JsonResponse
    {
        $professeur = $this->professeur($request);
        $faitCours = $this->mesMatieres($professeur)->contains('classe_id', $classe->id);

        if (! $faitCours && $classe->professeur_principal_id !== $professeur->id) {
            throw new AccessDeniedHttpException(__('Vous ne faites pas cours dans cette classe.'));
        }

        return response()->json(['data' => $this->inscrits($classe->id)->map(fn (Inscription $i) => [
            'id' => $i->eleve->id, 'inscription_id' => $i->id, 'nom' => $i->eleve->nom, 'prenom' => $i->eleve->prenom,
            'matricule' => $i->eleve->matricule, 'sexe' => $i->eleve->sexe,
        ])->values()->all()]);
    }

    public function emploiDuTemps(Request $request): JsonResponse
    {
        $matieres = $this->mesMatieres($this->professeur($request));
        $cours = Cours::whereIn('matiere_id', $matieres->modelKeys())->with(['classe', 'matiere'])
            ->orderBy('jour_semaine')->orderBy('heure_debut')->get()
            ->filter(fn (Cours $c) => $c->classe !== null && $c->matiere !== null);

        return response()->json(['data' => $cours->map(fn (Cours $c) => [
            'id' => $c->id, 'jour_semaine' => $c->jour_semaine, 'jour' => Cours::JOURS[$c->jour_semaine],
            'heure_debut' => $c->heure_debut, 'heure_fin' => $c->heure_fin,
            'classe' => ['id' => $c->classe->id, 'nom' => $c->classe->nom, 'salle' => $c->classe->salle],
            'matiere' => ['id' => $c->matiere->id, 'nom' => $c->matiere->nom],
            'changement' => $c->changement,
        ])->values()->all()]);
    }

    public function classePrincipale(Request $request, ListerReleves $liste): JsonResponse
    {
        $request->validate(['sequence_id' => ['nullable', 'integer']]);
        $classe = $this->titulaireDe($this->professeur($request));

        if ($classe === null) {
            throw new AccessDeniedHttpException(__('Ces pages sont réservées au professeur principal de la classe.'));
        }

        $sequences = PeriodeScolaire::where('annee_scolaire_id', $classe->annee_scolaire_id)->where('type', 'sequence')->orderBy('numero')->get();
        // Par défaut : la dernière séquence commencée (sinon la première).
        $sequence = $request->filled('sequence_id')
            ? $sequences->firstWhere('id', $request->integer('sequence_id'))
            : ($sequences->filter(fn (PeriodeScolaire $s) => $s->date_debut->isPast())->last() ?? $sequences->first());

        if ($sequence === null) {
            throw new AccessDeniedHttpException(__('Cette séquence n\'appartient pas à l\'année de votre classe.'));
        }

        $precedente = $sequences->firstWhere('numero', $sequence->numero - 1);
        $matieres = Matiere::where('classe_id', $classe->id)->with('classe')->orderBy('ordre_affichage')->orderBy('nom')->get();
        $inscrits = $this->inscrits($classe->id);
        $notes = $this->notesSur20($matieres, $sequence);
        $avant = $precedente === null ? [] : $this->notesSur20($matieres, $precedente);
        $absences = AbsenceRetard::whereIn('inscription_id', $inscrits->modelKeys())->where('type', 'absence')
            ->selectRaw('inscription_id, SUM(COALESCE(duree_minutes, 0)) AS m')->groupBy('inscription_id')->pluck('m', 'inscription_id');

        return response()->json([
            'classe' => ['id' => $classe->id, 'nom' => $classe->nom],
            'sequence' => ['id' => $sequence->id, 'numero' => $sequence->numero, 'libelle' => $sequence->libelle, 'dates_saisie' => $sequence->fenetreSaisie()],
            'sequences' => $sequences->map(fn (PeriodeScolaire $s) => ['id' => $s->id, 'numero' => $s->numero, 'libelle' => $s->libelle])->values()->all(),
            'matieres' => array_map(function (array $ligne) use ($notes) {
                $valeurs = array_values($notes[$ligne['matiere']['id']] ?? []);

                return [...$ligne,
                    'moyenne' => $valeurs === [] ? null : round(array_sum($valeurs) / count($valeurs), 2),
                    'reussite' => $valeurs === [] ? null : (int) round(100 * count(array_filter($valeurs, fn (float $v) => $v >= 10)) / count($valeurs)),
                ];
            }, $liste->pour($matieres, $sequence)),
            'eleves' => $inscrits->map(fn (Inscription $i) => [
                'inscription_id' => $i->id, 'nom' => $i->eleve->nom, 'prenom' => $i->eleve->prenom, 'matricule' => $i->eleve->matricule,
                'moyenne' => $this->moyenneGenerale($matieres, $notes, $i->id),
                'moyenne_precedente' => $this->moyenneGenerale($matieres, $avant, $i->id),
                'absence_minutes' => (int) ($absences[$i->id] ?? 0),
            ])->values()->all(),
        ]);
    }

    /** Titulaire : les appels du jour de sa classe principale, en consultation seulement. */
    public function appelsClasse(Request $request, SuiviAppels $suivi): JsonResponse
    {
        $request->validate(['date' => ['nullable', 'date_format:Y-m-d']]);
        $classe = $this->titulaireDe($this->professeur($request));

        if ($classe === null) {
            throw new AccessDeniedHttpException(__('Ces pages sont réservées au professeur principal de la classe.'));
        }

        $date = $request->string('date')->toString() ?: HeureLocale::aujourdhui();

        return response()->json(['date' => $date, 'data' => $suivi->pour($date, $classe->id)]);
    }

    /**
     * Note de séquence par matière et par élève, ramenée sur 20 et pondérée,
     * avec les seules notes envoyées (un brouillon reste chez son enseignant).
     *
     * @param  Liste<int, Matiere>  $matieres
     * @return array<int, array<int, float>> matiere_id → inscription_id → note sur 20
     */
    private function notesSur20(Liste $matieres, PeriodeScolaire $sequence): array
    {
        $evaluations = Evaluation::whereIn('matiere_id', $matieres->modelKeys())->where('periode_id', $sequence->id)->get()->keyBy('id');
        $sommes = [];

        foreach (Note::whereIn('evaluation_id', $evaluations->keys())->whereNotNull('envoyee_at')->where('statut', 'saisie')->get() as $note) {
            $e = $evaluations[$note->evaluation_id];
            $poids = (float) $e->poids;
            [$total, $poidsTotal] = $sommes[$e->matiere_id][$note->inscription_id] ?? [0.0, 0.0];
            $sommes[$e->matiere_id][$note->inscription_id] = [$total + (float) $note->valeur * 20 / (float) $e->note_sur * $poids, $poidsTotal + $poids];
        }

        return array_map(fn (array $eleves) => array_map(fn (array $s) => round($s[0] / max($s[1], 0.01), 2), $eleves), $sommes);
    }

    /**
     * @param  Liste<int, Matiere>  $matieres
     * @param  array<int, array<int, float>>  $notes
     */
    private function moyenneGenerale(Liste $matieres, array $notes, int $inscriptionId): ?float
    {
        $total = 0.0;
        $coefficients = 0.0;

        foreach ($matieres as $m) {
            if (isset($notes[$m->id][$inscriptionId])) {
                $total += $notes[$m->id][$inscriptionId] * (float) $m->coefficient;
                $coefficients += (float) $m->coefficient;
            }
        }

        return $coefficients > 0 ? round($total / $coefficients, 2) : null;
    }

    /** @return Liste<int, Matiere> */
    private function mesMatieres(Professeur $professeur): Liste
    {
        return Matiere::whereIn('id', ProfesseurMatiere::query()->enCours()->where('professeur_id', $professeur->id)->select('matiere_id'))
            ->whereHas('classe.annee', fn ($q) => $q->where('statut', 'active'))
            ->with('classe')->orderBy('classe_id')->orderBy('ordre_affichage')->orderBy('nom')->get();
    }

    private function titulaireDe(Professeur $professeur): ?Classe
    {
        return Classe::where('professeur_principal_id', $professeur->id)
            ->whereHas('annee', fn ($q) => $q->where('statut', 'active'))->first();
    }

    /** @return Liste<int, Inscription> */
    private function inscrits(int $classeId): Liste
    {
        return Inscription::query()->whereIn('inscriptions.statut', Inscription::STATUTS_EN_COURS)
            ->where('inscriptions.classe_id', $classeId)
            ->join('eleves', 'eleves.id', '=', 'inscriptions.eleve_id')
            ->orderBy('eleves.nom')->orderBy('eleves.prenom')
            ->select('inscriptions.*')->with('eleve')->get();
    }

    /**
     * @param  list<int>  $classes
     * @return Collection<int, int>
     */
    private function effectifs(array $classes): Collection
    {
        return Inscription::whereIn('classe_id', $classes)->whereIn('statut', Inscription::STATUTS_EN_COURS)
            ->selectRaw('classe_id, COUNT(*) AS n')->groupBy('classe_id')->pluck('n', 'classe_id');
    }

    private function minutes(Cours $c): int
    {
        [$h1, $m1] = array_map('intval', explode(':', $c->heure_debut));
        [$h2, $m2] = array_map('intval', explode(':', $c->heure_fin));

        return ($h2 * 60 + $m2) - ($h1 * 60 + $m1);
    }

    /** 120 minutes → 2 ; 90 minutes → 1.5. */
    private function heures(int $minutes): int|float
    {
        return $minutes % 60 === 0 ? intdiv($minutes, 60) : round($minutes / 60, 2);
    }

    private function professeur(Request $request): Professeur
    {
        /** @var Utilisateur $utilisateur */
        $utilisateur = $request->user();
        $professeur = Professeur::where('utilisateur_id', $utilisateur->id)->first();

        if ($professeur === null || ! $professeur->estActif()) {
            throw new AccessDeniedHttpException(__('Cet espace est réservé aux enseignants de l\'école.'));
        }

        return $professeur;
    }
}
