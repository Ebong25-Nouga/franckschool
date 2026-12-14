<?php

/*
 * Espace Super Admin : /api/v1/plateforme/...
 * Déjà protégé par auth:sanctum + plateforme (voir routes/api.php).
 * Lot 1b : niveaux et séries. Lot 7 : écoles, abonnements, paiements des écoles.
 */

use App\Http\Controllers\Plateforme\BulletinsEcolesController;
use App\Http\Controllers\Plateforme\FormulesController;
use App\Http\Controllers\Plateforme\JournalPlateformeController;
use App\Http\Controllers\Plateforme\NiveauxEtSeriesController;
use Illuminate\Support\Facades\Route;

// Lot 1b : liste des niveaux et des séries, commune à toutes les écoles (décision 067).
Route::get('niveaux-et-series', [NiveauxEtSeriesController::class, 'lister']);
Route::post('niveaux', [NiveauxEtSeriesController::class, 'creerNiveau']);
Route::put('niveaux/{niveau}', [NiveauxEtSeriesController::class, 'modifierNiveau']);
Route::post('series', [NiveauxEtSeriesController::class, 'creerSerie']);
Route::put('series/{serie}', [NiveauxEtSeriesController::class, 'modifierSerie']);

// Bulletins des écoles (décision 081) : importer le bulletin d'UNE école,
// voir le rendu du serveur, valider. La lecture prend quelques secondes :
// l'import est limité à 3 par minute, et une seule lecture à la fois.
Route::get('bulletins-ecoles', [BulletinsEcolesController::class, 'ecoles']);
Route::get('bulletins-ecoles/{ecole}', [BulletinsEcolesController::class, 'versions'])->whereNumber('ecole');
Route::post('bulletins-ecoles/{ecole}', [BulletinsEcolesController::class, 'importer'])->whereNumber('ecole')->middleware('throttle:3,1');
Route::post('bulletins-ecoles/modeles/{modele}/valider', [BulletinsEcolesController::class, 'valider'])->whereNumber('modele');
Route::get('bulletins-ecoles/modeles/{modele}/{quoi}', [BulletinsEcolesController::class, 'fichier'])
    ->whereNumber('modele')->whereIn('quoi', ['fichier', 'rendu']);

// Étape 5a : journal de toutes les écoles (ce que font les administrations).
Route::get('journal', [JournalPlateformeController::class, 'lister']);

// Lot 7a : formules et réglages des prix (décision 090). Jamais de suppression :
// une formule se retire (actif = false). Chaque changement demande un motif.
Route::get('formules', [FormulesController::class, 'lister']);
Route::post('formules', [FormulesController::class, 'creer'])->middleware('throttle:30,1');
Route::put('formules/reglages', [FormulesController::class, 'modifierReglages'])->middleware('throttle:30,1');
Route::put('formules/{plan}', [FormulesController::class, 'modifier'])->whereNumber('plan')->middleware('throttle:30,1');
