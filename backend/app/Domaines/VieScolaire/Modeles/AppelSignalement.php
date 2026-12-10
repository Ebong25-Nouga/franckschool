<?php

namespace App\Domaines\VieScolaire\Modeles;

use App\Domaines\Eleves\Modeles\Inscription;
use App\Socle\Ecole\AppartientAUneEcole;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Un élève absent ou en retard à un appel (audit § 4.6) :
 * « NGONO Marie · retard · 15 min ».
 *
 * @property int $id
 * @property int $etablissement_id
 * @property int $appel_id
 * @property int $inscription_id
 * @property string $statut absent ou retard
 * @property int|null $minutes_retard 1 à 240, seulement pour un retard
 * @property-read Appel $appel
 * @property-read Inscription $inscription
 */
class AppelSignalement extends Model
{
    use AppartientAUneEcole;

    public const STATUTS = ['absent', 'retard'];

    public const RETARD_MAX = 240;

    protected $table = 'appel_signalements';

    protected $fillable = ['appel_id', 'inscription_id', 'statut', 'minutes_retard'];

    protected function casts(): array
    {
        return ['appel_id' => 'integer', 'inscription_id' => 'integer', 'minutes_retard' => 'integer'];
    }

    /** @return BelongsTo<Appel, $this> */
    public function appel(): BelongsTo
    {
        return $this->belongsTo(Appel::class);
    }

    /** @return BelongsTo<Inscription, $this> */
    public function inscription(): BelongsTo
    {
        return $this->belongsTo(Inscription::class);
    }
}
