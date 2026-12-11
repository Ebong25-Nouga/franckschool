<?php

namespace App\Domaines\Evaluations\Modeles;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Socle\Ecole\AppartientAUneEcole;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;
use LogicException;

/**
 * Une note changée après la première soumission du relevé (audit § 3.5) :
 * « NGONO Marie · Devoir 1 · 8 → 12 · M. KAMGA · 02/10 · motif ».
 * Ancien ou nouveau statut vide = pas de note (création ou effacement).
 *
 * Ajout seul : une ligne n'est jamais modifiée ni supprimée.
 *
 * @property int $id
 * @property int $etablissement_id
 * @property int $evaluation_id
 * @property int $inscription_id
 * @property string|null $ancienne_valeur
 * @property string|null $nouvelle_valeur
 * @property string|null $ancien_statut
 * @property string|null $nouveau_statut
 * @property string|null $motif
 * @property int|null $modifie_par
 * @property Carbon $created_at
 * @property-read Evaluation $evaluation
 * @property-read Inscription $inscription
 * @property-read Utilisateur|null $auteur
 */
class HistoriqueNote extends Model
{
    use AppartientAUneEcole;

    public const UPDATED_AT = null;

    protected $table = 'historique_notes';

    protected $fillable = [
        'evaluation_id', 'inscription_id', 'ancienne_valeur', 'nouvelle_valeur',
        'ancien_statut', 'nouveau_statut', 'motif', 'modifie_par',
    ];

    protected function casts(): array
    {
        return [
            'evaluation_id' => 'integer', 'inscription_id' => 'integer', 'modifie_par' => 'integer',
            'ancienne_valeur' => 'decimal:2', 'nouvelle_valeur' => 'decimal:2', 'created_at' => 'datetime',
        ];
    }

    protected static function booted(): void
    {
        static::updating(fn () => throw new LogicException("L'historique des notes ne se modifie pas."));
        static::deleting(fn () => throw new LogicException("L'historique des notes ne se supprime pas."));
    }

    /** @return BelongsTo<Evaluation, $this> */
    public function evaluation(): BelongsTo
    {
        return $this->belongsTo(Evaluation::class);
    }

    /** @return BelongsTo<Inscription, $this> */
    public function inscription(): BelongsTo
    {
        return $this->belongsTo(Inscription::class);
    }

    /** @return BelongsTo<Utilisateur, $this> */
    public function auteur(): BelongsTo
    {
        return $this->belongsTo(Utilisateur::class, 'modifie_par');
    }
}
