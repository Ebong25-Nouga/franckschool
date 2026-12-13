<?php

namespace App\Domaines\Evaluations\Actions;

use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\Enseignants\Modeles\ProfesseurMatiere;
use App\Domaines\Evaluations\Modeles\Evaluation;
use App\Domaines\Structure\Modeles\Matiere;
use App\Domaines\Structure\Modeles\PeriodeScolaire;
use Illuminate\Database\Eloquent\Collection;

/**
 * La liste des relevés d'une séquence (« Mes relevés » de l'enseignant,
 * « Notes et validation » de la direction). Rien n'est stocké : tout se
 * calcule à partir des évaluations et des notes, en un nombre fixe de requêtes.
 *
 * Exemple de ligne : « Maths · 4e A · M. KAMGA · Brouillon · 5 notes sur 6 »,
 * dont 4 envoyées à la secrétaire (décision 083).
 */
class ListerReleves
{
    /**
     * @param  Collection<int, Matiere>  $matieres  avec leur classe chargée
     * @return list<array<string, mixed>>
     */
    public function pour(Collection $matieres, PeriodeScolaire $sequence): array
    {
        if ($matieres->isEmpty()) {
            return [];
        }

        $toutes = Evaluation::whereIn('matiere_id', $matieres->modelKeys())->where('periode_id', $sequence->id)
            ->orderBy('id')->get();
        $notes = CircuitReleve::notesParEvaluation($toutes->modelKeys());
        $envoyees = CircuitReleve::notesParEvaluation($toutes->modelKeys(), envoyees: true);
        $evaluations = $toutes->groupBy('matiere_id');
        $effectifs = Inscription::whereIn('classe_id', $matieres->pluck('classe_id')->unique()->all())
            ->whereIn('statut', Inscription::STATUTS_EN_COURS)
            ->selectRaw('classe_id, COUNT(*) AS n')->groupBy('classe_id')->pluck('n', 'classe_id');
        $enseignants = ProfesseurMatiere::query()->enCours()->whereIn('matiere_id', $matieres->modelKeys())
            ->with('professeur.compte')->get()->keyBy('matiere_id');

        return $matieres->map(function (Matiere $m) use ($evaluations, $notes, $envoyees, $effectifs, $enseignants) {
            /** @var \Illuminate\Support\Collection<int, Evaluation> $liste */
            $liste = $evaluations->get($m->id, collect());
            $effectif = (int) ($effectifs[$m->classe_id] ?? 0);
            $professeur = $enseignants->get($m->id)?->professeur;

            return [
                'matiere' => ['id' => $m->id, 'code' => $m->code, 'nom' => $m->nom, 'coefficient' => $m->coefficient],
                'classe' => ['id' => $m->classe->id, 'nom' => $m->classe->nom],
                'enseignant' => $professeur === null ? null : ['id' => $professeur->id, 'nom' => $professeur->compte->nomComplet()],
                'etat' => CircuitReleve::etat($liste->pluck('statut')),
                'evaluations' => $liste->count(),
                'notes_saisies' => $liste->sum(fn (Evaluation $e) => $notes[$e->id] ?? 0),
                'notes_envoyees' => $liste->sum(fn (Evaluation $e) => $envoyees[$e->id] ?? 0),
                'notes_attendues' => $liste->count() * $effectif,
                'commentaire' => $liste->firstWhere('statut', 'rejetee')?->motif_rejet,
                'soumis_le' => $liste->max('soumise_at')?->toIso8601String(),
                'valide_le' => $liste->max('validee_at')?->toIso8601String(),
            ];
        })->values()->all();
    }
}
