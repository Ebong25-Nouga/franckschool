<?php

namespace App\Domaines\VieScolaire\Modeles;

use App\Domaines\Enseignants\Modeles\Professeur;
use App\Socle\Ecole\AppartientAUneEcole;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;

/**
 * L'appel d'un cours, un jour donné (audit § 4.6, décision 038) :
 * « 4e A · Mathématiques · lundi 14/09/2026 · 2 absents, 1 retard ».
 * Seuls les absents et les retards sont gardés (signalements) ; les présents
 * sont les autres élèves inscrits de la classe.
 *
 * @property int $id
 * @property int $etablissement_id
 * @property int $emploi_temps_id
 * @property Carbon $date_cours
 * @property int $professeur_id
 * @property int $effectif élèves inscrits au moment de l'appel
 * @property Carbon $valide_le heure du serveur
 * @property Carbon|null $corrige_le
 * @property-read Cours $cours
 * @property-read Professeur $professeur
 * @property-read Collection<int, AppelSignalement> $signalements
 */
class Appel extends Model
{
    use AppartientAUneEcole;

    protected $table = 'appels';

    protected $fillable = ['emploi_temps_id', 'date_cours', 'professeur_id', 'effectif', 'valide_le', 'corrige_le'];

    protected function casts(): array
    {
        return [
            'emploi_temps_id' => 'integer', 'professeur_id' => 'integer', 'effectif' => 'integer',
            'date_cours' => 'date:Y-m-d', 'valide_le' => 'datetime', 'corrige_le' => 'datetime',
        ];
    }

    /** @return BelongsTo<Cours, $this> */
    public function cours(): BelongsTo
    {
        return $this->belongsTo(Cours::class, 'emploi_temps_id')->withTrashed();
    }

    /** @return BelongsTo<Professeur, $this> */
    public function professeur(): BelongsTo
    {
        return $this->belongsTo(Professeur::class);
    }

    /** @return HasMany<AppelSignalement, $this> */
    public function signalements(): HasMany
    {
        return $this->hasMany(AppelSignalement::class);
    }
}
