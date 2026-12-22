<?php

namespace App\Domaines\IA\Modeles;

use App\Socle\Ecole\AppartientAUneEcole;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * Une demande faite à l'assistant IA, pour le compteur. Jamais le texte ni
 * la photo : « Nadine, 14/09 à 10:12, fiche papier, réussie ».
 *
 * @property int $id
 * @property int $etablissement_id
 * @property int $utilisateur_id
 * @property string $genre question ou fiche
 * @property string $statut en_cours, reussie ou echouee
 * @property string $modele
 * @property int $jetons_entree
 * @property int $jetons_sortie
 * @property Carbon|null $validee_le
 * @property int|null $eleves_enregistres
 * @property Carbon $created_at
 */
class IaDemande extends Model
{
    use AppartientAUneEcole;

    protected $table = 'ia_demandes';

    protected $fillable = ['utilisateur_id', 'genre', 'statut', 'modele', 'jetons_entree', 'jetons_sortie', 'validee_le', 'eleves_enregistres'];

    protected function casts(): array
    {
        return [
            'etablissement_id' => 'integer', 'utilisateur_id' => 'integer', 'jetons_entree' => 'integer',
            'jetons_sortie' => 'integer', 'validee_le' => 'datetime', 'eleves_enregistres' => 'integer',
        ];
    }
}
