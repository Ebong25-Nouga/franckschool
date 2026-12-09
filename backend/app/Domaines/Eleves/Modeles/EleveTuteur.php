<?php

namespace App\Domaines\Eleves\Modeles;

use Illuminate\Database\Eloquent\Relations\Pivot;

/**
 * Le lien entre un élève et un tuteur : « mère, tuteur principal, accès à
 * l'espace parent ». Un seul tuteur principal par élève (garanti par la base).
 *
 * @property int $id
 * @property int $etablissement_id
 * @property int $eleve_id
 * @property int $tuteur_id
 * @property string $lien
 * @property bool $est_principal
 * @property bool $acces_espace_parent
 */
class EleveTuteur extends Pivot
{
    public const LIENS = ['pere', 'mere', 'tuteur', 'tutrice', 'oncle', 'tante', 'grand_parent', 'frere_soeur', 'autre'];

    public $incrementing = true;

    protected $table = 'eleve_tuteurs';

    protected function casts(): array
    {
        return ['est_principal' => 'boolean', 'acces_espace_parent' => 'boolean'];
    }
}
