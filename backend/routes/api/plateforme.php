<?php

/*
 * Espace Super Admin : /api/v1/plateforme/...
 * Déjà protégé par auth:sanctum + plateforme (voir routes/api.php).
 * Lot 1b : niveaux et séries. Lot 7 : écoles, abonnements, paiements des écoles.
 */

use App\Http\Controllers\Plateforme\NiveauxEtSeriesController;
use Illuminate\Support\Facades\Route;

// Lot 1b : liste des niveaux et des séries, commune à toutes les écoles (décision 067).
Route::get('niveaux-et-series', [NiveauxEtSeriesController::class, 'lister']);
Route::post('niveaux', [NiveauxEtSeriesController::class, 'creerNiveau']);
Route::put('niveaux/{niveau}', [NiveauxEtSeriesController::class, 'modifierNiveau']);
Route::post('series', [NiveauxEtSeriesController::class, 'creerSerie']);
Route::put('series/{serie}', [NiveauxEtSeriesController::class, 'modifierSerie']);
