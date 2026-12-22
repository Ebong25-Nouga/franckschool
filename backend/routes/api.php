<?php

use App\Domaines\Etablissement\NomCourt;
use App\Http\Controllers\Compte\ActivationController;
use App\Http\Controllers\Compte\CompteController;
use App\Http\Controllers\Compte\ConnexionController;
use App\Http\Controllers\Compte\ConnexionParentController;
use App\Http\Controllers\Compte\ConnexionPlateformeController;
use App\Http\Controllers\Compte\MotDePasseOublieController;
use App\Http\Controllers\Ecole\WebhookNelsiusController;
use App\Http\Controllers\Plateforme\ContactController;
use App\Http\Controllers\Plateforme\FormulesController;
use App\Http\Controllers\Plateforme\InscriptionEnLigneController;
use App\Http\Controllers\Plateforme\WebhookNelsiusPlateformeController;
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
    // Limites anti-abus : le 3e nombre (« connexion », « tarifs »…) donne à chaque route son propre
    // compteur. Sans lui, Laravel met toutes les routes publiques dans UN seul compteur par adresse IP :
    // une école derrière une seule box internet serait bloquée partout après quelques connexions.
    // Connexion par cookie de session (décision 084) : limitée à 300 demandes par minute et par
    // adresse IP (une école entière sur un Wi-Fi, décision 115). Les essais faux sont comptés à part, par compte.
    Route::post('connexion', [ConnexionController::class, 'connecter'])->middleware('throttle:300,1,connexion');
    Route::post('deconnexion', [ConnexionController::class, 'deconnecter'])->middleware('throttle:30,1,deconnexion');
    Route::get('moi', [ConnexionController::class, 'moi'])->middleware('auth:sanctum');
    // Lot 9b : après 5 essais ratés sur un compte du personnel, le code reçu par e-mail.
    Route::post('connexion/code', [ConnexionController::class, 'entrerAvecCode'])->middleware('throttle:10,1,connexion-code');

    // Lot 9c : parents, téléphone + code de 6 chiffres, sur la page de leur école.
    Route::post('connexion-parent', [ConnexionParentController::class, 'connecter'])->middleware('throttle:300,1,connexion-parent');

    // Lot 9d : mot de passe oublié du personnel (lien de 60 minutes par e-mail).
    // « mot-de-passe-oublie » et « reinitialiser » sont des mots réservés (NomCourt).
    Route::post('mot-de-passe-oublie', [MotDePasseOublieController::class, 'demander'])->middleware('throttle:5,1,mot-de-passe-oublie');
    Route::get('reinitialiser/{jeton}', [MotDePasseOublieController::class, 'voir'])
        ->where('jeton', '[A-Za-z0-9]{48}')->middleware('throttle:20,1,reinitialiser-voir');
    Route::post('reinitialiser/{jeton}', [MotDePasseOublieController::class, 'reinitialiser'])
        ->where('jeton', '[A-Za-z0-9]{48}')->middleware('throttle:10,1,reinitialiser');

    // Lot 9d : « Mon compte », pour tout le monde (Super Admin, personnel, parents).
    // « compte » est un mot réservé (NomCourt) : aucune école ne peut le prendre.
    Route::prefix('compte')->middleware('auth:sanctum')->group(function () {
        Route::get('/', [CompteController::class, 'voir'])->middleware('throttle:60,1');
        Route::put('mot-de-passe', [CompteController::class, 'changerMotDePasse'])->middleware('throttle:10,1,compte-mdp');
        Route::post('confirmer', [CompteController::class, 'confirmer'])->middleware('throttle:10,1,compte-confirmer');
        Route::put('langue', [CompteController::class, 'changerLangue'])->middleware('throttle:20,1,compte-langue');
        Route::post('codes-secours', [CompteController::class, 'codesDeSecours'])->middleware(['throttle:5,1,compte-codes', 'mdp.confirme']);
    });

    // Lot 9a (décision 101) : que montre franckschool.cm/<lien> ? (administration centrale ou école).
    Route::get('adresse/{lien}', [ConnexionPlateformeController::class, 'adresse'])
        ->where('lien', NomCourt::MOTIF_ROUTE)->middleware('throttle:30,1,adresse');
    // Connexion de l'administration centrale : mot de passe, puis « Est-ce bien vous ? » par e-mail.
    Route::post('connexion-centrale', [ConnexionPlateformeController::class, 'demander'])->middleware('throttle:10,1,connexion-centrale');
    Route::get('connexion-centrale/attente', [ConnexionPlateformeController::class, 'attendre'])->middleware('throttle:60,1,connexion-centrale-attente');
    Route::post('connexion-centrale/secours', [ConnexionPlateformeController::class, 'secours'])->middleware('throttle:5,1,connexion-centrale-secours');
    Route::get('verification-connexion/{jeton}', [ConnexionPlateformeController::class, 'voirLien'])
        ->where('jeton', '[A-Za-z0-9]{48}')->middleware('throttle:20,1,verification-voir');
    Route::post('verification-connexion/{jeton}', [ConnexionPlateformeController::class, 'repondre'])
        ->where('jeton', '[A-Za-z0-9]{48}')->middleware('throttle:10,1,verification-repondre');

    // Prix du site public (décision 090), sans connexion. « tarifs » est un mot réservé (NomCourt).
    Route::get('tarifs', [FormulesController::class, 'tarifsPublics'])->middleware('throttle:60,1,tarifs');

    // Numéro WhatsApp des demandes de démonstration (décision 091), saisi dans Paramètres.
    Route::get('contact', [ContactController::class, 'voir'])->middleware('throttle:60,1,contact');

    // Lien d'activation d'un administrateur (lot 7b) : « Choisir mon mot de passe ».
    // « activer » est un mot réservé (NomCourt) : aucune école ne peut le prendre.
    Route::get('activer/{jeton}', [ActivationController::class, 'voir'])
        ->where('jeton', '[A-Za-z0-9]{48}')->middleware('throttle:20,1,activer-voir');
    Route::post('activer/{jeton}', [ActivationController::class, 'activer'])
        ->where('jeton', '[A-Za-z0-9]{48}')->middleware('throttle:10,1,activer');

    // Avis de paiement Nelsius (lot 8a) : sans connexion, mais signé avec le secret de l'école.
    // « webhooks » est un mot réservé (NomCourt) : aucune école ne peut le prendre.
    Route::post('webhooks/nelsius/{ecole}', [WebhookNelsiusController::class, 'recevoir'])
        ->where('ecole', NomCourt::MOTIF_ROUTE)->middleware('throttle:120,1,webhook-nelsius');

    // Lot 8b : avis Nelsius du compte du PROPRIÉTAIRE (abonnements des écoles), signé avec son secret.
    Route::post('webhooks/nelsius', [WebhookNelsiusPlateformeController::class, 'recevoir'])
        ->middleware('throttle:120,1,webhook-nelsius-plateforme');

    // Lot 8b : une nouvelle école s'inscrit et paie depuis le site public, sans compte.
    // « inscription-en-ligne » est un mot réservé (NomCourt).
    Route::post('inscription-en-ligne', [InscriptionEnLigneController::class, 'creer'])->middleware('throttle:5,1,inscription-en-ligne');
    Route::get('inscription-en-ligne/{reference}', [InscriptionEnLigneController::class, 'voir'])
        ->where('reference', 'FS-INS-[0-9A-Z]{26}')->middleware('throttle:30,1,inscription-suivre');

    Route::prefix('plateforme')
        ->middleware(['auth:sanctum', 'plateforme'])
        ->group(base_path('routes/api/plateforme.php'));

    Route::prefix('{ecole}')
        ->where(['ecole' => NomCourt::MOTIF_ROUTE])
        ->middleware(['auth:sanctum', 'ecole'])
        ->group(base_path('routes/api/ecole.php'));
});
