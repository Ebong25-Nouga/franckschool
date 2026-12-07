<?php

namespace App\Socle\Ecole;

use App\Domaines\Etablissement\Modeles\Etablissement;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Query\Builder;
use LogicException;

/**
 * À utiliser sur chaque modèle métier qui porte etablissement_id.
 *
 * - Lecture : seules les lignes de l'école courante sont visibles.
 * - Création : etablissement_id est rempli avec l'école courante.
 * - Une ligne ne peut pas être créée ou déplacée vers une autre école.
 */
trait AppartientAUneEcole
{
    public static function bootAppartientAUneEcole(): void
    {
        static::addGlobalScope(new FiltreEcole);

        static::creating(function (Model $modele) {
            $ecole = app(EcoleCourante::class);

            // Code de la plateforme (données d'essai, rôles modèles) : il choisit lui-même l'école.
            if ($ecole->filtreLeve()) {
                return;
            }

            if (! $ecole->estFixee()) {
                throw new LogicException('Aucune école courante : impossible de créer '.class_basename($modele).'.');
            }

            if ($modele->getAttribute('etablissement_id') !== null
                && (int) $modele->getAttribute('etablissement_id') !== $ecole->id()) {
                throw new LogicException('Création refusée : '.class_basename($modele).' appartient à une autre école.');
            }

            $modele->setAttribute('etablissement_id', $ecole->id());
        });

        static::updating(function (Model $modele) {
            if ($modele->isDirty('etablissement_id')) {
                throw new LogicException('Changement d\'école interdit pour '.class_basename($modele).'.');
            }
        });
    }

    /**
     * Les écritures en masse (update, insert, upsert, increment...) ne déclenchent
     * pas les événements ci-dessus : ConstructeurEcole les vérifie à leur place.
     *
     * @param  Builder  $query
     * @return ConstructeurEcole<static>
     */
    public function newEloquentBuilder($query): ConstructeurEcole
    {
        return new ConstructeurEcole($query);
    }

    /** @return BelongsTo<Etablissement, $this> */
    public function etablissement(): BelongsTo
    {
        return $this->belongsTo(Etablissement::class, 'etablissement_id');
    }
}
