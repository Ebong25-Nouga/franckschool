<?php

namespace App\Domaines\Caisse\Modeles;

use App\Socle\Ecole\AppartientAUneEcole;
use Illuminate\Database\Eloquent\Model;

/**
 * Part d'un paiement mise sur une tranche, figée au jour du paiement :
 * « 25 000 sur Inscription, 15 000 sur Tranche 1 ».
 *
 * @property int $paiement_id
 * @property int $numero_tranche
 * @property string $libelle
 * @property int $montant_affecte
 */
class PaiementEcheance extends Model
{
    use AppartientAUneEcole;

    public $timestamps = false;

    protected $table = 'paiement_echeances';

    protected $fillable = ['paiement_id', 'numero_tranche', 'libelle', 'montant_affecte'];

    protected function casts(): array
    {
        return ['paiement_id' => 'integer', 'numero_tranche' => 'integer', 'montant_affecte' => 'integer'];
    }
}
