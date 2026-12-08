<?php

namespace App\Domaines\Structure\Modeles;

use App\Socle\Ecole\AppartientAUneEcole;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;

/**
 * Année scolaire d'une école (audit § 3.3 et § 4.2). Jamais supprimée :
 * préparation → active → archivée. Au plus une active et une en préparation.
 *
 * @property int $id
 * @property int $etablissement_id
 * @property string $libelle
 * @property Carbon $date_debut
 * @property Carbon $date_fin
 * @property string $statut
 */
class AnneeScolaire extends Model
{
    use AppartientAUneEcole;

    public const STATUTS_MODIFIABLES = ['preparation', 'active'];

    protected $table = 'annees_scolaires';

    protected $fillable = ['libelle', 'date_debut', 'date_fin', 'statut'];

    protected function casts(): array
    {
        return ['date_debut' => 'date:Y-m-d', 'date_fin' => 'date:Y-m-d'];
    }

    /** @return HasMany<PeriodeScolaire, $this> */
    public function periodes(): HasMany
    {
        return $this->hasMany(PeriodeScolaire::class)->orderBy('type')->orderBy('numero');
    }

    /** @return HasMany<PeriodeScolaire, $this> */
    public function sequences(): HasMany
    {
        return $this->hasMany(PeriodeScolaire::class)->where('type', 'sequence')->orderBy('numero');
    }

    /** @return HasMany<PeriodeScolaire, $this> */
    public function trimestres(): HasMany
    {
        return $this->hasMany(PeriodeScolaire::class)->where('type', 'trimestre')->orderBy('numero');
    }

    public function estModifiable(): bool
    {
        return in_array($this->statut, self::STATUTS_MODIFIABLES, true);
    }

    /** « 2026-2027 » → « 2027-2028 ». */
    public static function libelleSuivant(string $libelle): string
    {
        [$debut, $fin] = array_map('intval', explode('-', $libelle));

        return ($debut + 1).'-'.($fin + 1);
    }
}
