<?php

namespace App\Domaines\IA\Modeles;

use Illuminate\Database\Eloquent\Model;

/**
 * Réglage de l'assistant IA pour une école, choisi par le Super Admin :
 * « Collège Les Étoiles : oui, 15 demandes par jour ». Pas de ligne = non.
 *
 * @property int $id
 * @property int $etablissement_id
 * @property bool $actif
 * @property int $quota
 * @property string $periode jour ou semaine
 * @property int|null $modifie_par
 */
class IaAcces extends Model
{
    public const PERIODES = ['jour', 'semaine'];

    public const QUOTA_PAR_DEFAUT = 15;

    protected $table = 'ia_acces';

    protected $fillable = ['etablissement_id', 'actif', 'quota', 'periode', 'modifie_par'];

    protected function casts(): array
    {
        return ['etablissement_id' => 'integer', 'actif' => 'boolean', 'quota' => 'integer', 'modifie_par' => 'integer'];
    }
}
