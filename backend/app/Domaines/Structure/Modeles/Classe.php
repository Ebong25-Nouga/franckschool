<?php

namespace App\Domaines\Structure\Modeles;

use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\Enseignants\Modeles\Professeur;
use App\Socle\Ecole\AppartientAUneEcole;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * Classe d'une année (audit § 4.2) : « 4e A » = niveau 4e, série A ou rien.
 * Sa salle est la même toute l'année (décision 066).
 *
 * @property int $id
 * @property int $etablissement_id
 * @property int $annee_scolaire_id
 * @property int $niveau_id
 * @property int|null $serie_id
 * @property string $nom
 * @property string|null $salle
 * @property int $capacite
 * @property int|null $professeur_principal_id
 * @property-read Professeur|null $professeurPrincipal
 * @property-read Niveau $niveau
 * @property-read Serie|null $serie
 * @property-read AnneeScolaire $annee
 */
class Classe extends Model
{
    use AppartientAUneEcole, SoftDeletes;

    public const CAPACITE_MAXIMALE = 120;

    protected $table = 'classes';

    protected $fillable = ['annee_scolaire_id', 'niveau_id', 'serie_id', 'nom', 'salle', 'capacite', 'professeur_principal_id'];

    protected function casts(): array
    {
        return ['capacite' => 'integer', 'niveau_id' => 'integer', 'serie_id' => 'integer', 'annee_scolaire_id' => 'integer', 'professeur_principal_id' => 'integer'];
    }

    /** @return HasMany<Inscription, $this> */
    public function inscriptions(): HasMany
    {
        return $this->hasMany(Inscription::class);
    }

    /** Élèves qui occupent une place (inscription en attente ou active). */
    public function effectif(): int
    {
        return $this->inscriptions()->enCours()->count();
    }

    /** @return BelongsTo<AnneeScolaire, $this> */
    public function annee(): BelongsTo
    {
        return $this->belongsTo(AnneeScolaire::class, 'annee_scolaire_id');
    }

    /** @return BelongsTo<Niveau, $this> */
    public function niveau(): BelongsTo
    {
        return $this->belongsTo(Niveau::class);
    }

    /** @return BelongsTo<Serie, $this> */
    public function serie(): BelongsTo
    {
        return $this->belongsTo(Serie::class);
    }

    /**
     * Un professeur principal par classe ; une classe principale par enseignant et par année.
     *
     * @return BelongsTo<Professeur, $this>
     */
    public function professeurPrincipal(): BelongsTo
    {
        return $this->belongsTo(Professeur::class, 'professeur_principal_id');
    }

    /** @return HasMany<Matiere, $this> */
    public function matieres(): HasMany
    {
        return $this->hasMany(Matiere::class)->orderBy('groupe')->orderBy('ordre_affichage')->orderBy('nom');
    }
}
