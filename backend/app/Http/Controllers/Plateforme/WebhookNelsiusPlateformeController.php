<?php

namespace App\Http\Controllers\Plateforme;

use App\Domaines\Plateforme\Actions\ConfirmerAbonnementEnLigne;
use App\Domaines\Plateforme\Actions\DemarrerAbonnementEnLigne;
use App\Domaines\Plateforme\ClesNelsiusProprietaire;
use App\Domaines\Plateforme\Modeles\DemandeInscription;
use App\Domaines\Plateforme\Modeles\PaiementAbonnement;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * Avis de Nelsius pour le compte du PROPRIÉTAIRE (lot 8b) : POST /api/v1/webhooks/nelsius.
 * Mêmes règles que pour une école (lot 8a) :
 *  1. signature X-Nelsius-Signature = HMAC-SHA256 du corps brut, avec le secret du propriétaire ;
 *  2. le contenu n'est pas cru : on redemande l'état à Nelsius ;
 *  3. référence inconnue → 200, rien n'est fait.
 */
class WebhookNelsiusPlateformeController extends Controller
{
    public function recevoir(Request $request, ConfirmerAbonnementEnLigne $confirmer): JsonResponse
    {
        // Même réponse sans clé ou avec une mauvaise signature : on ne dit pas si Nelsius est configuré.
        $secret = ClesNelsiusProprietaire::secretWebhook();
        if ($secret === null || ! hash_equals(hash_hmac('sha256', $request->getContent(), $secret), (string) $request->header('X-Nelsius-Signature'))) {
            throw new HttpException(401, __('Signature invalide.'));
        }

        $reference = $request->input('data.reference');
        if (is_string($reference) && self::enAttente($reference)) {
            $confirmer->executer($reference, DemarrerAbonnementEnLigne::client()->etat($reference));
        }

        return response()->json(['recu' => true]);
    }

    private static function enAttente(string $reference): bool
    {
        return PaiementAbonnement::where('mode', 'en_ligne')->where('reference_externe', $reference)->whereIn('statut', ['en_attente', 'echoue'])->exists()
            || DemandeInscription::where('reference', $reference)->whereIn('statut', DemandeInscription::EN_ATTENTE_DE_PAIEMENT)->exists();
    }
}
