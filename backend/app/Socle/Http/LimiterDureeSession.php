<?php

namespace App\Socle\Http;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpFoundation\Response;

/**
 * Durée d'une connexion (lot 9a, décision 101) : fermée après un temps sans
 * activité, et dans tous les cas après une durée maximale.
 *
 *   Super Admin : 30 minutes sans activité, 8 heures au plus
 *   Personnel   : 2 heures sans activité, 12 heures au plus
 *   Parents     : 30 jours sans activité, 90 jours au plus
 *
 * La session est simplement fermée ; la route protégée répond ensuite 401
 * (« Votre session a pris fin »). Une route publique (connexion) continue.
 * Sans « connecte_le » (ancienne session ou tests), rien n'est vérifié.
 */
class LimiterDureeSession
{
    /** espace => [minutes sans activité, minutes au plus] */
    private const DUREES = [
        'super' => [30, 8 * 60],
        'parent' => [30 * 24 * 60, 90 * 24 * 60],
    ];

    private const PERSONNEL = [2 * 60, 12 * 60];

    public function handle(Request $request, Closure $next): Response
    {
        if ($request->hasSession() && $request->session()->has('connecte_le')) {
            $session = $request->session();
            [$inactif, $maximum] = self::DUREES[$session->get('espace')] ?? self::PERSONNEL;
            $maintenant = now()->getTimestamp();

            if ($maintenant - (int) $session->get('derniere_activite') > $inactif * 60
                || $maintenant - (int) $session->get('connecte_le') > $maximum * 60) {
                Auth::guard('web')->logout();
                Auth::forgetGuards(); // aucun garde (sanctum) ne garde l'ancien compte en mémoire
                $session->invalidate();
                $session->regenerateToken();
            } else {
                $session->put('derniere_activite', $maintenant);
            }
        }

        return $next($request);
    }
}
