<?php

namespace App\Domaines\Plateforme\Modeles;

use App\Domaines\Etablissement\Modeles\Etablissement;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * Une période d'abonnement d'une école (audit § 4.8, décision 090) :
 * « essai gratuit du 15/12 au 14/01, formule Établissement ». Le montant
 * est figé à la création : un changement de prix des formules ne touche pas
 * une période déjà ouverte. Un seul essai par école (index uq_abonnements_un_essai).
 *
 * @property int $id
 * @property int $etablissement_id
 * @property int $plan_id
 * @property string $statut
 * @property int|null $duree_mois
 * @property int $mois_offerts
 * @property int $montant
 * @property Carbon $date_debut
 * @property Carbon $date_fin
 * @property bool $est_essai
 * @property int|null $dernier_rappel_jours dernier rappel envoyé (15, 7, 1 jour avant), pour ne pas le répéter
 */
class Abonnement extends Model
{
    public const STATUTS = ['essai', 'en_attente_paiement', 'actif', 'grace', 'expire', 'suspendu', 'resilie'];

    protected $table = 'abonnements';

    protected $fillable = [
        'etablissement_id', 'plan_id', 'statut', 'duree_mois', 'mois_offerts', 'montant',
        'date_debut', 'date_fin', 'est_essai', 'abonnement_precedent_id', 'renouvellement_auto', 'cree_par', 'dernier_rappel_jours',
    ];

    protected $hidden = ['essai_unique'];

    protected function casts(): array
    {
        return [
            'etablissement_id' => 'integer',
            'plan_id' => 'integer',
            'duree_mois' => 'integer',
            'mois_offerts' => 'integer',
            'montant' => 'integer',
            'date_debut' => 'date:Y-m-d',
            'date_fin' => 'date:Y-m-d',
            'est_essai' => 'boolean',
            'renouvellement_auto' => 'boolean',
            'dernier_rappel_jours' => 'integer',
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
