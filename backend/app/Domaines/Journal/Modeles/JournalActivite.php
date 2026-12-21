<?php

namespace App\Domaines\Journal\Modeles;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Etablissement\Modeles\Etablissement;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;
use LogicException;

/**
 * Une ligne du journal (audit § 4.8, décision 084) : « 14/09 10:12 · Jean
 * MANGA · Frais de scolarité · 4e : 150 000 → 160 000 FCFA (motif : …) ».
 *
 * Ajout seul : jamais modifiée ni supprimée (refusé ici). Lue par l'école
 * (droit « journal.voir », SES lignes seulement) et par le Super Admin
 * (toutes les écoles). Pas de filtre automatique d'école : la plateforme lit
 * tout, donc chaque lecture d'école filtre elle-même (JournalController).
 *
 * @property int $id
 * @property int|null $etablissement_id
 * @property int|null $utilisateur_id
 * @property string $action
 * @property string $module
 * @property string $sujet_type
 * @property int|null $sujet_id
 * @property string $description
 * @property array<string, mixed>|null $proprietes
 * @property string|null $adresse_ip
 * @property string|null $navigateur
 * @property Carbon $created_at
 * @property-read Utilisateur|null $auteur
 * @property-read Etablissement|null $ecole
 */
class JournalActivite extends Model
{
    public const UPDATED_AT = null;

    public const ACTIONS = ['creation', 'modification', 'encaissement', 'annulation', 'connexion', 'suppression', 'restauration', 'consultation'];

    protected $table = 'journal_activites';

    protected $fillable = [
        'etablissement_id', 'utilisateur_id', 'action', 'module', 'sujet_type', 'sujet_id',
        'description', 'proprietes', 'adresse_ip', 'navigateur',
    ];

    protected function casts(): array
    {
        return [
            'etablissement_id' => 'integer',
            'utilisateur_id' => 'integer',
            'sujet_id' => 'integer',
            'proprietes' => 'array',
            'created_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        static::updating(fn () => throw new LogicException('Le journal ne se modifie pas.'));
        static::deleting(fn () => throw new LogicException('Le journal ne se supprime pas.'));
    }

    /**
     * Même règle pour les requêtes groupées (JournalActivite::where(...)->delete()),
     * qui ne passent pas par les événements ci-dessus. En production, le compte
     * MySQL de l'application n'a pas non plus UPDATE ni DELETE sur cette table.
     *
     * @param  \Illuminate\Database\Query\Builder  $query
     * @return Builder<JournalActivite>
     */
    public function newEloquentBuilder($query): Builder
    {
        return new class($query) extends Builder
        {
            public function update(array $values): int
            {
                throw new LogicException('Le journal ne se modifie pas.');
            }

            public function delete(): mixed
            {
                throw new LogicException('Le journal ne se supprime pas.');
            }

            public function forceDelete(): mixed
            {
                throw new LogicException('Le journal ne se supprime pas.');
            }

            public function increment($column, $amount = 1, array $extra = []): int
            {
                throw new LogicException('Le journal ne se modifie pas.');
            }

            public function decrement($column, $amount = 1, array $extra = []): int
            {
                throw new LogicException('Le journal ne se modifie pas.');
            }
        };
    }

    /** @return BelongsTo<Utilisateur, $this> */
    public function auteur(): BelongsTo
    {
        return $this->belongsTo(Utilisateur::class, 'utilisateur_id')->withTrashed();
    }

    /** @return BelongsTo<Etablissement, $this> */
    public function ecole(): BelongsTo
    {
        return $this->belongsTo(Etablissement::class, 'etablissement_id');
    }
}
