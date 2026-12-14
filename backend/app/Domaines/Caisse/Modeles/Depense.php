<?php

namespace App\Domaines\Caisse\Modeles;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Socle\Ecole\AppartientAUneEcole;
use App\Socle\Fichiers\DocumentPrive;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * Une dépense de l'école : « TRX-2026-00015 · Réparation photocopieuse ·
 * Entretien · Bureautique Services · 35 000 FCFA · facture jointe ».
 * Jamais supprimée : une erreur s'annule avec un motif (écriture inverse).
 *
 * C'est aussi un document privé : sa facture ne sort que par
 * TelechargementControle, pour qui a le droit « depenses » dans l'école.
 *
 * @property int $id
 * @property int $etablissement_id
 * @property int $transaction_id
 * @property int $categorie_depense_id
 * @property string $libelle
 * @property string $beneficiaire
 * @property string $justificatif_chemin
 * @property string $justificatif_nom
 * @property int $justificatif_taille
 * @property Carbon|null $annulee_le
 * @property int|null $annulee_par
 * @property string|null $motif_annulation
 * @property int|null $transaction_annulation_id
 * @property Carbon $created_at
 * @property-read Transaction $transaction
 * @property-read CategorieDepense $categorie
 * @property-read Utilisateur|null $annuleePar
 */
class Depense extends Model implements DocumentPrive
{
    use AppartientAUneEcole;

    public const TAILLE_MAX_KO = 5120;

    /** Dossier des factures dans le dossier privé de l'école. */
    public const CATEGORIE_FICHIERS = 'depenses';

    protected $table = 'depenses';

    protected $fillable = ['transaction_id', 'categorie_depense_id', 'libelle', 'beneficiaire', 'justificatif_chemin', 'justificatif_nom', 'justificatif_taille'];

    protected function casts(): array
    {
        return [
            'transaction_id' => 'integer', 'categorie_depense_id' => 'integer', 'justificatif_taille' => 'integer',
            'annulee_le' => 'datetime', 'annulee_par' => 'integer', 'transaction_annulation_id' => 'integer',
        ];
    }

    public function estAnnulee(): bool
    {
        return $this->annulee_le !== null;
    }

    /** @return BelongsTo<Transaction, $this> */
    public function transaction(): BelongsTo
    {
        return $this->belongsTo(Transaction::class);
    }

    /** @return BelongsTo<CategorieDepense, $this> */
    public function categorie(): BelongsTo
    {
        return $this->belongsTo(CategorieDepense::class, 'categorie_depense_id');
    }

    /** @return BelongsTo<Utilisateur, $this> */
    public function annuleePar(): BelongsTo
    {
        return $this->belongsTo(Utilisateur::class, 'annulee_par')->withTrashed();
    }

    public function etablissementId(): int
    {
        return $this->etablissement_id;
    }

    public function cheminFichier(): string
    {
        return $this->justificatif_chemin;
    }

    public function nomTelechargement(): string
    {
        return $this->justificatif_nom;
    }

    public function peutEtreTelechargePar(Utilisateur $utilisateur): bool
    {
        return $utilisateur->aLaPermission('depenses', $this->etablissement_id);
    }
}
