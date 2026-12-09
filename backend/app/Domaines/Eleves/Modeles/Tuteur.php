<?php

namespace App\Domaines\Eleves\Modeles;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Socle\Contacts\CastTelephone;
use App\Socle\Ecole\AppartientAUneEcole;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * Un parent ou tuteur de l'école (audit § 4.3, décisions 022 à 024, 066, 070).
 * Il est reconnu par son téléphone : un numéro = une seule fiche dans l'école,
 * même s'il a trois enfants inscrits.
 *
 * @property int $id
 * @property int $etablissement_id
 * @property int|null $utilisateur_id compte de l'espace parent (lot 9)
 * @property string $nom
 * @property string|null $prenom
 * @property string $telephone +237XXXXXXXXX
 * @property string|null $telephone_secondaire
 * @property string|null $email
 * @property string|null $profession
 * @property string|null $adresse
 * @property-read Utilisateur|null $compte
 */
class Tuteur extends Model
{
    use AppartientAUneEcole, SoftDeletes;

    protected $table = 'tuteurs';

    protected $fillable = ['nom', 'prenom', 'telephone', 'telephone_secondaire', 'email', 'profession', 'adresse'];

    protected function casts(): array
    {
        return [
            'utilisateur_id' => 'integer',
            'telephone' => CastTelephone::class,
            'telephone_secondaire' => CastTelephone::class,
        ];
    }

    /** @return BelongsTo<Utilisateur, $this> */
    public function compte(): BelongsTo
    {
        return $this->belongsTo(Utilisateur::class, 'utilisateur_id');
    }

    /** @return BelongsToMany<Eleve, $this, EleveTuteur, 'lien'> */
    public function eleves(): BelongsToMany
    {
        return $this->belongsToMany(Eleve::class, 'eleve_tuteurs')
            ->using(EleveTuteur::class)
            ->as('lien')
            ->withPivot(['id', 'etablissement_id', 'lien', 'est_principal', 'acces_espace_parent'])
            ->withTimestamps();
    }

    /** « Mme NGONO Pauline » ou « NGONO » */
    public function nomComplet(): string
    {
        return trim("{$this->nom} {$this->prenom}");
    }
}
