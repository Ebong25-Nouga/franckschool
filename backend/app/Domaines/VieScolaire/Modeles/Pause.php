<?php

namespace App\Domaines\VieScolaire\Modeles;

use App\Socle\Ecole\AppartientAUneEcole;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;

/**
 * Une pause de l'école (décision 073) : « lundi 10:15 – 10:30, Récréation ».
 * La même pour toutes les classes de l'établissement ; aucun cours n'y est
 * placé.
 *
 * @property int $id
 * @property int $etablissement_id
 * @property int $jour_semaine 1 = lundi … 6 = samedi
 * @property string $heure_debut « 10:15 »
 * @property string $heure_fin « 10:30 »
 * @property string $libelle
 */
class Pause extends Model
{
    use AppartientAUneEcole;

    protected $table = 'pauses';

    protected $fillable = ['jour_semaine', 'heure_debut', 'heure_fin', 'libelle'];

    protected function casts(): array
    {
        return ['jour_semaine' => 'integer'];
    }

    /** MySQL rend « 10:15:00 » : on garde « 10:15 ». */
    public function getHeureDebutAttribute(?string $valeur): ?string
    {
        return $valeur === null ? null : substr($valeur, 0, 5);
    }

    public function getHeureFinAttribute(?string $valeur): ?string
    {
        return $valeur === null ? null : substr($valeur, 0, 5);
    }

    /** « lundi 10:15 – 10:30 » */
    public function creneau(): string
    {
        return Cours::JOURS[$this->jour_semaine]." {$this->heure_debut} – {$this->heure_fin}";
    }

    /**
     * Pauses qui croisent la plage donnée le même jour (se toucher n'est pas
     * se croiser : un cours peut finir à 10:15 quand la pause commence).
     *
     * @param  Builder<Pause>  $requete
     */
    public function scopeQuiCroisent(Builder $requete, int $jour, string $debut, string $fin): void
    {
        $requete->where('jour_semaine', $jour)->where('heure_debut', '<', $fin)->where('heure_fin', '>', $debut);
    }
}
