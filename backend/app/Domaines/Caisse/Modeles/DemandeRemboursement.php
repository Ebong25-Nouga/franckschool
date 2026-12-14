<?php

namespace App\Domaines\Caisse\Modeles;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Socle\Ecole\AppartientAUneEcole;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * Une demande de remboursement (décision 087) :
 * « rendre 20 000 FCFA sur le paiement TRX-2026-00012 de NGONO Marie,
 * motif : départ de l'élève ». Jamais effacée.
 *
 * en_attente → approuvee ou refusee (administration) → executee (caisse).
 *
 * @property int $id
 * @property int $etablissement_id
 * @property int $paiement_id
 * @property int $inscription_id
 * @property int $montant
 * @property string $motif
 * @property string $statut
 * @property int $demandee_par
 * @property int|null $decidee_par
 * @property Carbon|null $decidee_le
 * @property string|null $commentaire_decision
 * @property int|null $executee_par
 * @property Carbon|null $executee_le
 * @property int|null $transaction_id
 * @property Carbon $created_at
 * @property-read Paiement $paiement
 * @property-read Inscription $inscription
 * @property-read Transaction|null $transaction
 * @property-read Utilisateur $demandeur
 * @property-read Utilisateur|null $decideur
 * @property-read Utilisateur|null $executant
 */
class DemandeRemboursement extends Model
{
    use AppartientAUneEcole;

    /** Ces demandes « bloquent » l'argent du paiement : on ne peut pas le rendre deux fois. */
    public const STATUTS_RETENUS = ['en_attente', 'approuvee', 'executee'];

    protected $table = 'demandes_remboursement';

    protected $fillable = ['paiement_id', 'inscription_id', 'montant', 'motif'];

    protected function casts(): array
    {
        return [
            'paiement_id' => 'integer', 'inscription_id' => 'integer', 'montant' => 'integer',
            'demandee_par' => 'integer', 'decidee_par' => 'integer', 'executee_par' => 'integer', 'transaction_id' => 'integer',
            'decidee_le' => 'datetime', 'executee_le' => 'datetime',
        ];
    }

    /** @return BelongsTo<Paiement, $this> */
    public function paiement(): BelongsTo
    {
        return $this->belongsTo(Paiement::class);
    }

    /** @return BelongsTo<Inscription, $this> */
    public function inscription(): BelongsTo
    {
        return $this->belongsTo(Inscription::class);
    }

    /** @return BelongsTo<Transaction, $this> */
    public function transaction(): BelongsTo
    {
        return $this->belongsTo(Transaction::class);
    }

    /** @return BelongsTo<Utilisateur, $this> */
    public function demandeur(): BelongsTo
    {
        return $this->belongsTo(Utilisateur::class, 'demandee_par');
    }

    /** @return BelongsTo<Utilisateur, $this> */
    public function decideur(): BelongsTo
    {
        return $this->belongsTo(Utilisateur::class, 'decidee_par');
    }

    /** @return BelongsTo<Utilisateur, $this> */
    public function executant(): BelongsTo
    {
        return $this->belongsTo(Utilisateur::class, 'executee_par');
    }
}
