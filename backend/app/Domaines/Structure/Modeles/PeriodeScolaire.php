<?php

namespace App\Domaines\Structure\Modeles;

use App\Socle\Ecole\AppartientAUneEcole;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * Trimestre ou séquence d'une année (structure camerounaise, décisions 003 et 033) :
 * 3 trimestres de 2 séquences (1-2, 3-4, 5-6). Les dates d'un trimestre sont
 * celles de ses deux séquences.
 *
 * @property int $id
 * @property int $etablissement_id
 * @property int $annee_scolaire_id
 * @property int|null $parent_id
 * @property string $type
 * @property int $numero
 * @property string $libelle
 * @property Carbon $date_debut
 * @property Carbon $date_fin
 * @property string $statut
 */
class PeriodeScolaire extends Model
{
    use AppartientAUneEcole;

    public const NOMBRE_DE_SEQUENCES = 6;

    public const SEQUENCES_PAR_TRIMESTRE = 2;

    protected $table = 'periodes_scolaires';

    protected $fillable = ['annee_scolaire_id', 'parent_id', 'type', 'numero', 'libelle', 'date_debut', 'date_fin', 'statut'];

    protected function casts(): array
    {
        return ['date_debut' => 'date:Y-m-d', 'date_fin' => 'date:Y-m-d', 'numero' => 'integer'];
    }

    /** @return BelongsTo<AnneeScolaire, $this> */
    public function annee(): BelongsTo
    {
        return $this->belongsTo(AnneeScolaire::class, 'annee_scolaire_id');
    }

    public static function trimestreDeLaSequence(int $numeroSequence): int
    {
        return (int) ceil($numeroSequence / self::SEQUENCES_PAR_TRIMESTRE);
    }

    public static function libelleTrimestre(int $numero): string
    {
        return $numero === 1 ? '1er trimestre' : "{$numero}e trimestre";
    }
}
