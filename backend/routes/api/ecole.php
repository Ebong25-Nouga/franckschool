<?php

/*
 * Espace d'une école : /api/v1/{ecole}/...  (ex. /api/v1/etoiles/eleves)
 * Déjà protégé par auth:sanctum + ecole (voir routes/api.php) : quand une
 * route d'ici s'exécute, l'école est fixée et la personne y a un compte valide.
 * Les routes arrivent lot par lot (lot 1 : structure de l'école).
 */

use App\Http\Controllers\Ecole\AnneesScolairesController;
use App\Http\Controllers\Ecole\ParametresController;
use Illuminate\Support\Facades\Route;

// Lot 1a : paramètres de l'école et années scolaires (3 trimestres, 6 séquences).
Route::get('parametres', [ParametresController::class, 'afficher']);
Route::put('parametres', [ParametresController::class, 'modifier'])->middleware('droit:parametres.gerer');

Route::get('annees', [AnneesScolairesController::class, 'lister']);
Route::middleware('droit:annees.gerer')->group(function () {
    Route::post('annees', [AnneesScolairesController::class, 'creer']);
    Route::put('annees/{annee}/sequences', [AnneesScolairesController::class, 'modifierSequences']);
    Route::post('annees/{annee}/activer', [AnneesScolairesController::class, 'activer']);
});
