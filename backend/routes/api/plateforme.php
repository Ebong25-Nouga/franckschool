<?php

/*
 * Espace Super Admin : /api/v1/plateforme/...
 * Déjà protégé par auth:sanctum + plateforme (voir routes/api.php).
 * Lot 1b : niveaux et séries. Lot 7 : écoles, abonnements, paiements des écoles.
 */

use App\Http\Controllers\Plateforme\BulletinsEcolesController;
use App\Http\Controllers\Plateforme\ContactController;
use App\Http\Controllers\Plateforme\DemandesInscriptionController;
use App\Http\Controllers\Plateforme\EtablissementsController;
use App\Http\Controllers\Plateforme\FormulesController;
use App\Http\Controllers\Plateforme\IaController;
use App\Http\Controllers\Plateforme\JournalPlateformeController;
use App\Http\Controllers\Plateforme\NelsiusPlateformeController;
use App\Http\Controllers\Plateforme\NiveauxEtSeriesController;
use App\Http\Controllers\Plateforme\PaiementsAbonnementsController;
use App\Http\Controllers\Plateforme\PaiementsEnLigneController;
use App\Http\Controllers\Plateforme\TableauPlateformeController;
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

// Lot 9e-5 : chiffres réels (accueil, statistiques, à traiter).
Route::get('tableau', [TableauPlateformeController::class, 'voir']);

// Lot 7a : formules et réglages des prix (décision 090). Jamais de suppression :
// une formule se retire (actif = false). Chaque changement demande un motif.
Route::get('formules', [FormulesController::class, 'lister']);
Route::post('formules', [FormulesController::class, 'creer'])->middleware('throttle:30,1');
Route::put('formules/reglages', [FormulesController::class, 'modifierReglages'])->middleware('throttle:30,1');
Route::put('formules/{plan}', [FormulesController::class, 'modifier'])->whereNumber('plan')->middleware('throttle:30,1');

// Lot 7b : écoles et administrateurs (décision 091). Rien ne se supprime :
// une école se suspend (motif obligatoire), une invitation s'annule.
Route::get('etablissements', [EtablissementsController::class, 'lister']);
Route::post('etablissements', [EtablissementsController::class, 'creer'])->middleware('throttle:30,1');
Route::get('etablissements/{etablissement}', [EtablissementsController::class, 'voir'])->whereNumber('etablissement');
Route::put('etablissements/{etablissement}', [EtablissementsController::class, 'modifier'])->whereNumber('etablissement')->middleware('throttle:30,1');
Route::post('etablissements/{etablissement}/suspendre', [EtablissementsController::class, 'suspendre'])->whereNumber('etablissement')->middleware(['throttle:30,1', 'mdp.confirme']);
Route::post('etablissements/{etablissement}/reactiver', [EtablissementsController::class, 'reactiver'])->whereNumber('etablissement')->middleware(['throttle:30,1', 'mdp.confirme']);
// Lot 7c : archive .zip de l'école (Excel + copie complète). Lourde : 3 par minute, mot de passe redemandé.
Route::get('etablissements/{etablissement}/archive', [EtablissementsController::class, 'archive'])->whereNumber('etablissement')->middleware(['throttle:3,1,archive', 'mdp.confirme']);
Route::post('etablissements/{etablissement}/administrateurs', [EtablissementsController::class, 'inviter'])->whereNumber('etablissement')->middleware('throttle:30,1');
Route::get('administrateurs', [EtablissementsController::class, 'administrateurs']);
Route::post('administrateurs/{utilisateur}/lien', [EtablissementsController::class, 'renvoyerLien'])->whereNumber('utilisateur')->middleware('throttle:30,1');
Route::post('administrateurs/{utilisateur}/annuler', [EtablissementsController::class, 'annulerInvitation'])->whereNumber('utilisateur')->middleware('throttle:30,1');
// Lot 9d : suspendre ou réactiver un administrateur d'école (mot de passe redemandé).
Route::post('administrateurs/{utilisateur}/suspendre', [EtablissementsController::class, 'suspendreAdmin'])->whereNumber('utilisateur')->middleware(['throttle:30,1', 'mdp.confirme']);
Route::post('administrateurs/{utilisateur}/reactiver', [EtablissementsController::class, 'reactiverAdmin'])->whereNumber('utilisateur')->middleware(['throttle:30,1', 'mdp.confirme']);
// Lot 9b : nouveau lien d'une école (l'ancien ne marche plus).
Route::put('etablissements/{etablissement}/lien', [EtablissementsController::class, 'changerLien'])->whereNumber('etablissement')->middleware('throttle:10,1');

// Numéro WhatsApp qui reçoit les demandes de démonstration (écran Paramètres).
Route::put('contact', [ContactController::class, 'modifier'])->middleware('throttle:30,1');

// Lot 7d : paiements des écoles reçus hors du site (décision 095). Rien ne se supprime :
// un paiement se confirme (l'abonnement est prolongé) ou se refuse (à rembourser → remboursé).
Route::get('paiements-abonnements', [PaiementsAbonnementsController::class, 'lister']);
Route::get('paiements-abonnements/montant', [PaiementsAbonnementsController::class, 'montantAttendu']);
Route::post('paiements-abonnements', [PaiementsAbonnementsController::class, 'creer'])->middleware('throttle:30,1');
Route::post('paiements-abonnements/{paiement}/valider', [PaiementsAbonnementsController::class, 'valider'])->whereNumber('paiement')->middleware('throttle:30,1');
Route::post('paiements-abonnements/{paiement}/refuser', [PaiementsAbonnementsController::class, 'refuser'])->whereNumber('paiement')->middleware('throttle:30,1');
Route::post('paiements-abonnements/{paiement}/rembourse', [PaiementsAbonnementsController::class, 'rembourse'])->whereNumber('paiement')->middleware('throttle:30,1');
Route::get('paiements-abonnements/{paiement}/justificatif', [PaiementsAbonnementsController::class, 'justificatif'])->whereNumber('paiement');
Route::get('revenus', [PaiementsAbonnementsController::class, 'revenus']);

// Paiement en ligne des écoles : pause / reprise par Franck School (décision 099). Les clés ne sont jamais effacées.
Route::get('paiements-en-ligne', [PaiementsEnLigneController::class, 'lister']);
Route::post('paiements-en-ligne/bloquer-tout', [PaiementsEnLigneController::class, 'bloquerTout'])->middleware('throttle:10,1');
Route::post('paiements-en-ligne/debloquer-tout', [PaiementsEnLigneController::class, 'debloquerTout'])->middleware('throttle:10,1');
Route::post('paiements-en-ligne/{etablissement}/bloquer', [PaiementsEnLigneController::class, 'bloquer'])->whereNumber('etablissement')->middleware('throttle:30,1');
Route::post('paiements-en-ligne/{etablissement}/debloquer', [PaiementsEnLigneController::class, 'debloquer'])->whereNumber('etablissement')->middleware('throttle:30,1');

// Lot 8b (décision 100) : clés Nelsius du propriétaire (chiffrées, jamais renvoyées).
Route::get('nelsius', [NelsiusPlateformeController::class, 'voir']);
// Lot 9d : action grave, le mot de passe est redemandé (mdp.confirme).
Route::put('nelsius', [NelsiusPlateformeController::class, 'enregistrer'])->middleware(['throttle:10,1', 'mdp.confirme']);
Route::delete('nelsius', [NelsiusPlateformeController::class, 'retirer'])->middleware(['throttle:10,1', 'mdp.confirme']);

// Lot 8b : écoles inscrites et payées depuis le site public. Valider = ouvrir l'école ; refuser = à rembourser.
Route::get('demandes-inscription', [DemandesInscriptionController::class, 'lister']);
Route::post('demandes-inscription/{demande}/valider', [DemandesInscriptionController::class, 'valider'])->whereNumber('demande')->middleware('throttle:30,1');
Route::post('demandes-inscription/{demande}/refuser', [DemandesInscriptionController::class, 'refuser'])->whereNumber('demande')->middleware('throttle:30,1');
Route::post('demandes-inscription/{demande}/rembourse', [DemandesInscriptionController::class, 'rembourse'])->whereNumber('demande')->middleware('throttle:30,1');

// Assistant IA (décision 112) : allumer, choisir les écoles et leurs demandes. Aucune clé ici.
Route::get('ia', [IaController::class, 'voir']);
Route::put('ia', [IaController::class, 'changer'])->middleware('throttle:30,1');
Route::put('ia/ecoles/{etablissement}', [IaController::class, 'changerEcole'])->whereNumber('etablissement')->middleware('throttle:30,1');
