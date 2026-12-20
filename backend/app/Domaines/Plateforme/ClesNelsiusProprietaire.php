<?php

namespace App\Domaines\Plateforme;

use App\Domaines\Plateforme\Modeles\ConfigurationPlateforme;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Support\Facades\Log;

/**
 * Les clés Nelsius du propriétaire de Franck School (lot 8b, décision 100) : les écoles
 * paient leur abonnement sur CE compte. Collées dans Plateforme > Paramètres.
 * Rangées chiffrées dans configurations_plateforme, jamais renvoyées à l'écran
 * (seulement « clé de test / clé réelle » et les 4 derniers caractères).
 */
final class ClesNelsiusProprietaire
{
    private const CLE = 'nelsius.cle_secrete';

    private const SECRET = 'nelsius.secret_webhook';

    public static function cleSecrete(): ?string
    {
        return self::lire(self::CLE);
    }

    public static function secretWebhook(): ?string
    {
        return self::lire(self::SECRET);
    }

    public static function configure(): bool
    {
        return self::cleSecrete() !== null && self::secretWebhook() !== null;
    }

    public static function enregistrer(string $cle, string $secret, int $auteurId): void
    {
        foreach ([self::CLE => [$cle, 'Clé secrète Nelsius du propriétaire'], self::SECRET => [$secret, 'Secret du webhook Nelsius du propriétaire']] as $nom => [$valeur, $description]) {
            ConfigurationPlateforme::updateOrCreate(['cle' => $nom], [
                'valeur' => Crypt::encryptString($valeur), 'rubrique' => 'nelsius', 'type' => 'texte',
                'sensible' => true, 'description' => $description, 'modifie_par' => $auteurId,
            ]);
        }
    }

    /** Désactiver : les deux lignes sont vidées (les paiements déjà payés restent). */
    public static function retirer(): void
    {
        ConfigurationPlateforme::whereIn('cle', [self::CLE, self::SECRET])->delete();
    }

    /** @return array{actif: bool, mode: ?string, fin_cle: ?string} */
    public static function resume(): array
    {
        $cle = self::cleSecrete();

        return [
            'actif' => self::configure(),
            'mode' => $cle === null ? null : (str_starts_with($cle, 'sk_live_') ? 'reel' : 'test'),
            'fin_cle' => $cle === null ? null : substr($cle, -4),
        ];
    }

    private static function lire(string $nom): ?string
    {
        $chiffre = ConfigurationPlateforme::where('cle', $nom)->value('valeur');
        if (! is_string($chiffre) || $chiffre === '') {
            return null;
        }

        try {
            return Crypt::decryptString($chiffre);
        } catch (DecryptException) {
            // APP_KEY changée : la clé est illisible, le propriétaire doit la recoller.
            Log::warning('Clé Nelsius du propriétaire illisible : à recoller dans Paramètres.');

            return null;
        }
    }
}
