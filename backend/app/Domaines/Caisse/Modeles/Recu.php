<?php

namespace App\Domaines\Caisse\Modeles;

use App\Socle\Ecole\AppartientAUneEcole;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * Le reçu d'un paiement : « REC-2026-00012 ». Numéros qui se suivent sans
 * trou, par école et par année (compteurs verrouillés). Chaque impression
 * après la première est comptée et le PDF porte alors « DUPLICATA ».
 *
 * @property int $id
 * @property int $paiement_id
 * @property string $numero
 * @property string $statut
 * @property int $nombre_reimpressions
 * @property Carbon|null $imprime_le
 * @property Carbon $created_at
 * @property-read Paiement $paiement
 */
class Recu extends Model
{
    use AppartientAUneEcole;

    protected $table = 'recus';

    protected $fillable = ['paiement_id', 'numero', 'statut'];

    protected function casts(): array
    {
        return ['paiement_id' => 'integer', 'nombre_reimpressions' => 'integer', 'imprime_le' => 'datetime'];
    }

    /** @return BelongsTo<Paiement, $this> */
    public function paiement(): BelongsTo
    {
        return $this->belongsTo(Paiement::class);
    }
}
