<?php

namespace App\Domaines\Caisse\Modeles;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Socle\Ecole\AppartientAUneEcole;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * Une clôture de caisse (décision 088) : le soir, on compte les billets.
 * « Fond 50 000 + entrées espèces 120 000 − sorties espèces 15 000 =
 * attendu 155 000 ; compté 154 000 → écart −1 000 (explication obligatoire) ».
 * Couvre les transactions dont le numéro interne est entre
 * depuis_transaction_id (exclu) et jusqu_a_transaction_id (inclus).
 *
 * @property int $id
 * @property int $etablissement_id
 * @property int $depuis_transaction_id
 * @property int $jusqu_a_transaction_id
 * @property int $nombre_operations
 * @property int $fond_caisse
 * @property int $entrees_especes
 * @property int $sorties_especes
 * @property int $attendu_especes
 * @property int $compte_especes
 * @property int $ecart
 * @property int $net_electronique
 * @property array<string, int> $billetage
 * @property string|null $explication
 * @property int $cloturee_par
 * @property int|null $controle_par
 * @property Carbon|null $controle_le
 * @property string|null $commentaire_controle
 * @property Carbon $created_at
 * @property-read Utilisateur $auteur
 * @property-read Utilisateur|null $controleur
 */
class ClotureCaisse extends Model
{
    use AppartientAUneEcole;

    /** Billets et pièces du franc CFA (BEAC) que l'on compte. */
    public const COUPURES = [10000, 5000, 2000, 1000, 500, 100, 50, 25, 10, 5];

    protected $table = 'clotures_caisse';

    protected $fillable = [
        'depuis_transaction_id', 'jusqu_a_transaction_id', 'nombre_operations', 'fond_caisse', 'entrees_especes',
        'sorties_especes', 'attendu_especes', 'compte_especes', 'ecart', 'net_electronique', 'billetage', 'explication',
    ];

    protected function casts(): array
    {
        return [
            'depuis_transaction_id' => 'integer', 'jusqu_a_transaction_id' => 'integer', 'nombre_operations' => 'integer',
            'fond_caisse' => 'integer', 'entrees_especes' => 'integer', 'sorties_especes' => 'integer',
            'attendu_especes' => 'integer', 'compte_especes' => 'integer', 'ecart' => 'integer', 'net_electronique' => 'integer',
            'billetage' => 'array', 'cloturee_par' => 'integer', 'controle_par' => 'integer', 'controle_le' => 'datetime',
        ];
    }

    /** @return BelongsTo<Utilisateur, $this> */
    public function auteur(): BelongsTo
    {
        return $this->belongsTo(Utilisateur::class, 'cloturee_par');
    }

    /** @return BelongsTo<Utilisateur, $this> */
    public function controleur(): BelongsTo
    {
        return $this->belongsTo(Utilisateur::class, 'controle_par');
    }
}
