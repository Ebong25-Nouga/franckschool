<?php

namespace App\Domaines\Acces\Modeles;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;

/**
 * Code à 6 chiffres envoyé par e-mail au personnel d'une école (lot 9b, décision 102),
 * quand son compte a eu 5 essais ratés : le bon mot de passe ne suffit plus, il faut
 * aussi ce code. Valable 10 minutes, 5 essais, une seule fois. Seule l'empreinte est
 * gardée. Un nouveau code rend les anciens inutilisables.
 *
 * @property int $id
 * @property int $utilisateur_id
 * @property string $code_hash
 * @property int $essais
 * @property Carbon $expire_le
 * @property Carbon|null $utilise_le
 * @property Carbon|null $annule_le
 */
class CodeConnexion extends Model
{
    public const DUREE_MINUTES = 10;

    public const ESSAIS_MAX = 5;

    protected $table = 'codes_connexion';

    protected $fillable = ['utilisateur_id', 'code_hash', 'essais', 'ip', 'expire_le', 'utilise_le', 'annule_le'];

    protected $hidden = ['code_hash'];

    protected function casts(): array
    {
        return [
            'utilisateur_id' => 'integer',
            'essais' => 'integer',
            'expire_le' => 'datetime',
            'utilise_le' => 'datetime',
            'annule_le' => 'datetime',
        ];
    }

    /** Annule les codes encore ouverts du compte et en crée un ; renvoie le code en clair (pour l'e-mail). */
    public static function donner(Utilisateur $compte, string $ip): string
    {
        $code = str_pad((string) random_int(0, 999999), 6, '0', STR_PAD_LEFT);

        DB::transaction(function () use ($compte, $ip, $code) {
            self::where('utilisateur_id', $compte->id)->whereNull('utilise_le')->whereNull('annule_le')->update(['annule_le' => now()]);
            self::create([
                'utilisateur_id' => $compte->id,
                'code_hash' => Hash::make($code),
                'ip' => $ip,
                'expire_le' => now()->addMinutes(self::DUREE_MINUTES),
            ]);
        });

        return $code;
    }

    /**
     * « bon », « faux », « epuise » (5 essais faux : le code ne marche plus) ou
     * « absent » (aucun code ouvert, ou plus de 10 minutes).
     */
    public static function verifier(Utilisateur $compte, string $code): string
    {
        return DB::transaction(function () use ($compte, $code) {
            // Verrou : deux envois au même moment ne comptent pas deux essais pour un.
            $ouvert = self::where('utilisateur_id', $compte->id)->whereNull('utilise_le')->whereNull('annule_le')
                ->latest('id')->lockForUpdate()->first();

            if ($ouvert === null || $ouvert->expire_le->isPast()) {
                return 'absent';
            }

            if (Hash::check($code, $ouvert->code_hash)) {
                $ouvert->update(['utilise_le' => now()]);

                return 'bon';
            }

            $essais = $ouvert->essais + 1;
            $ouvert->update(['essais' => $essais] + ($essais >= self::ESSAIS_MAX ? ['annule_le' => now()] : []));

            return $essais >= self::ESSAIS_MAX ? 'epuise' : 'faux';
        });
    }
}
