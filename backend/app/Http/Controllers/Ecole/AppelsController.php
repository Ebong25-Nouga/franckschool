<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\Enseignants\Modeles\Professeur;
use App\Domaines\Enseignants\Modeles\ProfesseurMatiere;
use App\Domaines\VieScolaire\Actions\FaireAppel;
use App\Domaines\VieScolaire\Modeles\Appel;
use App\Domaines\VieScolaire\Modeles\AppelSignalement;
use App\Domaines\VieScolaire\Modeles\Cours;
use App\Http\Controllers\Controller;
use App\Socle\Temps\HeureLocale;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;

/**
 * Espace enseignant : « Faire l'appel » (décision 038).
 *
 *  - GET  appels/aujourdhui      mes cours du jour, appel fait ou à faire ;
 *  - GET  cours/{cours}/appel    la liste des élèves et l'appel déjà fait ;
 *  - PUT  cours/{cours}/appel    valider (ou corriger) l'appel du jour.
 *
 * Pas de droit à cocher : la règle est « être l'enseignant du cours ».
 */
class AppelsController extends Controller
{
    public function aujourdhui(Request $request): JsonResponse
    {
        $professeur = $this->professeurConnecte($request);
        $maintenant = HeureLocale::maintenant();
        $heure = $maintenant->format('H:i');

        $cours = Cours::query()->where('jour_semaine', $maintenant->dayOfWeekIso)
            ->whereIn('matiere_id', ProfesseurMatiere::query()->enCours()
                ->where('professeur_id', $professeur->id)->select('matiere_id'))
            ->with(['classe.annee', 'matiere'])->orderBy('heure_debut')->get()
            ->filter(fn (Cours $c) => $c->classe !== null && $c->matiere !== null && $c->classe->annee->estModifiable());

        $appels = Appel::whereIn('emploi_temps_id', $cours->pluck('id'))
            ->where('date_cours', $maintenant->toDateString())->withCount([
                'signalements as absents' => fn ($q) => $q->where('statut', 'absent'),
                'signalements as retards' => fn ($q) => $q->where('statut', 'retard'),
            ])->get()->keyBy('emploi_temps_id');

        return response()->json([
            'date' => $maintenant->toDateString(),
            'heure' => $heure,
            'data' => $cours->map(function (Cours $c) use ($appels, $heure) {
                $appel = $appels->get($c->id);

                return [
                    ...$this->presenterCours($c),
                    'ouvert' => $heure >= $c->heure_debut,
                    'appel' => $appel === null ? null : [
                        'valide_le' => $appel->valide_le->toIso8601String(),
                        'corrige_le' => $appel->corrige_le?->toIso8601String(),
                        'effectif' => $appel->effectif, 'absents' => $appel->absents, 'retards' => $appel->retards,
                    ],
                ];
            })->values()->all(),
        ]);
    }

    public function afficher(Request $request, Cours $cours, FaireAppel $action): JsonResponse
    {
        $action->enseignantDuCours($cours, $this->utilisateur($request));

        return response()->json(['data' => $this->presenterAppel($cours, $action)]);
    }

    public function enregistrer(Request $request, Cours $cours, FaireAppel $action): JsonResponse
    {
        $donnees = $request->validate([
            'signalements' => ['present', 'array', 'max:200'],
            'signalements.*.inscription_id' => ['required', 'integer'],
            'signalements.*.statut' => ['required', Rule::in(AppelSignalement::STATUTS)],
            'signalements.*.minutes_retard' => [
                'nullable', 'integer', 'min:1', 'max:'.AppelSignalement::RETARD_MAX,
                'required_if:signalements.*.statut,retard', 'prohibited_unless:signalements.*.statut,retard',
            ],
        ], [
            'signalements.present' => 'Envoyez la liste des absents et des retards (vide si tout le monde est là).',
            'signalements.*.statut.in' => 'Choisissez « absent » ou « retard ».',
            'signalements.*.minutes_retard.required_if' => 'Indiquez le retard en minutes.',
            'signalements.*.minutes_retard.prohibited_unless' => "Les minutes de retard ne vont qu'avec un retard.",
            'signalements.*.minutes_retard.min' => 'Le retard est d\'au moins 1 minute.',
            'signalements.*.minutes_retard.max' => 'Le retard ne dépasse pas '.AppelSignalement::RETARD_MAX.' minutes.',
        ]);

        $action->executer($cours, $this->utilisateur($request), array_values($donnees['signalements']));

        return response()->json(['data' => $this->presenterAppel($cours, $action)]);
    }

    /** @return array<string, mixed> */
    private function presenterAppel(Cours $cours, FaireAppel $action): array
    {
        $appel = $action->appelDuJour($cours);
        $signales = $appel?->signalements->keyBy('inscription_id') ?? collect();

        return [
            'cours' => $this->presenterCours($cours),
            'date' => HeureLocale::aujourdhui(),
            'appel' => $appel === null ? null : [
                'id' => $appel->id, 'valide_le' => $appel->valide_le->toIso8601String(),
                'corrige_le' => $appel->corrige_le?->toIso8601String(), 'effectif' => $appel->effectif,
            ],
            'eleves' => $action->elevesDuCours($cours)->map(function (Inscription $i) use ($signales) {
                $s = $signales->get($i->id);

                return [
                    'inscription_id' => $i->id,
                    'eleve' => ['id' => $i->eleve->id, 'nom' => $i->eleve->nom, 'prenom' => $i->eleve->prenom],
                    'statut' => $s === null ? 'present' : $s->statut,
                    'minutes_retard' => $s?->minutes_retard,
                ];
            })->values()->all(),
        ];
    }

    /** @return array<string, mixed> */
    private function presenterCours(Cours $cours): array
    {
        return [
            'id' => $cours->id,
            'jour' => Cours::JOURS[$cours->jour_semaine],
            'heure_debut' => $cours->heure_debut, 'heure_fin' => $cours->heure_fin,
            'classe' => ['id' => $cours->classe->id, 'nom' => $cours->classe->nom, 'salle' => $cours->classe->salle],
            'matiere' => ['id' => $cours->matiere->id, 'nom' => $cours->matiere->nom],
        ];
    }

    private function professeurConnecte(Request $request): Professeur
    {
        $professeur = Professeur::where('utilisateur_id', $this->utilisateur($request)->id)->first();

        if ($professeur === null || ! $professeur->estActif()) {
            throw new AccessDeniedHttpException(__('Cet espace est réservé aux enseignants de l\'école.'));
        }

        return $professeur;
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
