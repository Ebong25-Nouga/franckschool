<?php

namespace App\Domaines\Eleves\Modeles;

use App\Socle\Ecole\AppartientAUneEcole;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Support\Carbon;

/**
 * Un élève de l'école (audit § 4.3, décision 070) :
 * « NGONO Marie · F · née le 12/03/2013 à Yaoundé · CBE26-0001 ».
 * La classe et l'année viennent avec l'inscription (étape 2b).
 *
 * @property int $id
 * @property int $etablissement_id
 * @property int|null $utilisateur_id
 * @property string $matricule
 * @property string $nom
 * @property string $prenom
 * @property string $sexe M ou F
 * @property Carbon $date_naissance
 * @property string|null $lieu_naissance
 * @property string|null $nationalite
 * @property string|null $photo_chemin
 * @property string|null $adresse
 * @property string|null $informations_medicales chiffrées en base
 * @property string $statut
 * @property string|null $motif_suppression décision 072
 * @property int|null $supprime_par
 */
class Eleve extends Model
{
    use AppartientAUneEcole, SoftDeletes;

    public const SEXES = ['M', 'F'];

    public const STATUTS = ['actif', 'ancien', 'transfere', 'exclu'];

    protected $table = 'eleves';

    protected $fillable = [
        'nom', 'prenom', 'sexe', 'date_naissance', 'lieu_naissance', 'nationalite', 'adresse', 'informations_medicales',
    ];

    protected function casts(): array
    {
        return [
            'date_naissance' => 'date:Y-m-d',
            // Donnée de santé : illisible dans la base et dans les sauvegardes.
            'informations_medicales' => 'encrypted',
        ];
    }

    /** @return BelongsToMany<Tuteur, $this, EleveTuteur, 'lien'> */
    public function tuteurs(): BelongsToMany
    {
        return $this->belongsToMany(Tuteur::class, 'eleve_tuteurs')
            ->using(EleveTuteur::class)
            ->as('lien')
            ->withPivot(['id', 'etablissement_id', 'lien', 'est_principal', 'acces_espace_parent'])
            ->withTimestamps();
    }

    /** @return HasMany<Inscription, $this> */
    public function inscriptions(): HasMany
    {
        return $this->hasMany(Inscription::class);
    }

    /**
     * Inscription de l'année en cours (année active), si l'élève y occupe une place.
     *
     * @return HasOne<Inscription, $this>
     */
    public function inscriptionEnCours(): HasOne
    {
        return $this->hasOne(Inscription::class)
            ->enCours()
            ->whereHas('annee', fn ($annee) => $annee->where('statut', 'active'));
    }

    /** Ancien élève ou transféré qui revient : il redevient actif ; un exclu ne revient pas. */
    public function peutEtreInscrit(): bool
    {
        return $this->statut !== 'exclu';
    }

    /** « NGONO Marie » */
    public function nomComplet(): string
    {
        return trim("{$this->nom} {$this->prenom}");
    }
}
