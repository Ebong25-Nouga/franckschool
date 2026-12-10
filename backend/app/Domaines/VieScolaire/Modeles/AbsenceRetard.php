<?php

namespace App\Domaines\VieScolaire\Modeles;

use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\Structure\Modeles\Matiere;
use App\Socle\Ecole\AppartientAUneEcole;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Support\Carbon;

/**
 * Une absence ou un retard suivi par la secrétaire (audit § 4.6) :
 * « NGONO Marie · absence · lundi 14/09 · Mathématiques 07:30 – 09:30 · non justifiée ».
 * Créée par l'appel de l'enseignant, ou saisie par la secrétaire. Retirée
 * (corbeille) quand l'enseignant corrige son appel le jour même (décision 038).
 *
 * @property int $id
 * @property int $etablissement_id
 * @property int $inscription_id
 * @property string $type absence ou retard
 * @property Carbon $date_absence
 * @property string|null $heure_debut « 07:30 »
 * @property string|null $heure_fin
 * @property int|null $duree_minutes
 * @property int|null $matiere_id
 * @property int|null $emploi_temps_id
 * @property string|null $motif
 * @property string $statut non_justifiee, en_attente ou justifiee
 * @property int|null $signale_par
 * @property int|null $traite_par
 * @property int|null $appel_signalement_id
 * @property string|null $motif_retrait
 * @property-read Inscription $inscription
 * @property-read Matiere|null $matiere
 * @property-read Collection<int, JustificationAbsence> $justifications
 */
class AbsenceRetard extends Model
{
    use AppartientAUneEcole, SoftDeletes;

    public const TYPES = ['absence', 'retard'];

    public const STATUTS = ['non_justifiee', 'en_attente', 'justifiee'];

    public const MOTIF_CORRECTION = "Appel corrigé par l'enseignant";

    protected $table = 'absences_retards';

    protected $fillable = [
        'inscription_id', 'type', 'date_absence', 'heure_debut', 'heure_fin', 'duree_minutes',
        'matiere_id', 'emploi_temps_id', 'motif', 'statut', 'appel_signalement_id',
    ];

    protected function casts(): array
    {
        return [
            'inscription_id' => 'integer', 'matiere_id' => 'integer', 'emploi_temps_id' => 'integer',
            'duree_minutes' => 'integer', 'signale_par' => 'integer', 'traite_par' => 'integer',
            'appel_signalement_id' => 'integer', 'date_absence' => 'date:Y-m-d',
        ];
    }

    public function getHeureDebutAttribute(?string $valeur): ?string
    {
        return $valeur === null ? null : substr($valeur, 0, 5);
    }

    public function getHeureFinAttribute(?string $valeur): ?string
    {
        return $valeur === null ? null : substr($valeur, 0, 5);
    }

    /** @return BelongsTo<Inscription, $this> */
    public function inscription(): BelongsTo
    {
        return $this->belongsTo(Inscription::class);
    }

    /** @return BelongsTo<Matiere, $this> */
    public function matiere(): BelongsTo
    {
        return $this->belongsTo(Matiere::class);
    }

    /** @return HasMany<JustificationAbsence, $this> */
    public function justifications(): HasMany
    {
        return $this->hasMany(JustificationAbsence::class, 'absence_id');
    }
}
