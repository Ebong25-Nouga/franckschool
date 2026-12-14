<?php

namespace App\Domaines\Caisse\Modeles;

use Illuminate\Database\Eloquent\Model;

/**
 * Façon de payer, commune à toutes les écoles : espèces, MTN Mobile Money,
 * Orange Money, virement ou chèque, autre. Pour le Mobile Money et la banque,
 * la référence de l'opération est obligatoire (elle évite de compter deux
 * fois le même transfert, et sert au lot 8 pour Nelsius).
 *
 * @property int $id
 * @property string $code
 * @property string $libelle
 * @property string $nature
 * @property bool $reference_obligatoire
 * @property bool $actif
 */
class ModePaiement extends Model
{
    protected $table = 'modes_paiement';

    protected $fillable = ['code', 'libelle', 'nature', 'reference_obligatoire', 'actif'];

    protected function casts(): array
    {
        return ['reference_obligatoire' => 'boolean', 'actif' => 'boolean'];
    }
}
