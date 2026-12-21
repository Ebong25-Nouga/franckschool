<?php

namespace App\Socle\Http;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * En-têtes de sécurité sur toutes les réponses (lot 11, étape 2).
 * Exemple : un site pirate ne peut pas afficher FRANCK SCHOOL dans un cadre
 * invisible pour faire cliquer un parent (clickjacking).
 */
class EnTetesSecurite
{
    private const EN_TETES = [
        'X-Content-Type-Options' => 'nosniff',
        'X-Frame-Options' => 'DENY',
        'Referrer-Policy' => 'no-referrer',
        'Permissions-Policy' => 'camera=(), microphone=(), geolocation=()',
    ];

    public function handle(Request $request, Closure $next): Response
    {
        $reponse = $next($request);

        foreach (self::EN_TETES as $nom => $valeur) {
            if (! $reponse->headers->has($nom)) {
                $reponse->headers->set($nom, $valeur);
            }
        }

        // Seulement en HTTPS : forcer HTTPS sur un site local en HTTP le casserait.
        if ($request->isSecure()) {
            $reponse->headers->set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
        }

        return $reponse;
    }
}
