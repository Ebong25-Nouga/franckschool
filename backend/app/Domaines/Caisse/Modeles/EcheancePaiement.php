<?php

namespace App\Domaines\Caisse\Modeles;

use App\Socle\Ecole\AppartientAUneEcole;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * Une tranche : « Tranche 2 · 50 000 FCFA · avant le 30/09/2026 ».
 * Un repère, pas une obligation : le parent paie ce qu'il peut, l'argent va
 * d'abord à la tranche la plus ancienne (RepartitionPaiements).
 *
 * @property int $id
 * @property int $frais_scolaire_id
 * @property int $numero_tranche
 * @property string $libelle
 * @property int $montant
 * @property Carbon $date_limite
 */
class EcheancePaiement extends Model
{
    use AppartientAUneEcole;

    protected $table = 'echeances_paiement';

    protected $fillable = ['frais_scolaire_id', 'numero_tranche', 'libelle', 'montant', 'date_limite'];

    protected function casts(): array
    {
        return ['frais_scolaire_id' => 'integer', 'numero_tranche' => 'integer', 'montant' => 'integer', 'date_limite' => 'date'];
    }
}
