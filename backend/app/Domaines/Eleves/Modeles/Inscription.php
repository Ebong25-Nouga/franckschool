<?php

namespace App\Domaines\Eleves\Modeles;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Domaines\Structure\Modeles\Classe;
use App\Socle\Ecole\AppartientAUneEcole;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;

/**
 * L'inscription d'un élève pour une année (audit § 4.3, décision 071) :
 * « NGONO Marie · 2026-2027 · 4e A · ancienne élève ».
 * Une seule par élève et par année ; elle n'est jamais effacée, son statut
 * change (départ, fin d'année : étape 2c).
 *
 * @property int $id
 * @property int $etablissement_id
 * @property int $eleve_id
 * @property int $annee_scolaire_id
 * @property int $classe_id
 * @property string $statut_eleve nouveau, ancien ou redoublant
 * @property string $statut
 * @property Carbon $date_inscription
 * @property Carbon|null $date_sortie
 * @property string|null $motif_sortie
 * @property string|null $decision_fin_annee
 * @property int|null $inscrit_par
 * @property int|null $sortie_par qui a enregistré le départ (décision 072)
 * @property-read Eleve $eleve
 * @property-read Classe $classe
 * @property-read AnneeScolaire $annee
 * @property-read Utilisateur|null $auteur
 */
class Inscription extends Model
{
    use AppartientAUneEcole;

    public const STATUTS_ELEVE = ['nouveau', 'ancien', 'redoublant'];

    public const STATUTS = ['en_attente', 'active', 'transferee', 'abandon', 'exclue', 'terminee'];

    /** Statuts qui occupent une place dans la classe (effectif). */
    public const STATUTS_EN_COURS = ['en_attente', 'active'];

    public const DECISIONS = ['admis', 'redouble', 'exclu'];

    /** Départs en cours d'année, et le statut que prend alors l'élève (décision 072). */
    public const DEPARTS = ['transferee' => 'transfere', 'abandon' => 'ancien', 'exclue' => 'exclu'];

    /** Mots montrés à l'école pour chaque statut. */
    public const LIBELLES_STATUT = [
        'en_attente' => 'en attente', 'active' => 'en cours', 'transferee' => 'transféré(e)',
        'abandon' => 'abandon', 'exclue' => 'exclu(e)', 'terminee' => 'année terminée',
    ];

    protected $table = 'inscriptions';

    protected $fillable = ['eleve_id', 'annee_scolaire_id', 'classe_id', 'statut_eleve', 'statut', 'date_inscription'];

    protected function casts(): array
    {
        return [
            'eleve_id' => 'integer',
            'annee_scolaire_id' => 'integer',
            'classe_id' => 'integer',
            'inscrit_par' => 'integer',
            'date_inscription' => 'date:Y-m-d',
            'date_sortie' => 'date:Y-m-d',
        ];
    }

    /** @return BelongsTo<Eleve, $this> */
    public function eleve(): BelongsTo
    {
        return $this->belongsTo(Eleve::class);
    }

    /** @return BelongsTo<Classe, $this> */
    public function classe(): BelongsTo
    {
        return $this->belongsTo(Classe::class)->withTrashed();
    }

    /** @return BelongsTo<AnneeScolaire, $this> */
    public function annee(): BelongsTo
    {
        return $this->belongsTo(AnneeScolaire::class, 'annee_scolaire_id');
    }

    /** @return BelongsTo<Utilisateur, $this> */
    public function auteur(): BelongsTo
    {
        return $this->belongsTo(Utilisateur::class, 'inscrit_par')->withTrashed();
    }

    /** @return HasMany<ChangementClasse, $this> */
    public function changements(): HasMany
    {
        return $this->hasMany(ChangementClasse::class)->orderBy('date_effet')->orderBy('id');
    }

    public function estEnCours(): bool
    {
        return in_array($this->statut, self::STATUTS_EN_COURS, true);
    }

    /**
     * Inscriptions qui occupent une place : en attente ou active.
     *
     * @param  Builder<Inscription>  $requete
     */
    public function scopeEnCours(Builder $requete): void
    {
        $requete->whereIn('statut', self::STATUTS_EN_COURS);
    }
}
