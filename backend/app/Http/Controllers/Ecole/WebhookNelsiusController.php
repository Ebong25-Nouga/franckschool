<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Domaines\PaiementEnLigne\Actions\ConfirmerPaiementEnLigne;
use App\Domaines\PaiementEnLigne\ClientNelsius;
use App\Domaines\PaiementEnLigne\Modeles\PaiementEnLigne;
use App\Domaines\Structure\Modeles\ParametresEtablissement;
use App\Http\Controllers\Controller;
use App\Socle\Ecole\EcoleCourante;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Avis de Nelsius (webhook) : POST /api/v1/webhooks/nelsius/{école}.
 * Une adresse par école, signée avec le secret de CETTE école.
 *
 *  1. Signature X-Nelsius-Signature = HMAC-SHA256 du corps brut, comparée en temps constant.
 *     Fausse ou absente → 401, rien n'est fait.
 *  2. On ne croit pas le contenu de l'avis : on redemande l'état à Nelsius (GET payments/{référence}).
 *  3. Référence inconnue → 200 (Nelsius n'a pas à réessayer), rien n'est fait.
 */
class WebhookNelsiusController extends Controller
{
    public function recevoir(Request $request, string $ecole, EcoleCourante $courante, ConfirmerPaiementEnLigne $confirmer): JsonResponse
    {
        $etablissementId = Etablissement::where('slug', $ecole)->value('id') ?? throw new NotFoundHttpException;
        $courante->fixer($etablissementId);
        $parametres = ParametresEtablissement::firstOrFail();

        // Même pendant une pause (décision 099) : un paiement déjà lancé doit être enregistré.
        if (! $parametres->nelsiusConfigure()) {
            throw new NotFoundHttpException;
        }

        $attendue = hash_hmac('sha256', $request->getContent(), (string) $parametres->nelsius_secret_webhook);

        if (! hash_equals($attendue, (string) $request->header('X-Nelsius-Signature'))) {
            throw new HttpException(401, __('Signature invalide.'));
        }

        $reference = $request->input('data.reference');
        $paiement = is_string($reference) ? PaiementEnLigne::where('reference', $reference)->first() : null;

        if ($paiement !== null && ! $paiement->estTermine()) {
            $etat = (new ClientNelsius((string) $parametres->nelsius_cle_secrete))->etat($paiement->reference);
            $confirmer->executer($paiement, $etat);
        }

        return response()->json(['recu' => true]);
    }
}
