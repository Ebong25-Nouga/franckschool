<?php

namespace App\Socle\Http;

use App\Domaines\Acces\DroitsEffectifs;
use App\Domaines\Acces\Modeles\Utilisateur;
use Closure;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;

/**
 * Espace de la plateforme (/api/v1/plateforme/...) : réservé au Super Admin,
 * avec un compte utilisable. Aucune école n'y est fixée, donc aucune donnée
 * d'école n'y est visible (décision D4).
 */
final class ReserveALaPlateforme
{
    public function __construct(private DroitsEffectifs $droits) {}

    public function handle(Request $request, Closure $next): Response
    {
        $utilisateur = $request->user();

        if (! $utilisateur instanceof Utilisateur) {
            throw new AuthenticationException;
        }

        if (! $this->droits->peutGererLaPlateforme($utilisateur)) {
            throw new AccessDeniedHttpException;
        }

        return $next($request);
    }
}
