<?php

namespace App\Socle\Http;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

/**
 * Toute adresse /api/... répond en JSON, même si l'application oublie de le
 * demander : jamais de page HTML ni de redirection après une erreur de saisie.
 */
final class ForcerReponseJson
{
    public function handle(Request $request, Closure $next): Response
    {
        $request->headers->set('Accept', 'application/json');

        return $next($request);
    }
}
