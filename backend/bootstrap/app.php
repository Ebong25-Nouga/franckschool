<?php

use App\Socle\Http\ChoisirLangue;
use App\Socle\Http\EnTetesSecurite;
use App\Socle\Http\ErreursApi;
use App\Socle\Http\ExigerLeDroit;
use App\Socle\Http\FixerEcoleDuLien;
use App\Socle\Http\ForcerReponseJson;
use App\Socle\Http\LimiterDureeSession;
use App\Socle\Http\LimiterParRoute;
use App\Socle\Http\MotDePasseConfirme;
use App\Socle\Http\ReserveALaPlateforme;
use Illuminate\Contracts\Auth\Middleware\AuthenticatesRequests;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        // Le site React se connectera par cookie Sanctum (lot 9).
        $middleware->statefulApi();

        // En-têtes de sécurité sur toutes les réponses (lot 11).
        $middleware->append(EnTetesSecurite::class);

        // Toute adresse /api/... répond en JSON.
        $middleware->api(prepend: [ForcerReponseJson::class, ChoisirLangue::class]);
        // Connexion fermée après un temps sans activité ou une durée maximale (lot 9a).
        $middleware->api(append: [LimiterDureeSession::class]);

        $middleware->alias([
            'mdp.confirme' => MotDePasseConfirme::class,
            'ecole' => FixerEcoleDuLien::class,
            'plateforme' => ReserveALaPlateforme::class,
            'droit' => ExigerLeDroit::class,
            // Un compteur de limite par adresse, pas un seul pour toutes (décision 098).
            'throttle' => LimiterParRoute::class,
        ]);

        // L'école est fixée juste après la connexion et AVANT la recherche des
        // éléments de l'adresse ({eleve}, {classe}…), pour qu'ils soient cherchés
        // seulement dans cette école.
        $middleware->appendToPriorityList(AuthenticatesRequests::class, FixerEcoleDuLien::class);
        // La durée de connexion est vérifiée AVANT le contrôle « connecté ? » : une
        // session trop vieille est refusée dès cette demande-ci (401), pas à la suivante.
        $middleware->prependToPriorityList(AuthenticatesRequests::class, LimiterDureeSession::class);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->shouldRenderJsonWhen(fn (Request $request) => ErreursApi::concerne($request));

        // Erreurs en français, sans nom interne (voir ErreursApi).
        $exceptions->render(fn (Throwable $erreur, Request $request) => ErreursApi::concerne($request)
            ? ErreursApi::reponse($erreur)
            : null);
    })->create();
