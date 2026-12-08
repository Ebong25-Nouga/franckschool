<?php

namespace App\Domaines\Structure\Modeles;

use App\Socle\Ecole\AppartientAUneEcole;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * Matière d'une classe (décision 006) : « MATH · Mathématiques · coef 4 ·
 * groupe 2 ». Le code regroupe la même matière entre les classes.
 *
 * @property int $id
 * @property int $etablissement_id
 * @property int $classe_id
 * @property string $code
 * @property string $nom
 * @property string $coefficient
 * @property int|null $groupe
 * @property int $ordre_affichage
 */
class Matiere extends Model
{
    use AppartientAUneEcole, SoftDeletes;

    public const GROUPES = [1, 2, 3];

    protected $table = 'matieres';

    protected $fillable = ['classe_id', 'code', 'nom', 'coefficient', 'groupe', 'ordre_affichage'];

    protected function casts(): array
    {
        return ['coefficient' => 'decimal:2', 'groupe' => 'integer', 'ordre_affichage' => 'integer', 'classe_id' => 'integer'];
    }

    /** @return BelongsTo<Classe, $this> */
    public function classe(): BelongsTo
    {
        return $this->belongsTo(Classe::class);
    }
}
