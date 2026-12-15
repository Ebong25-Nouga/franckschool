<?php

namespace App\Domaines\Acces\Modeles;

use App\Domaines\Etablissement\Modeles\Etablissement;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

/**
 * Lien d'activation d'un compte administrateur (décisions 091 et lot 7b) :
 * l'administrateur ouvre le lien et choisit lui-même son mot de passe.
 * Valable 72 heures, une seule fois. On ne garde que l'empreinte (sha256)
 * du jeton : même en lisant la base, on ne peut pas refaire le lien.
 * Un nouveau lien rend les anciens inutilisables.
 *
 * @property int $id
 * @property int $utilisateur_id
 * @property int $etablissement_id
 * @property string $jeton_hash
 * @property Carbon $expire_le
 * @property Carbon|null $utilise_le
 * @property Carbon|null $annule_le
 */
class LienActivation extends Model
{
    public const DUREE_HEURES = 72;

    protected $table = 'liens_activation';

    protected $fillable = ['utilisateur_id', 'etablissement_id', 'jeton_hash', 'expire_le', 'utilise_le', 'annule_le', 'cree_par'];

    protected $hidden = ['jeton_hash'];

    protected function casts(): array
    {
        return [
            'utilisateur_id' => 'integer',
            'etablissement_id' => 'integer',
            'expire_le' => 'datetime',
            'utilise_le' => 'datetime',
            'annule_le' => 'datetime',
        ];
    }

    /**
     * Annule les liens encore ouverts de ce compte et en crée un nouveau.
     * Renvoie le jeton en clair : il n'est montré qu'une fois, jamais gardé.
     */
    public static function donner(Utilisateur $compte, ?Utilisateur $auteur): string
    {
        self::annulerPour($compte);

        $jeton = Str::random(48);
        self::create([
            'utilisateur_id' => $compte->id,
            'etablissement_id' => $compte->etablissement_id,
            'jeton_hash' => self::empreinte($jeton),
            'expire_le' => now()->addHours(self::DUREE_HEURES),
            'cree_par' => $auteur?->id,
        ]);

        return $jeton;
    }

    public static function annulerPour(Utilisateur $compte): void
    {
        self::where('utilisateur_id', $compte->id)->ouverts()->update(['annule_le' => now()]);
    }

    /** Le lien encore utilisable pour ce jeton, ou null (inconnu, expiré, déjà utilisé, annulé). */
    public static function valable(string $jeton): ?self
    {
        return self::where('jeton_hash', self::empreinte($jeton))
            ->ouverts()
            ->where('expire_le', '>', now())
            ->first();
    }

    public static function empreinte(string $jeton): string
    {
        return hash('sha256', $jeton);
    }

    /** @param  Builder<self>  $requete */
    public function scopeOuverts(Builder $requete): void
    {
        $requete->whereNull('utilise_le')->whereNull('annule_le');
    }

    /** @return BelongsTo<Utilisateur, $this> */
    public function utilisateur(): BelongsTo
    {
        return $this->belongsTo(Utilisateur::class);
    }

    /** @return BelongsTo<Etablissement, $this> */
    public function etablissement(): BelongsTo
    {
        return $this->belongsTo(Etablissement::class);
    }
}
