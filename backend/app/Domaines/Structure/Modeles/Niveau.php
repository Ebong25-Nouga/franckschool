<?php

namespace App\Domaines\Structure\Modeles;

use App\Domaines\Etablissement\Modeles\Etablissement;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;

/**
 * Niveau de la liste de la plateforme (décision 067) : « 4e », « Form 1 »,
 * « CM2 »… Commun à toutes les écoles, modifié seulement par le Super Admin.
 * Jamais supprimé : un niveau qui ne sert plus est désactivé.
 *
 * @property int $id
 * @property string $sous_systeme
 * @property string $enseignement
 * @property string $libelle
 * @property string|null $cycle
 * @property int $ordre
 * @property bool $actif
 */
class Niveau extends Model
{
    public const SOUS_SYSTEMES = ['francophone', 'anglophone'];

    public const ENSEIGNEMENTS = ['maternelle', 'primaire', 'secondaire_general', 'secondaire_technique'];

    public const CYCLES = ['premier', 'second'];

    protected $table = 'niveaux';

    protected $fillable = ['sous_systeme', 'enseignement', 'libelle', 'cycle', 'ordre', 'actif'];

    protected function casts(): array
    {
        return ['ordre' => 'integer', 'actif' => 'boolean'];
    }

    /**
     * Ce que l'école peut choisir : sa section (les deux si bilingue) et son
     * enseignement (tous si « complexe »).
     *
     * @param  Builder<static>  $requete
     */
    public function scopePourLEcole(Builder $requete, Etablissement $ecole): void
    {
        $requete->whereIn('sous_systeme', self::sousSystemesDe($ecole))
            ->whereIn('enseignement', self::enseignementsDe($ecole));
    }

    /** @return list<string> */
    public static function sousSystemesDe(Etablissement $ecole): array
    {
        return $ecole->sous_systeme === 'bilingue' ? self::SOUS_SYSTEMES : [$ecole->sous_systeme];
    }

    /** @return list<string> */
    public static function enseignementsDe(Etablissement $ecole): array
    {
        return $ecole->type === 'complexe' ? self::ENSEIGNEMENTS : [$ecole->type];
    }
}
