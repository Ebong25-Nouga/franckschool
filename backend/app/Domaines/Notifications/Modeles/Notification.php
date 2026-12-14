<?php

namespace App\Domaines\Notifications\Modeles;

use App\Socle\Ecole\AppartientAUneEcole;
use Illuminate\Database\Eloquent\Concerns\HasUuids;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;

/**
 * Une ligne de la cloche (décision 089) : un message pour UNE personne.
 * Exemple : « ABENA Luc était absent ce matin (07:30 – 09:20) » pour sa maman.
 *
 * @property string $id
 * @property int $etablissement_id
 * @property int $utilisateur_id
 * @property string $type
 * @property string $categorie
 * @property string $titre
 * @property string $texte
 * @property string|null $lien
 * @property string|null $sujet_type
 * @property int|null $sujet_id
 * @property Carbon|null $lue_le
 * @property Carbon|null $archivee_le
 * @property Carbon $created_at
 */
class Notification extends Model
{
    use AppartientAUneEcole, HasUuids;

    public const UPDATED_AT = null;

    protected $fillable = ['utilisateur_id', 'type', 'categorie', 'titre', 'texte', 'lien', 'sujet_type', 'sujet_id'];

    protected function casts(): array
    {
        return [
            'etablissement_id' => 'integer', 'utilisateur_id' => 'integer', 'sujet_id' => 'integer',
            'lue_le' => 'datetime', 'archivee_le' => 'datetime', 'created_at' => 'datetime',
        ];
    }
}
