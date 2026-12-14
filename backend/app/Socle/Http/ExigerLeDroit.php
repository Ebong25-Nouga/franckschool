<?php

namespace App\Socle\Http;

use App\Domaines\Acces\DroitsEffectifs;
use App\Domaines\Acces\Modeles\Utilisateur;
use App\Socle\Ecole\EcoleCourante;
use Closure;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;

/**
 * « droit:annees.gerer » sur une route d'école : la personne doit avoir ce
 * droit DANS l'école du lien (son rôle ou un droit donné en plus), sinon 403.
 * « droit:frais.gerer,caisse » : l'un OU l'autre suffit.
 */
final class ExigerLeDroit
{
    public function __construct(private DroitsEffectifs $droits, private EcoleCourante $ecole) {}

    public function handle(Request $request, Closure $next, string ...$codes): Response
    {
        $utilisateur = $request->user();

        if (! $utilisateur instanceof Utilisateur) {
            throw new AuthenticationException;
        }

        foreach ($codes as $code) {
            if ($this->droits->aLaPermission($utilisateur, $code, $this->ecole->id())) {
                return $next($request);
            }
        }

        throw new AccessDeniedHttpException;
    }
}
