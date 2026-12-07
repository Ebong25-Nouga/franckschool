<?php

namespace App\Domaines\Acces\Modeles;

use App\Socle\Ecole\AppartientAUneEcole;
use App\Socle\Ecole\FiltreEcole;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;

/**
 * Rôle d'une école (etablissement_id rempli) ou rôle modèle de la plateforme
 * (etablissement_id NULL), copié dans chaque nouvelle école.
 *
 * @property int $id
 * @property int|null $etablissement_id
 * @property string $code
 * @property string $nom
 * @property bool $est_systeme
 */
class Role extends Model
{
    use AppartientAUneEcole;

    protected $table = 'roles';

    protected $fillable = ['code', 'nom', 'description', 'est_systeme'];

    protected function casts(): array
    {
        return ['est_systeme' => 'boolean'];
    }

    /** @return BelongsToMany<Permission, $this> */
    public function permissions(): BelongsToMany
    {
        return $this->belongsToMany(Permission::class, 'role_permissions', 'role_id', 'permission_id');
    }

    /**
     * Les rôles modèles de la plateforme (hors de toute école).
     *
     * @return Builder<Role>
     */
    public static function modeles(): Builder
    {
        return static::withoutGlobalScope(FiltreEcole::class)->whereNull('etablissement_id');
    }
}
