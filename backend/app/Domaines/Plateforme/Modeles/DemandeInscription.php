<?php

namespace App\Domaines\Plateforme\Modeles;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * Une école qui s'inscrit depuis le site public et paie en ligne (lot 8b, décision 100).
 * « Collège Les Palmiers, Douala, 6 mois Établissement, 192 000 FCFA ».
 * Vie : paiement_en_cours → a_verifier (argent reçu sur le compte du propriétaire)
 * → validee (l'école est ouverte) ou a_rembourser → rembourse. echoue : paiement non abouti.
 * Jamais supprimée.
 *
 * @property int $id
 * @property string $reference
 * @property string $statut
 * @property string $nom_ecole
 * @property string $type
 * @property string $sous_systeme
 * @property string $ville
 * @property string $region
 * @property string $contact_prenom
 * @property string $contact_nom
 * @property string $contact_role
 * @property string $email
 * @property string $telephone
 * @property int $nombre_eleves
 * @property int $plan_id
 * @property int $duree_mois
 * @property int $montant
 * @property Carbon|null $paye_le
 * @property int|null $etablissement_id
 * @property int|null $paiement_abonnement_id
 * @property int|null $traite_par
 * @property Carbon|null $traite_le
 * @property string|null $motif_traitement
 * @property Carbon|null $rembourse_le
 * @property string|null $reference_remboursement
 * @property Carbon $created_at
 */
class DemandeInscription extends Model
{
    /** Encore payable : Nelsius peut encore dire « completed ». */
    public const EN_ATTENTE_DE_PAIEMENT = ['paiement_en_cours', 'echoue'];

    protected $table = 'demandes_inscription';

    protected $fillable = [
        'reference', 'nom_ecole', 'type', 'sous_systeme', 'ville', 'region', 'contact_prenom', 'contact_nom',
        'contact_role', 'email', 'telephone', 'nombre_eleves', 'plan_id', 'duree_mois', 'montant',
    ];

    protected function casts(): array
    {
        return [
            'nombre_eleves' => 'integer',
            'plan_id' => 'integer',
            'duree_mois' => 'integer',
            'montant' => 'integer',
            'paye_le' => 'datetime',
            'etablissement_id' => 'integer',
            'paiement_abonnement_id' => 'integer',
            'traite_le' => 'datetime',
            'rembourse_le' => 'datetime',
        ];
    }

    /** @return BelongsTo<PlanAbonnement, $this> */
    public function plan(): BelongsTo
    {
        return $this->belongsTo(PlanAbonnement::class, 'plan_id');
    }
}
