<?php

namespace App\Socle\Http;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Socle\Ecole\EcoleCourante;
use Closure;
use Illuminate\Auth\AuthenticationException;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Fixe l'école de la demande à partir du lien de l'école :
 * franckschool.cm/etoiles → /api/v1/etoiles/... (décisions 022 et 065).
 *
 * La personne connectée doit avoir un compte valide dans cette école (règles
 * de DroitsEffectifs : compte actif et non bloqué, école active). Sinon la
 * réponse est 404 : on ne révèle même pas que l'école existe (Q2).
 *
 * Passe avant SubstituteBindings (voir bootstrap/app.php) : un {eleve} dans
 * l'adresse est cherché seulement dans l'école fixée ici.
 */
final class FixerEcoleDuLien
{
    public function __construct(private EcoleCourante $ecole) {}

    public function handle(Request $request, Closure $next): Response
    {
        $utilisateur = $request->user();

        if (! $utilisateur instanceof Utilisateur) {
            throw new AuthenticationException;
        }

        $nomCourt = $request->route('ecole');
        $etablissementId = is_string($nomCourt)
            ? Etablissement::where('slug', $nomCourt)->value('id')
            : null;

        if ($etablissementId === null || ! $utilisateur->estMembreDe($etablissementId)) {
            throw new NotFoundHttpException;
        }

        $this->ecole->fixer($etablissementId);

        // Les contrôleurs n'ont pas à recevoir le nom de l'école : elle est déjà fixée.
        $request->route()->forgetParameter('ecole');

        return $next($request);
    }
}
