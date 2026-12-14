<?php

namespace App\Domaines\Caisse\Modeles;

use App\Domaines\Eleves\Modeles\Inscription;
use App\Socle\Contacts\CastTelephone;
use App\Socle\Ecole\AppartientAUneEcole;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

/**
 * L'argent d'une transaction donné pour un élève et ses frais :
 * « 40 000 FCFA pour NGONO Marie (4e A), payé par NGONO Pauline ».
 *
 * @property int $id
 * @property int $transaction_id
 * @property int $inscription_id
 * @property int $frais_scolaire_id
 * @property int $montant
 * @property string $payeur_nom
 * @property string|null $payeur_telephone
 * @property-read Transaction $transaction
 * @property-read Inscription $inscription
 * @property-read Recu|null $recu
 * @property-read Collection<int, PaiementEcheance> $repartition
 */
class Paiement extends Model
{
    use AppartientAUneEcole;

    protected $table = 'paiements';

    protected $fillable = ['transaction_id', 'inscription_id', 'frais_scolaire_id', 'montant', 'payeur_nom', 'payeur_telephone', 'total_du', 'reste_apres'];

    protected function casts(): array
    {
        return [
            'transaction_id' => 'integer', 'inscription_id' => 'integer', 'frais_scolaire_id' => 'integer',
            'montant' => 'integer', 'payeur_telephone' => CastTelephone::class,
            'total_du' => 'integer', 'reste_apres' => 'integer',
        ];
    }

    /**
     * Paiements qui comptent (transaction validée ; une annulation, étape 5c, les retire).
     *
     * @param  Builder<static>  $requete
     */
    public function scopeValides(Builder $requete): void
    {
        $requete->whereHas('transaction', fn (Builder $t) => $t->where('statut', 'validee'));
    }

    /** @return BelongsTo<Transaction, $this> */
    public function transaction(): BelongsTo
    {
        return $this->belongsTo(Transaction::class);
    }

    /** @return BelongsTo<Inscription, $this> */
    public function inscription(): BelongsTo
    {
        return $this->belongsTo(Inscription::class);
    }

    /** @return HasOne<Recu, $this> */
    public function recu(): HasOne
    {
        return $this->hasOne(Recu::class);
    }

    /** @return HasMany<PaiementEcheance, $this> */
    public function repartition(): HasMany
    {
        return $this->hasMany(PaiementEcheance::class)->orderBy('numero_tranche');
    }
}
