<?php

namespace App\Domaines\Eleves\Modeles;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Structure\Modeles\Classe;
use App\Socle\Ecole\AppartientAUneEcole;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * Un changement de classe en cours d'année (audit § 3.4, décision 072) :
 * « Marie NGONO passe de la 6e B à la 6e A le 05/01/2026 : rapprochement
 * avec sa sœur ». L'inscription garde la classe actuelle.
 *
 * @property int $id
 * @property int $inscription_id
 * @property int $ancienne_classe_id
 * @property int $nouvelle_classe_id
 * @property Carbon $date_effet
 * @property string $motif
 * @property int|null $effectue_par
 */
class ChangementClasse extends Model
{
    use AppartientAUneEcole;

    protected $table = 'changements_classe';

    protected $fillable = ['annee_scolaire_id', 'inscription_id', 'ancienne_classe_id', 'nouvelle_classe_id', 'date_effet', 'motif'];

    protected function casts(): array
    {
        return ['date_effet' => 'date:Y-m-d', 'effectue_par' => 'integer'];
    }

    /** @return BelongsTo<Classe, $this> */
    public function ancienneClasse(): BelongsTo
    {
        return $this->belongsTo(Classe::class, 'ancienne_classe_id')->withTrashed();
    }

    /** @return BelongsTo<Classe, $this> */
    public function nouvelleClasse(): BelongsTo
    {
        return $this->belongsTo(Classe::class, 'nouvelle_classe_id')->withTrashed();
    }

    /** @return BelongsTo<Utilisateur, $this> */
    public function auteur(): BelongsTo
    {
        return $this->belongsTo(Utilisateur::class, 'effectue_par')->withTrashed();
    }
}
