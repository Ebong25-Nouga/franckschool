<?php

/*
 * Espace d'une école : /api/v1/{ecole}/...  (ex. /api/v1/etoiles/eleves)
 * Déjà protégé par auth:sanctum + ecole (voir routes/api.php) : quand une
 * route d'ici s'exécute, l'école est fixée et la personne y a un compte valide.
 * Les routes arrivent lot par lot (lot 1 : structure de l'école).
 */

use App\Http\Controllers\Ecole\AnneesScolairesController;
use App\Http\Controllers\Ecole\ClassesController;
use App\Http\Controllers\Ecole\EnseignantsController;
use App\Http\Controllers\Ecole\MatieresController;
use App\Http\Controllers\Ecole\NiveauxController;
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

// Lot 1b : classes et matières (niveaux et séries de la liste de la plateforme).
Route::get('niveaux', [NiveauxController::class, 'lister']);

Route::get('classes', [ClassesController::class, 'lister']);
Route::middleware('droit:classes')->group(function () {
    Route::post('classes', [ClassesController::class, 'creer']);
    Route::put('classes/{classe}', [ClassesController::class, 'modifier']);
});

Route::get('classes/{classe}/matieres', [MatieresController::class, 'lister']);
Route::middleware('droit:matieres')->group(function () {
    Route::post('classes/{classe}/matieres', [MatieresController::class, 'creer']);
    Route::put('classes/{classe}/matieres/{matiere}', [MatieresController::class, 'modifier'])->scopeBindings();
});

// Lot 1c : enseignants (fiche, contrat, heures), matières assurées.
// Le professeur principal se choisit dans la classe (PUT classes/{classe}).
Route::middleware('droit:enseignants')->group(function () {
    Route::get('enseignants', [EnseignantsController::class, 'lister']);
    Route::post('enseignants', [EnseignantsController::class, 'creer']);
    Route::get('enseignants/{professeur}', [EnseignantsController::class, 'afficher']);
    Route::put('enseignants/{professeur}', [EnseignantsController::class, 'modifier']);
    Route::post('enseignants/{professeur}/matieres', [EnseignantsController::class, 'affecter']);
    Route::delete('enseignants/{professeur}/matieres/{matiere}', [EnseignantsController::class, 'retirer']);
});
