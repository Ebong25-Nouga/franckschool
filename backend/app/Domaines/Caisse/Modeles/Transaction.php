<?php

namespace App\Domaines\Caisse\Modeles;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Socle\Ecole\AppartientAUneEcole;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Support\Carbon;

/**
 * Un mouvement d'argent de la caisse : « TRX-2026-00012 · 40 000 FCFA ·
 * Espèces · entrée · Nadine EKOTTO · 14/09 10:20 ». Jamais supprimé.
 *
 * @property int $id
 * @property int $annee_scolaire_id
 * @property string $numero
 * @property string $type
 * @property string $sens
 * @property int $montant
 * @property int $mode_paiement_id
 * @property string|null $reference_externe
 * @property string $statut
 * @property string|null $cle_idempotence
 * @property int|null $effectue_par
 * @property Carbon $created_at
 * @property int|null $transaction_origine_id
 * @property-read ModePaiement $mode
 * @property-read AnneeScolaire $annee
 * @property-read Utilisateur|null $auteur
 * @property-read Paiement|null $paiement
 */
class Transaction extends Model
{
    use AppartientAUneEcole;

    protected $table = 'transactions';

    protected $fillable = ['annee_scolaire_id', 'numero', 'type', 'sens', 'montant', 'mode_paiement_id', 'reference_externe', 'statut', 'cle_idempotence'];

    protected function casts(): array
    {
        return ['annee_scolaire_id' => 'integer', 'montant' => 'integer', 'mode_paiement_id' => 'integer', 'effectue_par' => 'integer', 'transaction_origine_id' => 'integer'];
    }

    /** @return BelongsTo<ModePaiement, $this> */
    public function mode(): BelongsTo
    {
        return $this->belongsTo(ModePaiement::class, 'mode_paiement_id');
    }

    /** @return BelongsTo<Utilisateur, $this> */
    public function auteur(): BelongsTo
    {
        return $this->belongsTo(Utilisateur::class, 'effectue_par')->withTrashed();
    }

    /** @return BelongsTo<AnneeScolaire, $this> */
    public function annee(): BelongsTo
    {
        return $this->belongsTo(AnneeScolaire::class, 'annee_scolaire_id');
    }

    /** @return HasOne<Paiement, $this> */
    public function paiement(): HasOne
    {
        return $this->hasOne(Paiement::class);
    }
}
