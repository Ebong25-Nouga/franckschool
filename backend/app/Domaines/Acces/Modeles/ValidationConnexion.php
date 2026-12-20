<?php

namespace App\Domaines\Acces\Modeles;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * « Est-ce bien vous ? » (lot 9a, décision 101) : après le bon mot de passe du
 * Super Admin, un e-mail part avec un lien. Sur la page du lien, il choisit le
 * nombre affiché sur l'écran qui attend. Valable 10 minutes, une seule fois.
 * On ne garde que l'empreinte (sha256) du lien.
 *
 * @property int $id
 * @property int $utilisateur_id
 * @property int $nombre
 * @property list<int> $choix
 * @property string $ip
 * @property string|null $appareil
 * @property string $statut
 * @property Carbon $expire_le
 * @property Carbon $created_at
 */
class ValidationConnexion extends Model
{
    public const DUREE_MINUTES = 10;

    protected $table = 'validations_connexion';

    protected $fillable = ['utilisateur_id', 'jeton', 'nombre', 'choix', 'ip', 'appareil', 'statut', 'expire_le'];

    protected $hidden = ['jeton'];

    protected function casts(): array
    {
        return [
            'utilisateur_id' => 'integer',
            'nombre' => 'integer',
            'choix' => 'array',
            'expire_le' => 'datetime',
        ];
    }

    /**
     * Annule les demandes encore ouvertes de ce compte et en crée une nouvelle.
     *
     * @return array{0: self, 1: string} la demande et le lien en clair (montré une fois, jamais gardé)
     */
    public static function demander(Utilisateur $compte, string $ip, ?string $appareil): array
    {
        // Verrou sur le compte : deux envois en même temps ne laissent jamais deux liens valables.
        return DB::transaction(function () use ($compte, $ip, $appareil) {
            Utilisateur::whereKey($compte->id)->lockForUpdate()->first();

            return self::creer($compte, $ip, $appareil);
        });
    }

    /** @return array{0: self, 1: string} */
    private static function creer(Utilisateur $compte, string $ip, ?string $appareil): array
    {
        self::where('utilisateur_id', $compte->id)->where('statut', 'en_attente')->update(['statut' => 'annulee']);

        $jeton = Str::random(48);
        $nombre = random_int(10, 99);
        $choix = [$nombre];
        while (count($choix) < 3) {
            $leurre = random_int(10, 99);
            if (! in_array($leurre, $choix, true)) {
                $choix[] = $leurre;
            }
        }
        shuffle($choix);

        $demande = self::create([
            'utilisateur_id' => $compte->id,
            'jeton' => self::empreinte($jeton),
            'nombre' => $nombre,
            'choix' => $choix,
            'ip' => $ip,
            'appareil' => $appareil,
            'expire_le' => now()->addMinutes(self::DUREE_MINUTES),
        ]);

        return [$demande, $jeton];
    }

    public static function empreinte(string $jeton): string
    {
        return hash('sha256', $jeton);
    }

    public function ouverte(): bool
    {
        return $this->statut === 'en_attente' && $this->expire_le->isFuture();
    }

    /** @return BelongsTo<Utilisateur, $this> */
    public function utilisateur(): BelongsTo
    {
        return $this->belongsTo(Utilisateur::class);
    }
}
