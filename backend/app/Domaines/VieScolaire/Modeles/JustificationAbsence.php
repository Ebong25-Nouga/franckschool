<?php

namespace App\Domaines\VieScolaire\Modeles;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Eleves\Modeles\Tuteur;
use App\Socle\Ecole\AppartientAUneEcole;
use App\Socle\Fichiers\DocumentPrive;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * Une justification envoyée par un parent (audit § 4.16, B40) :
 * « Maladie · certificat.pdf · en attente ».
 * La secrétaire l'accepte (l'absence devient justifiée) ou la refuse avec un
 * motif. Une seule en attente par absence ; les refusées restent en historique.
 *
 * @property int $id
 * @property int $etablissement_id
 * @property int $absence_id
 * @property int $tuteur_id
 * @property string $motif
 * @property string|null $message
 * @property string|null $piece_jointe_chemin
 * @property string|null $piece_jointe_nom
 * @property int|null $piece_jointe_taille
 * @property string $statut en_attente, acceptee ou refusee
 * @property int|null $traitee_par
 * @property Carbon|null $traitee_le
 * @property string|null $motif_refus
 * @property-read AbsenceRetard $absence
 * @property-read Tuteur $tuteur
 */
class JustificationAbsence extends Model implements DocumentPrive
{
    use AppartientAUneEcole;

    public const MOTIFS = ['maladie', 'rendez_vous_medical', 'raison_familiale', 'transport', 'autre'];

    public const STATUTS = ['en_attente', 'acceptee', 'refusee'];

    /** Pièce jointe : 5 Mo au plus, image ou PDF (types vérifiés sur le contenu). */
    public const TAILLE_MAX_KO = 5120;

    public const TYPES_PIECE = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp', 'application/pdf' => 'pdf'];

    protected $table = 'justifications_absences';

    protected $fillable = ['absence_id', 'tuteur_id', 'motif', 'message'];

    /** @var array<string, mixed> même valeur que le DEFAULT de la table */
    protected $attributes = ['statut' => 'en_attente'];

    protected $hidden = ['piece_jointe_chemin', 'en_attente_pour'];

    protected function casts(): array
    {
        return [
            'absence_id' => 'integer', 'tuteur_id' => 'integer', 'piece_jointe_taille' => 'integer',
            'traitee_par' => 'integer', 'traitee_le' => 'datetime',
        ];
    }

    /** @return BelongsTo<AbsenceRetard, $this> */
    public function absence(): BelongsTo
    {
        return $this->belongsTo(AbsenceRetard::class, 'absence_id')->withTrashed();
    }

    /** @return BelongsTo<Tuteur, $this> */
    public function tuteur(): BelongsTo
    {
        return $this->belongsTo(Tuteur::class);
    }

    public function etablissementId(): int
    {
        return $this->etablissement_id;
    }

    /** Sans pièce jointe : chemin vide, refusé par TelechargementControle (404). */
    public function cheminFichier(): string
    {
        return (string) $this->piece_jointe_chemin;
    }

    public function nomTelechargement(): string
    {
        return $this->piece_jointe_nom ?? 'justificatif';
    }

    /**
     * La secrétaire qui gère les absences, ou le parent qui l'a envoyée,
     * tant que son lien avec l'élève ouvre l'espace parent.
     */
    public function peutEtreTelechargePar(Utilisateur $utilisateur): bool
    {
        if ($utilisateur->aLaPermission('absences', $this->etablissement_id)) {
            return true;
        }

        if ($this->tuteur === null || $this->tuteur->utilisateur_id !== $utilisateur->id) {
            return false;
        }

        $eleveId = $this->absence?->inscription?->eleve_id;

        return $eleveId !== null && $this->tuteur->eleves()
            ->where('eleves.id', $eleveId)->wherePivot('acces_espace_parent', true)->exists();
    }
}
