<?php

namespace App\Domaines\VieScolaire;

use App\Domaines\Enseignants\Modeles\Professeur;
use App\Domaines\Enseignants\Modeles\ProfesseurMatiere;
use App\Domaines\Structure\Modeles\Matiere;
use App\Domaines\VieScolaire\Modeles\Cours;
use Illuminate\Database\Eloquent\Builder;

/**
 * Deux règles de l'emploi du temps (décisions 036, 037 et 066) :
 *  - une classe n'a qu'un cours à la fois ;
 *  - un enseignant n'est que dans une classe à la fois.
 * Pas de contrôle de salle : chaque classe garde sa salle toute l'année.
 * Les cours d'une classe ou d'une matière à la corbeille ne comptent plus.
 */
final class ConflitsHoraires
{
    /** Cours de la classe qui occupe déjà ce moment, s'il y en a un. */
    public function pourLaClasse(int $classeId, int $jour, string $debut, string $fin, ?int $saufCours = null): ?Cours
    {
        return $this->coursVisibles()
            ->where('classe_id', $classeId)
            ->quiCroisent($jour, $debut, $fin)
            ->when($saufCours !== null, fn (Builder $r) => $r->whereKeyNot($saufCours))
            ->with('matiere')
            ->first();
    }

    /**
     * Cours que cet enseignant donne déjà à ce moment, la même année.
     * $saufMatiere : matière dont on parle (ses cours ne se gênent pas entre
     * eux du point de vue de l'enseignant ; la classe, elle, est vérifiée).
     */
    public function pourLEnseignant(Professeur $professeur, int $anneeId, int $jour, string $debut, string $fin,
        ?int $saufCours = null, ?int $saufMatiere = null): ?Cours
    {
        $sesMatieres = ProfesseurMatiere::query()->select('matiere_id')
            ->where('professeur_id', $professeur->id)->whereNull('date_fin');

        return $this->coursVisibles()
            ->whereIn('matiere_id', $sesMatieres)
            ->whereHas('classe', fn (Builder $c) => $c->where('annee_scolaire_id', $anneeId))
            ->quiCroisent($jour, $debut, $fin)
            ->when($saufCours !== null, fn (Builder $r) => $r->whereKeyNot($saufCours))
            ->when($saufMatiere !== null, fn (Builder $r) => $r->where('matiere_id', '!=', $saufMatiere))
            ->with(['matiere', 'classe'])
            ->first();
    }

    /** L'enseignant qui assure la matière aujourd'hui, ou personne. */
    public function enseignantDe(Matiere $matiere): ?Professeur
    {
        return ProfesseurMatiere::where('matiere_id', $matiere->id)->whereNull('date_fin')
            ->with('professeur.compte')->first()?->professeur;
    }

    /** @return Builder<Cours> */
    private function coursVisibles(): Builder
    {
        return Cours::query()->whereHas('classe')->whereHas('matiere');
    }
}
