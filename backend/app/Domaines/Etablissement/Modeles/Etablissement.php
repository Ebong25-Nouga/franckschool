<?php

namespace App\Domaines\Etablissement\Modeles;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Etablissement\NomCourt;
use App\Socle\Contacts\CastTelephone;
use Database\Factories\EtablissementFactory;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * Une école cliente de la plateforme.
 *
 * @property int $id
 * @property string $code
 * @property string $slug
 * @property string $nom
 * @property string $statut
 */
class Etablissement extends Model
{
    /** @use HasFactory<EtablissementFactory> */
    use HasFactory, SoftDeletes;

    protected $table = 'etablissements';

    protected $fillable = [
        'code', 'slug', 'nom', 'sigle', 'type', 'sous_systeme', 'adresse', 'ville', 'region',
        'telephone', 'email', 'logo_chemin', 'couleur_principale', 'statut',
    ];

    protected function casts(): array
    {
        return ['telephone' => CastTelephone::class];
    }

    /**
     * Lien de l'école (franckschool.cm/<slug>) : proposé automatiquement s'il est
     * vide, vérifié s'il a été saisi. Le Super Admin peut le changer ensuite (lot 9b,
     * décision 102) : le nouveau lien est vérifié de la même façon.
     */
    protected static function booted(): void
    {
        static::creating(function (Etablissement $ecole) {
            if (blank($ecole->slug)) {
                $ecole->slug = NomCourt::proposer($ecole->nom, $ecole->sigle, $ecole->ville);

                return;
            }

            NomCourt::verifier($ecole->slug);
        });

        static::updating(function (Etablissement $ecole) {
            if ($ecole->isDirty('slug')) {
                NomCourt::verifier($ecole->slug);
            }
        });
    }

    protected static function newFactory(): EtablissementFactory
    {
        return EtablissementFactory::new();
    }

    /** @return BelongsToMany<Utilisateur, $this> */
    public function utilisateurs(): BelongsToMany
    {
        return $this->belongsToMany(Utilisateur::class, 'etablissement_utilisateurs', 'etablissement_id', 'utilisateur_id')
            ->withPivot(['type_compte', 'statut', 'date_debut', 'date_fin', 'cree_par'])
            ->withTimestamps();
    }

    public function estActif(): bool
    {
        return $this->statut === 'actif';
    }
}
