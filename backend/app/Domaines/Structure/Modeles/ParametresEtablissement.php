<?php

namespace App\Domaines\Structure\Modeles;

use App\Socle\Ecole\AppartientAUneEcole;
use Carbon\CarbonImmutable;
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
 * @property string|null $nelsius_cle_secrete Clé secrète Nelsius de l'école (chiffrée en base, lot 8a)
 * @property string|null $nelsius_secret_webhook Secret du webhook Nelsius (chiffré en base)
 * @property CarbonImmutable|null $nelsius_bloque_a Pause mise par Franck School (décision 099)
 */
class ParametresEtablissement extends Model
{
    use AppartientAUneEcole;

    protected $table = 'parametres_etablissements';

    protected $fillable = [
        'note_maximale', 'seuil_reussite', 'prefixe_matricule', 'prefixe_recu',
        'devise', 'autorisation_ouverture', 'bareme_appreciations', 'options',
    ];

    /** Jamais renvoyées par l'API, même par erreur : seul le serveur s'en sert. */
    protected $hidden = ['nelsius_cle_secrete', 'nelsius_secret_webhook'];

    protected function casts(): array
    {
        return [
            'note_maximale' => 'decimal:2',
            'seuil_reussite' => 'decimal:2',
            'bareme_appreciations' => 'array',
            'options' => 'array',
            'nelsius_cle_secrete' => 'encrypted',
            'nelsius_secret_webhook' => 'encrypted',
            'nelsius_bloque_a' => 'immutable_datetime',
        ];
    }

    /** Les deux secrets Nelsius sont enregistrés : on peut recevoir et vérifier les avis de Nelsius. */
    public function nelsiusConfigure(): bool
    {
        return filled($this->nelsius_cle_secrete) && filled($this->nelsius_secret_webhook);
    }

    /** Mis en pause par Franck School (décision 099). */
    public function paiementEnLigneBloque(): bool
    {
        return $this->nelsius_bloque_a !== null;
    }

    /**
     * Un parent peut LANCER un paiement : clés présentes et pas de pause.
     * Pendant une pause, les paiements déjà lancés sont quand même confirmés (nelsiusConfigure).
     */
    public function paiementEnLigneActif(): bool
    {
        return $this->nelsiusConfigure() && ! $this->paiementEnLigneBloque();
    }

    /**
     * Ce qu'on peut montrer de la configuration, jamais la clé :
     * test ou réel, et ses 4 derniers caractères.
     *
     * @return array{configure: bool, bloque: bool, bloque_a: string|null, mode: 'test'|'reel'|null, fin_cle: string|null}
     */
    public function resumeNelsius(): array
    {
        $cle = (string) $this->nelsius_cle_secrete;

        return [
            'configure' => $this->nelsiusConfigure(),
            'bloque' => $this->paiementEnLigneBloque(),
            'bloque_a' => $this->nelsius_bloque_a?->toIso8601String(),
            'mode' => $cle === '' ? null : (str_starts_with($cle, 'sk_live_') ? 'reel' : 'test'),
            'fin_cle' => $cle === '' ? null : substr($cle, -4),
        ];
    }
}
