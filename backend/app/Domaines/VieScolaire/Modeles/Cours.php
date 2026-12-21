<?php

namespace App\Domaines\VieScolaire\Modeles;

use App\Domaines\Structure\Modeles\Classe;
use App\Domaines\Structure\Modeles\Matiere;
use App\Socle\Ecole\AppartientAUneEcole;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Support\Carbon;

/**
 * Un cours de l'emploi du temps (audit § 4.2 « emplois_temps ») :
 * « 4e A, Mathématiques, lundi 07:30 – 09:30 ».
 * L'enseignant est celui qui assure la matière aujourd'hui ; la salle est
 * celle de la classe (décisions 066 et 069).
 *
 * @property int $id
 * @property int $etablissement_id
 * @property int $classe_id
 * @property int $matiere_id
 * @property int $jour_semaine 1 = lundi … 6 = samedi
 * @property string $heure_debut « 07:30 »
 * @property string $heure_fin « 09:30 »
 * @property Carbon|null $modifie_le dernière modification annoncée aux parents
 * @property string|null $changement « Avant : lundi 07:30 – 09:30 »
 * @property-read Classe $classe
 * @property-read Matiere $matiere
 */
class Cours extends Model
{
    use AppartientAUneEcole, SoftDeletes;

    public const JOURS = [1 => 'lundi', 2 => 'mardi', 3 => 'mercredi', 4 => 'jeudi', 5 => 'vendredi', 6 => 'samedi'];

    /** Plage de la journée scolaire acceptée (contrainte chk_emplois_heures). */
    public const PREMIERE_HEURE = '06:00';

    public const DERNIERE_HEURE = '20:00';

    protected $table = 'emplois_temps';

    protected $fillable = ['classe_id', 'matiere_id', 'jour_semaine', 'heure_debut', 'heure_fin', 'modifie_le', 'changement'];

    protected function casts(): array
    {
        return [
            'classe_id' => 'integer', 'matiere_id' => 'integer', 'jour_semaine' => 'integer',
            'modifie_le' => 'datetime',
        ];
    }

    /** MySQL rend « 07:30:00 » : on garde « 07:30 ». */
    public function getHeureDebutAttribute(?string $valeur): ?string
    {
        return $valeur === null ? null : substr($valeur, 0, 5);
    }

    public function getHeureFinAttribute(?string $valeur): ?string
    {
        return $valeur === null ? null : substr($valeur, 0, 5);
    }

    /** « lundi 07:30 – 09:30 » */
    /** 07:30 – 09:30 → 120. */
    public function dureeMinutes(): int
    {
        [$h1, $m1] = array_map('intval', explode(':', (string) $this->heure_debut));
        [$h2, $m2] = array_map('intval', explode(':', (string) $this->heure_fin));

        return ($h2 * 60 + $m2) - ($h1 * 60 + $m1);
    }

    public function creneau(): string
    {
        return __(self::JOURS[$this->jour_semaine])." {$this->heure_debut} – {$this->heure_fin}";
    }

    /**
     * Cours qui croisent la plage donnée le même jour. Se toucher n'est pas se
     * croiser : 07:30 – 09:30 puis 09:30 – 10:30 est accepté.
     *
     * @param  Builder<Cours>  $requete
     */
    public function scopeQuiCroisent(Builder $requete, int $jour, string $debut, string $fin): void
    {
        $requete->where('jour_semaine', $jour)
            ->where('heure_debut', '<', $fin)
            ->where('heure_fin', '>', $debut);
    }

    /** @return BelongsTo<Classe, $this> */
    public function classe(): BelongsTo
    {
        return $this->belongsTo(Classe::class);
    }

    /** @return BelongsTo<Matiere, $this> */
    public function matiere(): BelongsTo
    {
        return $this->belongsTo(Matiere::class);
    }
}
