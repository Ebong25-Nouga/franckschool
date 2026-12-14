<?php

use App\Domaines\Etablissement\NomCourt;
use App\Http\Controllers\Compte\ConnexionController;
use App\Http\Controllers\Plateforme\FormulesController;
use Illuminate\Support\Facades\Route;

/*
 * Toutes les adresses de l'API commencent par /api/v1 (une future v2 ne
 * cassera pas l'application installée). Deux espaces :
 *
 * - /api/v1/plateforme/...  Super Admin seulement, sans école (lot 7).
 * - /api/v1/{ecole}/...     Une école, d'après son lien : franckschool.cm/etoiles
 *                           → /api/v1/etoiles/... La personne doit y avoir un
 *                           compte valide, sinon 404 (FixerEcoleDuLien).
 *
 * L'espace plateforme est déclaré en premier, et « plateforme » est un mot
 * réservé qu'aucune école ne peut prendre comme lien (NomCourt::RESERVES).
 */
Route::prefix('v1')->group(function () {
    // Connexion par cookie de session (décision 084) : limitée à 20 demandes
    // par minute et par adresse IP, en plus des 5 essais par e-mail.
    Route::post('connexion', [ConnexionController::class, 'connecter'])->middleware('throttle:20,1');
    Route::post('deconnexion', [ConnexionController::class, 'deconnecter'])->middleware('throttle:30,1');
    Route::get('moi', [ConnexionController::class, 'moi'])->middleware('auth:sanctum');

    // Prix du site public (décision 090), sans connexion. « tarifs » est un mot réservé (NomCourt).
    Route::get('tarifs', [FormulesController::class, 'tarifsPublics'])->middleware('throttle:60,1');

    Route::prefix('plateforme')
        ->middleware(['auth:sanctum', 'plateforme'])
        ->group(base_path('routes/api/plateforme.php'));

    Route::prefix('{ecole}')
        ->where(['ecole' => NomCourt::MOTIF_ROUTE])
        ->middleware(['auth:sanctum', 'ecole'])
        ->group(base_path('routes/api/ecole.php'));
});
