<?php

namespace App\Domaines\Plateforme\Modeles;

use Illuminate\Database\Eloquent\Model;

/**
 * Une formule de la plateforme (décisions 040 et 090) : « Établissement,
 * 40 000 FCFA par mois, de 501 à 1 000 personnes, tout sauf l'IA ».
 * Jamais supprimée : une formule retirée (actif = false) reste liée aux
 * anciens abonnements. Pas de filtre d'école : seul le Super Admin modifie.
 *
 * @property int $id
 * @property string $code
 * @property string $nom
 * @property int|null $prix_mensuel NULL = sur devis
 * @property int|null $base_interne_devis
 * @property int $personnes_min
 * @property int|null $personnes_max
 * @property list<string> $modules
 * @property bool $actif
 * @property int $ordre
 */
class PlanAbonnement extends Model
{
    /** Fonctions qu'une formule peut ouvrir (mêmes codes que l'écran Formules). */
    public const MODULES = ['base', 'caisse', 'secretaires', 'parents', 'paiement', 'presences', 'edt', 'ia'];

    protected $table = 'plans_abonnements';

    protected $fillable = ['code', 'nom', 'prix_mensuel', 'base_interne_devis', 'personnes_min', 'personnes_max', 'modules', 'actif', 'ordre'];

    protected function casts(): array
    {
        return [
            'prix_mensuel' => 'integer',
            'base_interne_devis' => 'integer',
            'personnes_min' => 'integer',
            'personnes_max' => 'integer',
            'modules' => 'array',
            'actif' => 'boolean',
            'ordre' => 'integer',
        ];
    }
}
