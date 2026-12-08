<?php

namespace App\Domaines\Enseignants\Modeles;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Socle\Ecole\AppartientAUneEcole;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;

/**
 * Fiche d'enseignant d'un compte de l'école (audit § 4.2, décisions 016 et 066) :
 * « M. KAMGA Paul · permanent · 18 h par semaine ». Le nom, le téléphone et
 * l'e-mail restent sur le compte : une personne à la fois enseignante et
 * parent dans la même école n'a qu'un compte.
 *
 * @property int $id
 * @property int $etablissement_id
 * @property int $utilisateur_id
 * @property string $civilite
 * @property string|null $matricule
 * @property string|null $specialite
 * @property string $type_contrat
 * @property int $heures_par_semaine
 * @property Carbon|null $date_embauche
 * @property string $statut
 * @property-read Utilisateur $compte
 */
class Professeur extends Model
{
    use AppartientAUneEcole;

    public const CIVILITES = ['M.', 'Mme', 'Mlle'];

    public const CONTRATS = ['permanent', 'vacataire'];

    public const STATUTS = ['actif', 'inactif'];

    public const HEURES_MAXIMALES = 40;

    protected $table = 'professeurs';

    protected $fillable = ['civilite', 'matricule', 'specialite', 'type_contrat', 'heures_par_semaine', 'date_embauche', 'statut'];

    protected function casts(): array
    {
        return ['utilisateur_id' => 'integer', 'heures_par_semaine' => 'integer', 'date_embauche' => 'date:Y-m-d'];
    }

    /** @return BelongsTo<Utilisateur, $this> */
    public function compte(): BelongsTo
    {
        return $this->belongsTo(Utilisateur::class, 'utilisateur_id');
    }

    /**
     * Matières qu'il assure en ce moment, dans une année encore ouverte.
     *
     * @return HasMany<ProfesseurMatiere, $this>
     */
    public function affectationsEnCours(): HasMany
    {
        return $this->hasMany(ProfesseurMatiere::class)->enCours();
    }

    public function estActif(): bool
    {
        return $this->statut === 'actif';
    }

    /** « M. KAMGA Paul » */
    public function nomAffiche(): string
    {
        return trim("{$this->civilite} {$this->compte->nom} {$this->compte->prenom}");
    }
}
