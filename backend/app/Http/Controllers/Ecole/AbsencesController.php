<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Enseignants\Modeles\ProfesseurMatiere;
use App\Domaines\VieScolaire\Actions\GererAbsences;
use App\Domaines\VieScolaire\Actions\GererJustifications;
use App\Domaines\VieScolaire\Modeles\AbsenceRetard;
use App\Domaines\VieScolaire\Modeles\Appel;
use App\Domaines\VieScolaire\Modeles\Cours;
use App\Domaines\VieScolaire\Modeles\JustificationAbsence;
use App\Http\Controllers\Controller;
use App\Socle\Fichiers\TelechargementControle;
use App\Socle\Temps\HeureLocale;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Page « Absences et retards » de la secrétaire (droit « absences ») :
 * la liste du jour, la saisie à la main, la justification directe, le suivi
 * des appels des enseignants et les justifications envoyées par les parents.
 */
class AbsencesController extends Controller
{
    /** Au plus un trimestre d'un coup, pour garder la liste légère. */
    private const JOURS_MAX = 93;

    /** Plafond de lignes renvoyées d'un coup (filtrer par classe ou période sinon). */
    private const LIGNES_MAX = 1000;

    public function lister(Request $request): JsonResponse
    {
        $filtres = $request->validate([
            'du' => ['nullable', 'date_format:Y-m-d'],
            'au' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:du'],
            'classe_id' => ['nullable', 'integer'],
            'statut' => ['nullable', Rule::in(AbsenceRetard::STATUTS)],
            'type' => ['nullable', Rule::in(AbsenceRetard::TYPES)],
        ], ['au.after_or_equal' => 'La fin de la période doit venir après son début.']);

        $du = $filtres['du'] ?? HeureLocale::aujourdhui();
        $au = $filtres['au'] ?? $du;
        $this->verifierPeriode($du, $au);

        $absences = AbsenceRetard::query()
            ->whereBetween('date_absence', [$du, $au])
            ->when($filtres['classe_id'] ?? null, fn ($q, $id) => $q->whereHas('inscription', fn ($i) => $i->where('classe_id', $id)))
            ->when($filtres['statut'] ?? null, fn ($q, $s) => $q->where('statut', $s))
            ->when($filtres['type'] ?? null, fn ($q, $t) => $q->where('type', $t))
            ->with(['inscription.eleve', 'inscription.classe', 'matiere', 'justifications' => fn ($q) => $q->latest('id')])
            ->orderByDesc('date_absence')->orderBy('heure_debut')->orderBy('id')
            ->limit(self::LIGNES_MAX)->get();

        return response()->json(['du' => $du, 'au' => $au, 'data' => $absences->map(fn ($a) => self::presenter($a))->all()]);
    }

    public function saisir(Request $request, GererAbsences $action): JsonResponse
    {
        $donnees = $request->validate([
            'inscription_id' => ['required', 'integer'],
            'type' => ['required', Rule::in(AbsenceRetard::TYPES)],
            'date_absence' => ['required', 'date_format:Y-m-d'],
            'heure_debut' => ['nullable', 'date_format:H:i', 'required_with:heure_fin'],
            'heure_fin' => ['nullable', 'date_format:H:i', 'after:heure_debut'],
            'duree_minutes' => ['nullable', 'integer', 'min:1', 'max:840', 'required_if:type,retard'],
            'matiere_id' => ['nullable', 'integer'],
            'motif' => ['nullable', 'string', 'max:500'],
        ], [
            'type.in' => 'Choisissez « absence » ou « retard ».',
            'date_absence.required' => 'Indiquez la date.',
            'heure_fin.after' => "L'heure de fin doit venir après l'heure de début.",
            'duree_minutes.required_if' => 'Indiquez le retard en minutes.',
        ]);

        $absence = $action->saisir($donnees, $this->utilisateur($request));

        return response()->json(['data' => self::presenter($absence->load(['inscription.eleve', 'inscription.classe', 'matiere', 'justifications']))], 201);
    }

    public function justifier(Request $request, AbsenceRetard $absence, GererAbsences $action): JsonResponse
    {
        $donnees = $request->validate(['motif' => ['required', 'string', 'max:500']], ['motif.required' => 'Indiquez le motif (par exemple « Maladie, certificat apporté »).']);

        $absence = $action->justifier($absence, $donnees['motif'], $this->utilisateur($request));

        return response()->json(['data' => self::presenter($absence->load(['inscription.eleve', 'inscription.classe', 'matiere', 'justifications']))]);
    }

    /** Suivi des appels d'un jour : quels cours ont eu leur appel. */
    public function appels(Request $request): JsonResponse
    {
        $request->validate(['date' => ['nullable', 'date_format:Y-m-d']]);
        $date = $request->string('date')->toString() ?: HeureLocale::aujourdhui();
        $jour = Carbon::parse($date)->dayOfWeekIso;

        $cours = Cours::where('jour_semaine', $jour)->with(['classe.annee', 'matiere'])->orderBy('heure_debut')->get()
            ->filter(fn (Cours $c) => $c->classe !== null && $c->matiere !== null && $c->classe->annee->estModifiable());
        $appels = Appel::whereIn('emploi_temps_id', $cours->pluck('id'))->where('date_cours', $date)
            ->with('professeur.compte')->withCount([
                'signalements as absents' => fn ($q) => $q->where('statut', 'absent'),
                'signalements as retards' => fn ($q) => $q->where('statut', 'retard'),
            ])->get()->keyBy('emploi_temps_id');
        $enseignants = ProfesseurMatiere::query()->enCours()->whereIn('matiere_id', $cours->pluck('matiere_id'))
            ->with('professeur.compte')->get()->keyBy('matiere_id');

        return response()->json(['date' => $date, 'data' => $cours->map(function (Cours $c) use ($appels, $enseignants) {
            $appel = $appels->get($c->id);

            return [
                'cours_id' => $c->id, 'heure_debut' => $c->heure_debut, 'heure_fin' => $c->heure_fin,
                'classe' => $c->classe->nom, 'matiere' => $c->matiere->nom,
                'enseignant' => $enseignants->get($c->matiere_id)?->professeur?->nomAffiche(),
                'appel' => $appel === null ? null : [
                    'valide_le' => $appel->valide_le->toIso8601String(), 'corrige_le' => $appel->corrige_le?->toIso8601String(),
                    'par' => $appel->professeur->nomAffiche(), 'effectif' => $appel->effectif,
                    'absents' => $appel->absents, 'retards' => $appel->retards,
                ],
            ];
        })->values()->all()]);
    }

    public function justifications(Request $request): JsonResponse
    {
        $request->validate(['statut' => ['nullable', Rule::in(JustificationAbsence::STATUTS)]]);

        $liste = JustificationAbsence::where('statut', $request->string('statut')->toString() ?: 'en_attente')
            ->with(['absence.inscription.eleve', 'absence.inscription.classe', 'absence.matiere', 'tuteur'])
            ->latest('id')->limit(300)->get();

        return response()->json(['data' => $liste->map(fn (JustificationAbsence $j) => [
            ...self::presenterJustification($j),
            'absence' => self::presenter($j->absence, false),
            'parent' => $j->tuteur->nomComplet(),
        ])->all()]);
    }

    public function accepter(Request $request, JustificationAbsence $justification, GererJustifications $action): JsonResponse
    {
        return response()->json(['data' => self::presenterJustification($action->accepter($justification, $this->utilisateur($request)))]);
    }

    public function refuser(Request $request, JustificationAbsence $justification, GererJustifications $action): JsonResponse
    {
        $donnees = $request->validate(['motif_refus' => ['required', 'string', 'max:255']], [
            'motif_refus.required' => 'Dites au parent pourquoi la justification est refusée.',
        ]);

        return response()->json(['data' => self::presenterJustification($action->refuser($justification, $donnees['motif_refus'], $this->utilisateur($request)))]);
    }

    /** Pièce jointe : la secrétaire (droit « absences ») ou le parent qui l'a envoyée ; sinon 404. */
    public function pieceJointe(Request $request, JustificationAbsence $justification, TelechargementControle $controle): StreamedResponse
    {
        if ($justification->piece_jointe_chemin === null) {
            throw new NotFoundHttpException;
        }

        $utilisateur = $request->user();

        return $controle->telecharger($justification, $utilisateur instanceof Utilisateur ? $utilisateur : null);
    }

    /** @return array<string, mixed> */
    public static function presenter(AbsenceRetard $a, bool $avecJustification = true): array
    {
        $inscription = $a->inscription;
        $derniere = $avecJustification ? $a->justifications->first() : null;

        return [
            'id' => $a->id, 'type' => $a->type, 'date_absence' => $a->date_absence->toDateString(),
            'heure_debut' => $a->heure_debut, 'heure_fin' => $a->heure_fin, 'duree_minutes' => $a->duree_minutes,
            'matiere' => $a->matiere?->nom, 'motif' => $a->motif, 'statut' => $a->statut,
            'depuis_appel' => $a->emploi_temps_id !== null,
            'eleve' => ['id' => $inscription->eleve->id, 'nom' => $inscription->eleve->nom, 'prenom' => $inscription->eleve->prenom],
            'classe' => ['id' => $inscription->classe->id, 'nom' => $inscription->classe->nom],
            'justification' => $derniere === null ? null : self::presenterJustification($derniere),
        ];
    }

    /** @return array<string, mixed> */
    public static function presenterJustification(JustificationAbsence $j): array
    {
        return [
            'id' => $j->id, 'motif' => $j->motif, 'libelle_motif' => GererJustifications::LIBELLES_MOTIF[$j->motif],
            'message' => $j->message, 'statut' => $j->statut, 'motif_refus' => $j->motif_refus,
            'piece_jointe' => $j->piece_jointe_nom === null ? null : ['nom' => $j->piece_jointe_nom, 'taille' => $j->piece_jointe_taille],
            'envoyee_le' => $j->created_at?->toIso8601String(), 'traitee_le' => $j->traitee_le?->toIso8601String(),
        ];
    }

    private function verifierPeriode(string $du, string $au): void
    {
        if (Carbon::parse($du)->diffInDays(Carbon::parse($au)) > self::JOURS_MAX) {
            throw ValidationException::withMessages(['au' => 'Choisissez une période de 3 mois au plus.']);
        }
    }

    private function utilisateur(Request $request): Utilisateur
    {
        $utilisateur = $request->user();

        return $utilisateur instanceof Utilisateur ? $utilisateur : throw new AccessDeniedHttpException;
    }
}
