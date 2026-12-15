<?php

namespace App\Domaines\Plateforme\Modeles;

use Illuminate\Database\Eloquent\Model;

/**
 * Un changement dans la vie d'une école (audit § 4.8) : « ouverte en essai »,
 * « suspendue : retard de paiement », « réactivée ». Jamais modifié ni supprimé.
 *
 * @property int $id
 * @property int $etablissement_id
 * @property int|null $abonnement_id
 * @property string|null $ancien_statut
 * @property string $nouveau_statut
 * @property string|null $motif
 * @property int|null $effectue_par
 */
class HistoriqueAbonnement extends Model
{
    public const UPDATED_AT = null;

    protected $table = 'historique_abonnements';

    protected $fillable = [
        'etablissement_id', 'abonnement_id', 'ancien_plan_id', 'nouveau_plan_id',
        'ancien_statut', 'nouveau_statut', 'motif', 'effectue_par',
    ];

    protected function casts(): array
    {
        return ['etablissement_id' => 'integer', 'abonnement_id' => 'integer', 'effectue_par' => 'integer'];
    }
}
