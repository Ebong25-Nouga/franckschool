<?php

namespace App\Domaines\Evaluations\Modeles;

use App\Domaines\Eleves\Modeles\Inscription;
use App\Socle\Ecole\AppartientAUneEcole;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * La note d'un élève à une évaluation (audit § 4.4) : « NGONO Marie · 12,5 / 20 ».
 * Toujours un nombre, 0 compris (décision 083, point N6) : un élève absent
 * compose plus tard, sa case reste vide en attendant.
 *
 * @property int $id
 * @property int $etablissement_id
 * @property int $evaluation_id
 * @property int $inscription_id
 * @property string|null $valeur
 * @property string $statut
 * @property string|null $appreciation
 * @property int|null $saisie_par
 * @property int|null $modifie_par
 * @property-read Evaluation $evaluation
 * @property-read Inscription $inscription
 */
class Note extends Model
{
    use AppartientAUneEcole;

    public const STATUTS = ['saisie'];

    protected $table = 'notes';

    protected $fillable = ['evaluation_id', 'inscription_id', 'valeur', 'statut', 'appreciation', 'saisie_par', 'modifie_par'];

    protected function casts(): array
    {
        return [
            'evaluation_id' => 'integer', 'inscription_id' => 'integer', 'valeur' => 'decimal:2',
            'saisie_par' => 'integer', 'modifie_par' => 'integer',
        ];
    }

    /** @return BelongsTo<Evaluation, $this> */
    public function evaluation(): BelongsTo
    {
        return $this->belongsTo(Evaluation::class);
    }

    /** @return BelongsTo<Inscription, $this> */
    public function inscription(): BelongsTo
    {
        return $this->belongsTo(Inscription::class);
    }
}
