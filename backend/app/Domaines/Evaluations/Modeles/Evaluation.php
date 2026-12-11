<?php

namespace App\Domaines\Evaluations\Modeles;

use App\Domaines\Structure\Modeles\Matiere;
use App\Domaines\Structure\Modeles\PeriodeScolaire;
use App\Socle\Ecole\AppartientAUneEcole;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;

/**
 * Une évaluation d'une matière pendant une séquence (audit § 4.4) :
 * « Devoir 1 · Mathématiques 4e A · séquence 1 · sur 20 · poids 1 ».
 *
 * Le relevé (décision 061) = toutes les évaluations de même matière et même
 * séquence ; leur statut change ensemble (lot 4b). L'enseignant ne modifie
 * une évaluation et ses notes qu'en brouillon ou quand une correction est demandée.
 *
 * @property int $id
 * @property int $etablissement_id
 * @property int $matiere_id
 * @property int $periode_id
 * @property string $type
 * @property string $libelle
 * @property Carbon $date_evaluation
 * @property string $note_sur
 * @property string $poids
 * @property string $statut
 * @property int|null $cree_par
 * @property int|null $soumise_par
 * @property int|null $validee_par
 * @property Carbon|null $soumise_at
 * @property Carbon|null $validee_at
 * @property string|null $motif_rejet
 * @property-read Matiere $matiere
 * @property-read PeriodeScolaire $periode
 */
class Evaluation extends Model
{
    use AppartientAUneEcole;

    public const TYPES = ['interrogation', 'devoir', 'composition', 'examen', 'autre'];

    public const STATUTS = ['brouillon', 'soumise', 'validee', 'rejetee', 'verrouillee'];

    /** Statuts où l'enseignant peut encore changer l'évaluation et ses notes. */
    public const STATUTS_MODIFIABLES = ['brouillon', 'rejetee'];

    public const NOTE_SUR_MAX = 100;

    public const POIDS_MAX = 10;

    protected $table = 'evaluations';

    protected $fillable = ['matiere_id', 'periode_id', 'type', 'libelle', 'date_evaluation', 'note_sur', 'poids', 'cree_par'];

    /** @var array<string, mixed> */
    protected $attributes = ['statut' => 'brouillon'];

    protected function casts(): array
    {
        return [
            'matiere_id' => 'integer', 'periode_id' => 'integer', 'cree_par' => 'integer',
            'date_evaluation' => 'date:Y-m-d', 'note_sur' => 'decimal:2', 'poids' => 'decimal:2',
            'soumise_at' => 'datetime', 'validee_at' => 'datetime',
        ];
    }

    public function estModifiable(): bool
    {
        return in_array($this->statut, self::STATUTS_MODIFIABLES, true);
    }

    /** @return BelongsTo<Matiere, $this> */
    public function matiere(): BelongsTo
    {
        return $this->belongsTo(Matiere::class);
    }

    /** @return BelongsTo<PeriodeScolaire, $this> */
    public function periode(): BelongsTo
    {
        return $this->belongsTo(PeriodeScolaire::class, 'periode_id');
    }

    /** @return HasMany<Note, $this> */
    public function notes(): HasMany
    {
        return $this->hasMany(Note::class);
    }
}
