<?php

namespace App\Domaines\Structure\Modeles;

use App\Socle\Ecole\AppartientAUneEcole;
use App\Socle\Temps\HeureLocale;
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
 * @property string|null $saisie_par « sequence » ou « trimestre » (trimestre seulement)
 * @property Carbon|null $saisie_debut
 * @property Carbon|null $saisie_fin
 * @property-read PeriodeScolaire|null $trimestre
 */
class PeriodeScolaire extends Model
{
    use AppartientAUneEcole;

    public const NOMBRE_DE_SEQUENCES = 6;

    public const SEQUENCES_PAR_TRIMESTRE = 2;

    /** Dates de saisie fixées pour chaque séquence, ou une seule période pour le trimestre (décision 083). */
    public const SAISIE_PAR = ['sequence', 'trimestre'];

    protected $table = 'periodes_scolaires';

    protected $fillable = ['annee_scolaire_id', 'parent_id', 'type', 'numero', 'libelle', 'date_debut', 'date_fin', 'statut', 'saisie_par', 'saisie_debut', 'saisie_fin'];

    protected function casts(): array
    {
        return [
            'date_debut' => 'date:Y-m-d', 'date_fin' => 'date:Y-m-d', 'numero' => 'integer',
            'saisie_debut' => 'date:Y-m-d', 'saisie_fin' => 'date:Y-m-d',
        ];
    }

    /** @return BelongsTo<AnneeScolaire, $this> */
    public function annee(): BelongsTo
    {
        return $this->belongsTo(AnneeScolaire::class, 'annee_scolaire_id');
    }

    /** Le trimestre d'une séquence. @return BelongsTo<PeriodeScolaire, $this> */
    public function trimestre(): BelongsTo
    {
        return $this->belongsTo(self::class, 'parent_id');
    }

    /**
     * Les dates de saisie qui s'appliquent à cette séquence, ou null si l'école
     * n'en a pas fixé (la saisie suit alors seulement le statut).
     * Exemple : trimestre réglé « par trimestre » du 01/09 au 15/12 → ces dates
     * pour ses deux séquences ; réglé « par séquence » → les dates de la séquence.
     *
     * @return array{debut: string, fin: string}|null
     */
    public function fenetreSaisie(): ?array
    {
        $trimestre = $this->parent_id === null ? null : $this->loadMissing('trimestre')->trimestre;
        $source = $trimestre?->saisie_par === 'trimestre' ? $trimestre : $this;

        if ($source->saisie_debut === null || $source->saisie_fin === null) {
            return null;
        }

        return ['debut' => $source->saisie_debut->toDateString(), 'fin' => $source->saisie_fin->toDateString()];
    }

    /**
     * Pourquoi la saisie est fermée aujourd'hui (heure de Douala), ou null si
     * elle est ouverte. Le dernier jour compte en entier : fermeture le soir.
     */
    public function raisonSaisieFermee(): ?string
    {
        if ($this->statut !== 'ouverte') {
            return "La saisie des notes de la {$this->libelle} est close.";
        }

        $fenetre = $this->fenetreSaisie();
        $aujourdhui = HeureLocale::aujourdhui();

        if ($fenetre !== null && $aujourdhui < $fenetre['debut']) {
            return "La saisie des notes de la {$this->libelle} ouvre le ".self::jour($fenetre['debut']).'.';
        }

        if ($fenetre !== null && $aujourdhui > $fenetre['fin']) {
            return "La saisie des notes de la {$this->libelle} s'est fermée le ".self::jour($fenetre['fin']).' au soir.';
        }

        return null;
    }

    public function saisieOuverte(): bool
    {
        return $this->raisonSaisieFermee() === null;
    }

    private static function jour(string $date): string
    {
        return Carbon::parse($date)->format('d/m/Y');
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
