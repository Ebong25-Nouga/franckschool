<?php

namespace App\Domaines\Bulletins\Modeles;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Eleves\Modeles\Eleve;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\Structure\Modeles\Classe;
use App\Domaines\Structure\Modeles\PeriodeScolaire;
use App\Socle\Ecole\AppartientAUneEcole;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;

/**
 * Bulletin d'un élève pour un trimestre (lot 4c, décisions 033 et 082).
 *
 * Exemple : NGONO Marie, 4e A, 1er trimestre, version 1 : moyenne 12,63, 2e sur 3.
 * « brouillon » à la préparation, « publie » à la publication (chiffres figés,
 * visible du parent), « remplace » quand une version plus récente est publiée.
 *
 * @property int $id
 * @property int $etablissement_id
 * @property int $inscription_id
 * @property int $periode_id
 * @property int $classe_id
 * @property int $version
 * @property string $statut
 * @property string $moyenne_generale
 * @property int $rang
 * @property bool $ex_aequo
 * @property int $effectif_classe
 * @property string $moyenne_classe
 * @property string $moyenne_premier
 * @property string $moyenne_dernier
 * @property string $taux_reussite
 * @property string $total_coefficients
 * @property string|null $moyenne_annuelle
 * @property int|null $rang_annuel
 * @property list<float|null>|null $moyennes_trimestres
 * @property int|null $modele_bulletin_id
 * @property string $appreciation
 * @property int|null $appreciation_par
 * @property string|null $decision
 * @property string $empreinte_calcul
 * @property int|null $genere_par
 * @property int|null $publie_par
 * @property Carbon|null $publie_at
 * @property int|null $remplace_par_id
 * @property Carbon $created_at
 * @property-read Inscription $inscription
 * @property-read Classe $classe
 * @property-read PeriodeScolaire $periode
 * @property-read Collection<int, BulletinLigne> $lignes
 */
class Bulletin extends Model
{
    use AppartientAUneEcole;

    public const BROUILLON = 'brouillon';

    public const PUBLIE = 'publie';

    public const REMPLACE = 'remplace';

    public const APPRECIATION_MAX = 255;

    /** Décision du conseil de classe telle qu'elle s'imprime sur le bulletin. */
    public const LIBELLES_DECISION = [
        'admis' => 'Admis(e) en classe supérieure',
        'redouble' => 'Redouble',
        'exclu' => 'Exclu(e)',
    ];

    protected $table = 'bulletins';

    protected $fillable = [
        'inscription_id', 'periode_id', 'classe_id', 'version', 'statut',
        'moyenne_generale', 'rang', 'ex_aequo', 'effectif_classe', 'moyenne_classe',
        'moyenne_premier', 'moyenne_dernier', 'taux_reussite', 'total_coefficients',
        'moyenne_annuelle', 'rang_annuel', 'moyennes_trimestres', 'decision',
        'modele_bulletin_id', 'appreciation', 'empreinte_calcul', 'genere_par',
    ];

    protected $hidden = ['fichier_chemin', 'empreinte_sha256', 'fichier_chemin_en', 'empreinte_sha256_en', 'empreinte_calcul', 'marqueur_brouillon', 'marqueur_publie'];

    protected function casts(): array
    {
        return [
            'version' => 'integer',
            'rang' => 'integer',
            'ex_aequo' => 'boolean',
            'effectif_classe' => 'integer',
            'rang_annuel' => 'integer',
            'moyennes_trimestres' => 'array',
            'publie_at' => 'datetime',
        ];
    }

    /** Appréciation proposée selon la moyenne ; le professeur principal peut la changer. */
    public static function appreciationPour(float $moyenne): string
    {
        return match (true) {
            $moyenne >= 14 => 'Bon trimestre. Continuez ainsi.',
            $moyenne >= 10 => 'Trimestre satisfaisant ; des efforts restent à faire.',
            default => 'Trimestre insuffisant ; le travail doit être intensifié.',
        };
    }

    /**
     * Le parent voit ce bulletin : publié, et l'élève est son enfant avec
     * l'accès à l'espace parent. Exemple : Mme NGONO pour Marie, pas pour Luc.
     */
    public function estVisibleParLeParent(Utilisateur $utilisateur): bool
    {
        return $this->statut === self::PUBLIE && self::estParentDe($utilisateur, $this->inscription->eleve);
    }

    /** Parent de cet élève, avec l'accès à l'espace parent (sinon : 404 partout). */
    public static function estParentDe(Utilisateur $utilisateur, Eleve $eleve): bool
    {
        return $eleve->tuteurs()->where('tuteurs.utilisateur_id', $utilisateur->id)
            ->wherePivot('acces_espace_parent', true)->exists();
    }

    /** @return BelongsTo<Inscription, $this> */
    public function inscription(): BelongsTo
    {
        return $this->belongsTo(Inscription::class);
    }

    /** @return BelongsTo<Classe, $this> */
    public function classe(): BelongsTo
    {
        return $this->belongsTo(Classe::class)->withTrashed();
    }

    /** @return BelongsTo<PeriodeScolaire, $this> */
    public function periode(): BelongsTo
    {
        return $this->belongsTo(PeriodeScolaire::class, 'periode_id');
    }

    /** @return BelongsTo<Utilisateur, $this> */
    public function appreciationPar(): BelongsTo
    {
        return $this->belongsTo(Utilisateur::class, 'appreciation_par');
    }

    /** @return HasMany<BulletinLigne, $this> */
    public function lignes(): HasMany
    {
        return $this->hasMany(BulletinLigne::class)->orderBy('ordre');
    }
}
