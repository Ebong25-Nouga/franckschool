<?php

namespace App\Domaines\Bulletins\Modeles;

use App\Socle\Ecole\AppartientAUneEcole;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Une matière d'un bulletin, copiée au moment de la préparation (lot 4c).
 *
 * Exemple : Mathématiques, coef 4, séquences [14, 12], moyenne 13, 1re sur 3.
 *
 * @property int $id
 * @property int $etablissement_id
 * @property int $bulletin_id
 * @property int $matiere_id
 * @property string $matiere_nom
 * @property string|null $professeur_nom
 * @property int|null $groupe
 * @property int $ordre
 * @property string $coefficient
 * @property list<float> $notes_sequences
 * @property string $moyenne
 * @property string $total_pondere
 * @property int $rang_matiere
 * @property string $moyenne_classe
 * @property string $note_min
 * @property string $note_max
 */
class BulletinLigne extends Model
{
    use AppartientAUneEcole;

    protected $table = 'bulletin_lignes';

    protected $fillable = [
        'bulletin_id', 'matiere_id', 'matiere_nom', 'professeur_nom', 'groupe', 'ordre', 'coefficient',
        'notes_sequences', 'moyenne', 'total_pondere', 'rang_matiere', 'moyenne_classe', 'note_min', 'note_max',
    ];

    protected function casts(): array
    {
        return ['notes_sequences' => 'array', 'groupe' => 'integer', 'ordre' => 'integer', 'rang_matiere' => 'integer'];
    }

    /** @return BelongsTo<Bulletin, $this> */
    public function bulletin(): BelongsTo
    {
        return $this->belongsTo(Bulletin::class);
    }
}
