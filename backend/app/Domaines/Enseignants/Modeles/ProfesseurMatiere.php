<?php

namespace App\Domaines\Enseignants\Modeles;

use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Domaines\Structure\Modeles\Matiere;
use App\Socle\Ecole\AppartientAUneEcole;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * « M. KAMGA assure les Mathématiques de la 4e A depuis le 07/09/2026. »
 * date_fin vide = en cours ; une matière n'a qu'une affectation en cours
 * (index uq_prof_matieres_une_en_cours). Les affectations terminées restent :
 * c'est l'historique des remplacements.
 *
 * @property int $id
 * @property int $etablissement_id
 * @property int $professeur_id
 * @property int $matiere_id
 * @property Carbon $date_debut
 * @property Carbon|null $date_fin
 * @property int|null $attribue_par
 * @property-read Professeur $professeur
 * @property-read Matiere $matiere
 */
class ProfesseurMatiere extends Model
{
    use AppartientAUneEcole;

    protected $table = 'professeur_matieres';

    protected $fillable = ['professeur_id', 'matiere_id', 'date_debut', 'date_fin', 'attribue_par'];

    protected function casts(): array
    {
        return [
            'professeur_id' => 'integer', 'matiere_id' => 'integer', 'attribue_par' => 'integer',
            'date_debut' => 'date:Y-m-d', 'date_fin' => 'date:Y-m-d',
        ];
    }

    /**
     * Affectations en cours d'une année encore ouverte (active ou en préparation).
     * Celles d'une année archivée restent dans l'historique.
     *
     * @param  Builder<ProfesseurMatiere>  $requete
     */
    public function scopeEnCours(Builder $requete): void
    {
        $requete->whereNull('date_fin')
            ->whereHas('matiere.classe.annee', fn (Builder $annee) => $annee->whereIn('statut', AnneeScolaire::STATUTS_MODIFIABLES));
    }

    /** @return BelongsTo<Professeur, $this> */
    public function professeur(): BelongsTo
    {
        return $this->belongsTo(Professeur::class);
    }

    /** @return BelongsTo<Matiere, $this> */
    public function matiere(): BelongsTo
    {
        return $this->belongsTo(Matiere::class);
    }
}
