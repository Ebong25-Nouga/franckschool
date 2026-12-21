<?php

namespace App\Socle\Http;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Lot 10 : le serveur répond dans la langue de l'écran. React envoie l'en-tête
 * « X-Langue: fr » ou « X-Langue: en ». Sans cet en-tête (ou avec une autre valeur) :
 * français. La langue du navigateur (Accept-Language) n'est pas utilisée : seul le
 * bouton « FR | EN » décide.
 */
class ChoisirLangue
{
    public const LANGUES = ['fr', 'en'];

    public function handle(Request $request, Closure $next): Response
    {
        $langue = $request->header('X-Langue');
        app()->setLocale(in_array($langue, self::LANGUES, true) ? $langue : self::LANGUES[0]);

        return $next($request);
    }
}
