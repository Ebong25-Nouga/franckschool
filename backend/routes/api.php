<?php

use App\Domaines\Etablissement\NomCourt;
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
    Route::prefix('plateforme')
        ->middleware(['auth:sanctum', 'plateforme'])
        ->group(base_path('routes/api/plateforme.php'));

    Route::prefix('{ecole}')
        ->where(['ecole' => NomCourt::MOTIF_ROUTE])
        ->middleware(['auth:sanctum', 'ecole'])
        ->group(base_path('routes/api/ecole.php'));
});
