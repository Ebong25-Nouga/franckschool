<?php

namespace App\Domaines\PaiementEnLigne\Modeles;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Caisse\Modeles\Paiement;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Socle\Ecole\AppartientAUneEcole;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * Un essai de paiement en ligne d'un parent (lot 8a) :
 * « Pauline NGONO paie 10 000 FCFA pour Marie, référence FS-01J… ».
 *
 * en_attente → reussi (argent dans la caisse, paiement_id rempli)
 *            → echoue (Nelsius dit « failed »)
 *            → expire (15 minutes passées sans paiement : la réservation est libérée)
 *
 * @property int $id
 * @property int $inscription_id
 * @property int $utilisateur_id
 * @property string $reference
 * @property int $montant
 * @property string $statut
 * @property CarbonImmutable $expire_a
 * @property string|null $code_transaction
 * @property string|null $operateur
 * @property int|null $paiement_id
 * @property int $montant_en_trop
 * @property CarbonImmutable|null $termine_a
 * @property-read Inscription $inscription
 * @property-read Utilisateur $utilisateur
 * @property-read Paiement|null $paiement
 */
class PaiementEnLigne extends Model
{
    use AppartientAUneEcole;

    protected $table = 'paiements_en_ligne';

    protected $fillable = ['inscription_id', 'utilisateur_id', 'reference', 'montant', 'statut', 'expire_a'];

    protected function casts(): array
    {
        return [
            'montant' => 'integer',
            'montant_en_trop' => 'integer',
            'expire_a' => 'immutable_datetime',
            'termine_a' => 'immutable_datetime',
        ];
    }

    /**
     * Les paiements qui réservent encore de l'argent : commencés il y a moins de 15 minutes,
     * sans réponse finale de Nelsius.
     *
     * @param  Builder<PaiementEnLigne>  $requete
     */
    public function scopeReservant(Builder $requete): void
    {
        $requete->where('statut', 'en_attente')->where('expire_a', '>', now());
    }

    /**
     * Seul « reussi » est définitif. Une ligne « expire » ou « echoue » est encore
     * relue chez Nelsius : un parent qui valide son code après 15 minutes, ou qui
     * réessaie sur la même page Nelsius, est quand même crédité.
     */
    public function estTermine(): bool
    {
        return $this->statut === 'reussi';
    }

    /** @return BelongsTo<Inscription, $this> */
    public function inscription(): BelongsTo
    {
        return $this->belongsTo(Inscription::class);
    }

    /** @return BelongsTo<Utilisateur, $this> */
    public function utilisateur(): BelongsTo
    {
        return $this->belongsTo(Utilisateur::class);
    }

    /** @return BelongsTo<Paiement, $this> */
    public function paiement(): BelongsTo
    {
        return $this->belongsTo(Paiement::class);
    }
}
