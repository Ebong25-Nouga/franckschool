<?php

namespace App\Domaines\Plateforme\Modeles;

use Illuminate\Database\Eloquent\Model;

/**
 * Un réglage de la plateforme, une ligne par clé (audit § 4.8) :
 * « formules.reduction_12_mois = 20 ». On ajoute un réglage sans changer la
 * table. Chaque changement est noté au journal (ancienne et nouvelle valeur).
 *
 * @property int $id
 * @property string $cle
 * @property mixed $valeur
 * @property string $rubrique
 * @property string $type
 * @property bool $sensible
 * @property string|null $description
 * @property int|null $modifie_par
 */
class ConfigurationPlateforme extends Model
{
    protected $table = 'configurations_plateforme';

    protected $fillable = ['cle', 'valeur', 'rubrique', 'type', 'sensible', 'description', 'modifie_par'];

    protected function casts(): array
    {
        return ['valeur' => 'json', 'sensible' => 'boolean', 'modifie_par' => 'integer'];
    }
}
