<?php

namespace App\Domaines\Structure\Modeles;

use App\Socle\Ecole\AppartientAUneEcole;
use Illuminate\Database\Eloquent\Model;

/**
 * Paramètres scolaires d'une école : une ligne par école, créée avec l'école
 * (audit § 4.1). Le nom, le sigle et les coordonnées restent dans etablissements.
 *
 * @property int $id
 * @property int $etablissement_id
 * @property string $note_maximale
 * @property string $seuil_reussite
 * @property string|null $prefixe_matricule
 * @property string|null $prefixe_recu
 * @property string|null $devise
 * @property string|null $autorisation_ouverture
 * @property array<int, array{min: float, libelle: string}>|null $bareme_appreciations
 * @property array<string, mixed>|null $options
 */
class ParametresEtablissement extends Model
{
    use AppartientAUneEcole;

    protected $table = 'parametres_etablissements';

    protected $fillable = [
        'note_maximale', 'seuil_reussite', 'prefixe_matricule', 'prefixe_recu',
        'devise', 'autorisation_ouverture', 'bareme_appreciations', 'options',
    ];

    protected function casts(): array
    {
        return [
            'note_maximale' => 'decimal:2',
            'seuil_reussite' => 'decimal:2',
            'bareme_appreciations' => 'array',
            'options' => 'array',
        ];
    }
}
