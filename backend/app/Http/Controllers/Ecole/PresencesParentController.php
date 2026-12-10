<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Eleves\Modeles\Eleve;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\VieScolaire\Actions\GererJustifications;
use App\Domaines\VieScolaire\Modeles\AbsenceRetard;
use App\Domaines\VieScolaire\Modeles\Appel;
use App\Domaines\VieScolaire\Modeles\Cours;
use App\Domaines\VieScolaire\Modeles\JustificationAbsence;
use App\Http\Controllers\Controller;
use App\Socle\Temps\HeureLocale;
use Closure;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Espace parent : présences et absences de SES enfants (B39, décision 060),
 * et envoi d'une justification (B40).
 *
 * Exemple : Mme NGONO ouvre la semaine du 14/09 de Marie : lundi, Maths
 * « absente », Anglais « présente » ; elle justifie l'absence (« Maladie »).
 * Un parent ne voit que les enfants dont le lien ouvre l'espace parent ;
 * pour tout autre élève, la réponse est 404.
 */
class PresencesParentController extends Controller
{
    private const MESSAGE_PIECE = 'Le justificatif doit être une image (JPG, PNG, WEBP) ou un PDF.';

    public function presences(Request $request, Eleve $eleve): JsonResponse
    {
        $this->verifierParent($request, $eleve);
        $request->validate(['semaine' => ['nullable', 'date_format:Y-m-d']]);

        $lundi = Carbon::parse($request->string('semaine')->toString() ?: HeureLocale::aujourdhui())->startOfWeek(Carbon::MONDAY);
        $samedi = $lundi->copy()->addDays(5);
        $inscription = $eleve->inscriptions()->whereIn('statut', Inscription::STATUTS_EN_COURS)->latest('id')->with('classe')->first();

        if ($inscription === null) {
            return response()->json(['semaine' => $lundi->toDateString(), 'classe' => null, 'jours' => [], 'absences' => [], 'bilan' => null]);
        }

        $absences = AbsenceRetard::where('inscription_id', $inscription->id)
            ->whereBetween('date_absence', [$lundi->toDateString(), $samedi->toDateString()])
            ->with(['matiere', 'justifications' => fn ($q) => $q->latest('id')])->orderBy('date_absence')->orderBy('heure_debut')->get();

        return response()->json([
            'semaine' => $lundi->toDateString(),
            'classe' => ['id' => $inscription->classe->id, 'nom' => $inscription->classe->nom],
            'jours' => $this->jours($inscription, $lundi),
            'absences' => $absences->map(fn (AbsenceRetard $a) => [
                'id' => $a->id, 'type' => $a->type, 'date_absence' => $a->date_absence->toDateString(),
                'heure_debut' => $a->heure_debut, 'heure_fin' => $a->heure_fin, 'duree_minutes' => $a->duree_minutes,
                'matiere' => $a->matiere?->nom, 'statut' => $a->statut,
                'justification' => ($j = $a->justifications->first()) === null ? null : AbsencesController::presenterJustification($j),
            ])->all(),
            'bilan' => [
                'minutes_absence' => (int) $absences->where('type', 'absence')->sum('duree_minutes'),
                'retards' => $absences->where('type', 'retard')->count(),
                'non_justifiees' => $absences->where('statut', 'non_justifiee')->count(),
            ],
        ]);
    }

    public function justifier(Request $request, AbsenceRetard $absence, GererJustifications $action): JsonResponse
    {
        // Le parent de cet élève seulement ; sinon 404 avant même de lire le fichier.
        $parent = $this->utilisateur($request);
        $action->tuteurDe($absence, $parent);

        $donnees = $request->validate([
            'motif' => ['required', Rule::in(JustificationAbsence::MOTIFS)],
            'message' => ['nullable', 'string', 'max:1000', 'required_if:motif,autre'],
            'piece_jointe' => [
                'bail', 'nullable', 'file', 'max:'.JustificationAbsence::TAILLE_MAX_KO,
                function (string $champ, mixed $fichier, Closure $refuser) {
                    if (! $fichier instanceof UploadedFile || GererJustifications::extensionReelle($fichier) === null) {
                        $refuser(self::MESSAGE_PIECE);
                    }
                },
            ],
        ], [
            'motif.required' => 'Choisissez le motif.',
            'motif.in' => 'Choisissez un motif de la liste.',
            'message.required_if' => 'Pour « Autre », expliquez en quelques mots.',
            'piece_jointe.file' => self::MESSAGE_PIECE,
            'piece_jointe.max' => 'Le justificatif ne doit pas dépasser 5 Mo.',
            'piece_jointe.uploaded' => "Le justificatif n'a pas pu être envoyé : réessayez avec un fichier de 5 Mo au plus.",
        ]);

        $justification = $action->envoyer($absence, $parent, $donnees['motif'], $donnees['message'] ?? null, $request->file('piece_jointe'));

        return response()->json(['data' => AbsencesController::presenterJustification($justification)], 201);
    }

    /**
     * Chaque jour de la semaine, chaque cours de la classe : présent, absent,
     * retard, « pas d'appel » (oubli) ou « à venir ». Les présents ne sont pas
     * enregistrés : est présent l'élève non signalé d'un appel fait.
     *
     * @return list<array<string, mixed>>
     */
    private function jours(Inscription $inscription, Carbon $lundi): array
    {
        $cours = Cours::where('classe_id', $inscription->classe_id)->with('matiere')->orderBy('heure_debut')->get()->groupBy('jour_semaine');
        $appels = Appel::whereIn('emploi_temps_id', $cours->flatten()->pluck('id'))
            ->whereBetween('date_cours', [$lundi->toDateString(), $lundi->copy()->addDays(5)->toDateString()])
            ->with(['signalements' => fn ($q) => $q->where('inscription_id', $inscription->id)])->get()
            ->keyBy(fn (Appel $a) => $a->emploi_temps_id.'|'.$a->date_cours->toDateString());
        $maintenant = HeureLocale::maintenant();

        $jours = [];

        foreach (Cours::JOURS as $numero => $nom) {
            $date = $lundi->copy()->addDays($numero - 1)->toDateString();
            $jours[] = ['date' => $date, 'jour' => $nom, 'cours' => ($cours->get($numero) ?? collect())->map(function (Cours $c) use ($appels, $date, $maintenant) {
                $appel = $appels->get($c->id.'|'.$date);
                $signalement = $appel?->signalements->first();
                $aVenir = $date > $maintenant->toDateString()
                    || ($date === $maintenant->toDateString() && $maintenant->format('H:i') < $c->heure_debut);

                return [
                    'heure_debut' => $c->heure_debut, 'heure_fin' => $c->heure_fin, 'matiere' => $c->matiere?->nom,
                    'statut' => match (true) {
                        $appel !== null => $signalement?->statut ?? 'present',
                        $aVenir => 'a_venir',
                        default => 'pas_d_appel',
                    },
                    'minutes_retard' => $signalement?->minutes_retard,
                ];
            })->values()->all()];
        }

        return $jours;
    }

    private function verifierParent(Request $request, Eleve $eleve): void
    {
        $estParent = $eleve->tuteurs()->where('tuteurs.utilisateur_id', $this->utilisateur($request)->id)
            ->wherePivot('acces_espace_parent', true)->exists();

        if (! $estParent) {
            throw new NotFoundHttpException;
        }
    }

    private function utilisateur(Request $request): Utilisateur
    {
        $utilisateur = $request->user();

        return $utilisateur instanceof Utilisateur ? $utilisateur : throw new AccessDeniedHttpException;
    }
}
