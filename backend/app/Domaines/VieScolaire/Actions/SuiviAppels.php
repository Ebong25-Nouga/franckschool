<?php

namespace App\Domaines\VieScolaire\Actions;

use App\Domaines\Enseignants\Modeles\ProfesseurMatiere;
use App\Domaines\VieScolaire\Modeles\Appel;
use App\Domaines\VieScolaire\Modeles\Cours;
use Illuminate\Support\Carbon;

/**
 * « L'appel est-il fait ? » pour chaque cours d'un jour (lot 3b), pour toute
 * l'école (secrétariat) ou une seule classe (titulaire, lot 9e-2).
 * Exemple : « 07:30 – 09:30 · 4e A · Maths · M. KAMGA · fait, 2 absents ».
 */
class SuiviAppels
{
    /** @return list<array<string, mixed>> */
    public function pour(string $date, ?int $classeId = null): array
    {
        $cours = Cours::where('jour_semaine', Carbon::parse($date)->dayOfWeekIso)
            ->when($classeId !== null, fn ($q) => $q->where('classe_id', $classeId))
            ->with(['classe.annee', 'matiere'])->orderBy('heure_debut')->get()
            ->filter(fn (Cours $c) => $c->classe !== null && $c->matiere !== null && $c->classe->annee->estModifiable());
        $appels = Appel::whereIn('emploi_temps_id', $cours->pluck('id'))->where('date_cours', $date)
            ->with('professeur.compte')->withCount([
                'signalements as absents' => fn ($q) => $q->where('statut', 'absent'),
                'signalements as retards' => fn ($q) => $q->where('statut', 'retard'),
            ])->get()->keyBy('emploi_temps_id');
        $enseignants = ProfesseurMatiere::query()->enCours()->whereIn('matiere_id', $cours->pluck('matiere_id'))
            ->with('professeur.compte')->get()->keyBy('matiere_id');

        return $cours->map(function (Cours $c) use ($appels, $enseignants) {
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
        })->values()->all();
    }
}
