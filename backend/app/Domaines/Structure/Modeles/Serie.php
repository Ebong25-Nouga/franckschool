<?php

namespace App\Domaines\Structure\Modeles;

use App\Domaines\Etablissement\Modeles\Etablissement;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;

/**
 * Série ou filière de la liste de la plateforme (décision 067) : « C »,
 * « D », « Science », « Arts »… Modifiée seulement par le Super Admin,
 * jamais supprimée (désactivée).
 *
 * @property int $id
 * @property string $sous_systeme
 * @property string $enseignement
 * @property string $libelle
 * @property bool $actif
 */
class Serie extends Model
{
    protected $table = 'series';

    protected $fillable = ['sous_systeme', 'enseignement', 'libelle', 'actif'];

    protected function casts(): array
    {
        return ['actif' => 'boolean'];
    }

    /** @param  Builder<static>  $requete */
    public function scopePourLEcole(Builder $requete, Etablissement $ecole): void
    {
        $requete->whereIn('sous_systeme', Niveau::sousSystemesDe($ecole))
            ->whereIn('enseignement', Niveau::enseignementsDe($ecole));
    }
}
