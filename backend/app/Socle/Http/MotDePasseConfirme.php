<?php

namespace App\Socle\Http;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Action grave (lot 9d, décision 104) : changer les clés Nelsius, suspendre un compte,
 * recréer les codes de secours. Le mot de passe doit avoir été retapé il y a moins de
 * 10 minutes (POST /compte/confirmer). Sinon : 423, et l'écran ouvre la petite fenêtre
 * « Confirmez votre mot de passe » puis recommence l'action.
 *
 * Exemple : un écran de la direction resté ouvert ne permet pas à un passant de changer
 * le compte qui reçoit l'argent des familles.
 */
class MotDePasseConfirme
{
    public const CLE = 'mdp_confirme_le';

    public const DUREE_SECONDES = 600;

    public function handle(Request $request, Closure $next): Response
    {
        $confirme = $request->hasSession() ? (int) $request->session()->get(self::CLE, 0) : 0;

        if (now()->getTimestamp() - $confirme > self::DUREE_SECONDES) {
            return response()->json([
                'message' => __('Pour cette action, confirmez d\'abord votre mot de passe.'),
                'confirmation_requise' => true,
            ], 423);
        }

        return $next($request);
    }
}
