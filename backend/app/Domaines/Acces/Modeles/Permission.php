<?php

namespace App\Domaines\Acces\Modeles;

use Illuminate\Database\Eloquent\Model;

/**
 * Un droit élémentaire, commun à toutes les écoles (ex. « caisse », « notes.valider »).
 *
 * @property int $id
 * @property string $code
 * @property string $portee
 */
class Permission extends Model
{
    protected $table = 'permissions';

    protected $fillable = ['code', 'module', 'libelle', 'portee'];
}
