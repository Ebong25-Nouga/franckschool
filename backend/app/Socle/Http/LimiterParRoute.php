<?php

namespace App\Socle\Http;

use Illuminate\Routing\Middleware\ThrottleRequests;

/**
 * `throttle:N,M` avec un compteur par adresse (décision 098).
 *
 * Laravel garde UN seul compteur par personne pour toutes les adresses limitées :
 * un parent qui consulte 30 pages ne pouvait plus télécharger son reçu
 * (limite 30) ni lancer un paiement en ligne (limite 10). Ici, chaque adresse
 * (méthode + chemin) a son propre compteur, comme le chiffre écrit sur la route.
 */
final class LimiterParRoute extends ThrottleRequests
{
    protected function resolveRequestSignature($request)
    {
        $route = $request->route();

        return parent::resolveRequestSignature($request).'|'.$request->method().' '.($route?->uri() ?? $request->path());
    }
}
