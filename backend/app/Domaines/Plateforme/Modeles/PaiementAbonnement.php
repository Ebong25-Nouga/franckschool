<?php

namespace App\Domaines\Plateforme\Modeles;

use App\Domaines\Etablissement\Modeles\Etablissement;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * Un paiement d'abonnement reçu d'une école (décision 095), saisi par le Super Admin :
 * « Collège Les Palmiers, 6 mois Établissement, 192 000 FCFA par MTN MoMo, réf. 8812345 ».
 * Vie : à vérifier → confirmé (l'abonnement est prolongé) ou refusé → à rembourser → remboursé.
 * Jamais supprimé.
 *
 * @property int $id
 * @property string|null $numero
 * @property int $etablissement_id
 * @property int|null $abonnement_id
 * @property int $plan_id
 * @property int $duree_mois
 * @property int $montant_attendu
 * @property int $montant
 * @property string $mode
 * @property string|null $reference_externe
 * @property Carbon $date_paiement
 * @property string $statut
 * @property string|null $justificatif
 * @property string|null $note
 * @property int|null $saisi_par
 * @property int|null $traite_par
 * @property Carbon|null $traite_le
 * @property string|null $motif_traitement
 * @property Carbon|null $rembourse_le
 * @property string|null $reference_remboursement
 */
class PaiementAbonnement extends Model
{
    public const MODES = ['especes', 'mtn_momo', 'orange_money', 'virement'];

    public const A_TRAITER = ['en_attente', 'a_verifier'];

    protected $table = 'paiements_abonnements';

    protected $fillable = [
        'numero', 'etablissement_id', 'abonnement_id', 'plan_id', 'duree_mois', 'montant_attendu', 'montant',
        'mode', 'reference_externe', 'date_paiement', 'statut', 'justificatif', 'note', 'source', 'saisi_par',
        'traite_par', 'traite_le', 'motif_traitement', 'rembourse_par', 'rembourse_le', 'reference_remboursement',
    ];

    protected $hidden = ['justificatif'];

    protected function casts(): array
    {
        return [
            'etablissement_id' => 'integer',
            'abonnement_id' => 'integer',
            'plan_id' => 'integer',
            'duree_mois' => 'integer',
            'montant_attendu' => 'integer',
            'montant' => 'integer',
            'date_paiement' => 'date:Y-m-d',
            'traite_le' => 'datetime',
            'rembourse_le' => 'datetime',
        ];
    }

    /** @return BelongsTo<Etablissement, $this> */
    public function etablissement(): BelongsTo
    {
        return $this->belongsTo(Etablissement::class);
    }

    /** @return BelongsTo<PlanAbonnement, $this> */
    public function plan(): BelongsTo
    {
        return $this->belongsTo(PlanAbonnement::class, 'plan_id');
    }
}
