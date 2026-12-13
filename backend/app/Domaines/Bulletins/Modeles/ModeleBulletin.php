<?php

namespace App\Domaines\Bulletins\Modeles;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Socle\Ecole\AppartientAUneEcole;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * Bulletin importé par le Super Admin pour UNE école (décision 081).
 *
 * zones : où écrire les données d'un élève, en pixels de l'image de fond.
 * Exemple : {"champs": {"nom": {"x": 410, "y": 300, "l": 900, "h": 40}},
 *            "tableau": {"colonnes": {"matiere": {"x": 120, "l": 600}},
 *                        "lignes": [{"y": 820, "h": 52}, …]}}
 *
 * @property int $id
 * @property int $etablissement_id
 * @property int $version
 * @property string $fichier_chemin
 * @property string $fichier_nom
 * @property string $fichier_type
 * @property int $fichier_taille
 * @property string $fond_chemin
 * @property string|null $rendu_chemin
 * @property int $largeur
 * @property int $hauteur
 * @property array<string, mixed> $zones
 * @property string $statut
 * @property int|null $importe_par
 * @property int|null $valide_par
 * @property Carbon|null $valide_at
 * @property Carbon $created_at
 * @property Carbon $updated_at
 */
class ModeleBulletin extends Model
{
    use AppartientAUneEcole;

    public const A_VALIDER = 'a_valider';

    public const LECTURE_INCOMPLETE = 'lecture_incomplete';

    public const VALIDE = 'valide';

    public const REMPLACE = 'remplace';

    /** Catégorie des fichiers sur le disque privé de l'école. */
    public const CATEGORIE = 'modeles_bulletin';

    protected $table = 'modeles_bulletin';

    protected $fillable = [
        'version', 'fichier_chemin', 'fichier_nom', 'fichier_type', 'fichier_taille',
        'fond_chemin', 'rendu_chemin', 'largeur', 'hauteur', 'zones', 'statut', 'importe_par',
    ];

    protected $hidden = ['fichier_chemin', 'fond_chemin', 'rendu_chemin', 'marqueur_valide'];

    protected function casts(): array
    {
        return [
            'version' => 'integer',
            'fichier_taille' => 'integer',
            'largeur' => 'integer',
            'hauteur' => 'integer',
            'zones' => 'array',
            'valide_at' => 'datetime',
        ];
    }

    /** @return BelongsTo<Utilisateur, $this> */
    public function validePar(): BelongsTo
    {
        return $this->belongsTo(Utilisateur::class, 'valide_par');
    }
}
