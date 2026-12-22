<?php

/*
 * Espace d'une école : /api/v1/{ecole}/...  (ex. /api/v1/etoiles/eleves)
 * Déjà protégé par auth:sanctum + ecole (voir routes/api.php) : quand une
 * route d'ici s'exécute, l'école est fixée et la personne y a un compte valide.
 * Les routes arrivent lot par lot (lot 1 : structure de l'école).
 */

use App\Http\Controllers\Ecole\AbonnementEnLigneController;
use App\Http\Controllers\Ecole\AbsencesController;
use App\Http\Controllers\Ecole\AnciennesAnneesController;
use App\Http\Controllers\Ecole\AnneesScolairesController;
use App\Http\Controllers\Ecole\AnnoncesController;
use App\Http\Controllers\Ecole\AppelsController;
use App\Http\Controllers\Ecole\AssistantController;
use App\Http\Controllers\Ecole\BulletinsController;
use App\Http\Controllers\Ecole\BulletinsParentController;
use App\Http\Controllers\Ecole\BulletinsPdfController;
use App\Http\Controllers\Ecole\CaisseController;
use App\Http\Controllers\Ecole\ClassesController;
use App\Http\Controllers\Ecole\ClotureController;
use App\Http\Controllers\Ecole\DatesSaisieController;
use App\Http\Controllers\Ecole\DepenseController;
use App\Http\Controllers\Ecole\DocumentsController;
use App\Http\Controllers\Ecole\ElevesController;
use App\Http\Controllers\Ecole\EmploisDuTempsController;
use App\Http\Controllers\Ecole\EnseignantsController;
use App\Http\Controllers\Ecole\EspaceEnseignantController;
use App\Http\Controllers\Ecole\FraisController;
use App\Http\Controllers\Ecole\InscriptionsController;
use App\Http\Controllers\Ecole\JournalController;
use App\Http\Controllers\Ecole\MatieresController;
use App\Http\Controllers\Ecole\MesNotesController;
use App\Http\Controllers\Ecole\ModeleBulletinController;
use App\Http\Controllers\Ecole\NiveauxController;
use App\Http\Controllers\Ecole\NotificationController;
use App\Http\Controllers\Ecole\PaiementEnLigneEcoleController;
use App\Http\Controllers\Ecole\PaiementEnLigneParentController;
use App\Http\Controllers\Ecole\ParametresController;
use App\Http\Controllers\Ecole\ParcoursController;
use App\Http\Controllers\Ecole\PhotosElevesController;
use App\Http\Controllers\Ecole\PresencesParentController;
use App\Http\Controllers\Ecole\RelevesController;
use App\Http\Controllers\Ecole\RemboursementController;
use App\Http\Controllers\Ecole\ScolariteParentController;
use App\Http\Controllers\Ecole\SecretairesController;
use App\Http\Controllers\Ecole\TableauDeBordController;
use App\Http\Controllers\Ecole\TuteursController;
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
    // Lot 9b : lien par e-mail pour que l'enseignant choisisse son mot de passe.
    Route::post('enseignants/{professeur}/acces', [EnseignantsController::class, 'donnerAcces'])->middleware('throttle:30,1');
    Route::post('enseignants/{professeur}/matieres', [EnseignantsController::class, 'affecter']);
    Route::delete('enseignants/{professeur}/matieres/{matiere}', [EnseignantsController::class, 'retirer']);
});

// Lot 9e-4 : l'administrateur gère ses secrétaires (jamais un droit réservé à l'administrateur).
Route::middleware(['droit:secretaires.gerer', 'throttle:60,1'])->group(function () {
    Route::get('secretaires', [SecretairesController::class, 'lister']);
    Route::post('secretaires', [SecretairesController::class, 'creer']);
    Route::put('secretaires/{secretaire}', [SecretairesController::class, 'modifier'])->whereNumber('secretaire');
    Route::put('secretaires/{secretaire}/droits', [SecretairesController::class, 'droits'])->whereNumber('secretaire');
    Route::post('secretaires/{secretaire}/desactiver', [SecretairesController::class, 'desactiver'])->whereNumber('secretaire');
    Route::post('secretaires/{secretaire}/reactiver', [SecretairesController::class, 'reactiver'])->whereNumber('secretaire');
    Route::post('secretaires/{secretaire}/acces', [SecretairesController::class, 'donnerAcces'])->whereNumber('secretaire')->middleware('throttle:30,1');
});

// Lot 9e-4 : documents administratifs numérotés et annonces de l'école.
Route::middleware(['droit:documents', 'throttle:60,1'])->group(function () {
    Route::get('documents', [DocumentsController::class, 'lister']);
    Route::get('documents/eleves', [DocumentsController::class, 'eleves']);
    Route::post('documents', [DocumentsController::class, 'creer']);
});
Route::middleware(['droit:annonces', 'throttle:60,1'])->group(function () {
    Route::get('annonces', [AnnoncesController::class, 'lister']);
    Route::post('annonces', [AnnoncesController::class, 'publier'])->middleware('throttle:20,1');
    Route::post('annonces/{annonce}/retirer', [AnnoncesController::class, 'retirer'])->whereNumber('annonce');
});

// Étape 1d : emplois du temps (une grille par classe ; celle de l'enseignant
// s'en déduit). Seule la secrétaire qui a le droit « emplois » les crée
// (décision 036 : l'administrateur consulte et imprime).
Route::get('emplois-du-temps', [EmploisDuTempsController::class, 'lister']);
Route::get('emplois-du-temps/pauses', [EmploisDuTempsController::class, 'listerPauses']);
Route::middleware('droit:emplois')->group(function () {
    // Pauses de l'école et « vider une journée » (décision 073).
    Route::post('emplois-du-temps/pauses', [EmploisDuTempsController::class, 'creerPause']);
    Route::put('emplois-du-temps/pauses/{pause}', [EmploisDuTempsController::class, 'modifierPause']);
    Route::delete('emplois-du-temps/pauses/{pause}', [EmploisDuTempsController::class, 'supprimerPause']);
    Route::post('emplois-du-temps/vider-journee', [EmploisDuTempsController::class, 'viderJournee']);
    Route::post('emplois-du-temps', [EmploisDuTempsController::class, 'creer']);
    Route::put('emplois-du-temps/{cours}', [EmploisDuTempsController::class, 'modifier']);
    Route::delete('emplois-du-temps/{cours}', [EmploisDuTempsController::class, 'supprimer']);
});

// Lot 3a : l'appel en classe (décision 038). Pas de droit à cocher : seule
// la personne qui enseigne la matière du cours fait son appel (FaireAppel).
Route::middleware('throttle:120,1')->group(function () {
    Route::get('appels/aujourdhui', [AppelsController::class, 'aujourdhui']);
    Route::get('cours/{cours}/appel', [AppelsController::class, 'afficher']);
    Route::put('cours/{cours}/appel', [AppelsController::class, 'enregistrer']);
});

// Lot 9e-2 : l'espace enseignant (ses classes, ses élèves, son emploi du temps,
// sa classe principale). Pas de droit à cocher : le contrôleur vérifie le lien.
Route::middleware('throttle:120,1')->prefix('enseignant')->group(function () {
    Route::get('classes', [EspaceEnseignantController::class, 'classes']);
    Route::get('classes/{classe}/eleves', [EspaceEnseignantController::class, 'eleves']);
    Route::get('emploi-du-temps', [EspaceEnseignantController::class, 'emploiDuTemps']);
    Route::get('classe-principale', [EspaceEnseignantController::class, 'classePrincipale']);
    Route::get('classe-principale/appels', [EspaceEnseignantController::class, 'appelsClasse']);
});

// Lot 9e-3 : chiffres des accueils direction et secrétariat (parties selon les droits).
Route::get('tableau-de-bord', [TableauDeBordController::class, 'resume'])
    ->middleware(['droit:journal.voir,caisse,eleves,inscriptions,absences', 'throttle:60,1']);
Route::get('statistiques', [TableauDeBordController::class, 'statistiques'])->middleware(['droit:statistiques,journal.voir', 'throttle:60,1']);

// Lot 3b : absences et retards, côté secrétaire (droit « absences »).
Route::middleware(['droit:absences', 'throttle:120,1'])->group(function () {
    Route::get('absences', [AbsencesController::class, 'lister']);
    Route::post('absences', [AbsencesController::class, 'saisir']);
    Route::post('absences/{absence}/justifier', [AbsencesController::class, 'justifier']);
    Route::get('suivi-appels', [AbsencesController::class, 'appels']);
    Route::get('justifications', [AbsencesController::class, 'justifications']);
    Route::post('justifications/{justification}/accepter', [AbsencesController::class, 'accepter']);
    Route::post('justifications/{justification}/refuser', [AbsencesController::class, 'refuser']);
});

// Lot 3c : espace parent (B39, B40). Pas de droit à cocher : la règle est
// « être parent de cet élève, avec l'accès à l'espace parent » (sinon 404).
Route::get('parent/eleves/{eleve}/presences', [PresencesParentController::class, 'presences'])->middleware('throttle:120,1');
Route::post('absences/{absence}/justifications', [PresencesParentController::class, 'justifier'])->middleware('throttle:20,1');
// Pièce jointe : la secrétaire (« absences ») ou le parent qui l'a envoyée ;
// la règle est dans JustificationAbsence, tout refus répond 404.
Route::get('justifications/{justification}/piece-jointe', [AbsencesController::class, 'pieceJointe'])->middleware('throttle:120,1');

// Lot 4a : « Mes notes » de l'enseignant (décision 061). Pas de droit à
// cocher : seule la personne qui assure la matière gère ses évaluations.
Route::middleware('throttle:120,1')->group(function () {
    Route::get('matieres/{matiere}/evaluations', [MesNotesController::class, 'lister']);
    Route::post('matieres/{matiere}/evaluations', [MesNotesController::class, 'creer']);
    Route::put('evaluations/{evaluation}', [MesNotesController::class, 'modifier']);
    Route::delete('evaluations/{evaluation}', [MesNotesController::class, 'supprimer']);
    Route::get('evaluations/{evaluation}/notes', [MesNotesController::class, 'notes']);
    Route::put('evaluations/{evaluation}/notes', [MesNotesController::class, 'enregistrerNotes']);
    // Lot 4b : « Mes relevés » et remise du relevé à la direction.
    Route::get('mes-releves', [MesNotesController::class, 'releves']);
    Route::post('releves/{matiere}/{periode}/soumettre', [MesNotesController::class, 'soumettre']);
});

// Lot 4b : la direction valide, renvoie ou rouvre les relevés (décision 080).
Route::middleware(['droit:notes.valider', 'throttle:120,1'])->group(function () {
    Route::get('releves', [RelevesController::class, 'lister']);
    Route::get('releves/{matiere}/{periode}', [RelevesController::class, 'afficher']);
    Route::post('releves/{matiere}/{periode}/valider', [RelevesController::class, 'valider']);
    Route::post('releves/{matiere}/{periode}/corriger', [RelevesController::class, 'corriger']);
    Route::post('releves/{matiere}/{periode}/rouvrir', [RelevesController::class, 'rouvrir']);
});

// Décision 083 : l'administration (droit « notes ») fixe les dates de saisie des
// notes d'un trimestre, par séquence ou pour tout le trimestre.
Route::middleware(['droit:notes', 'throttle:60,1'])->group(function () {
    Route::get('periodes/{periode}/saisie', [DatesSaisieController::class, 'afficher']);
    Route::put('periodes/{periode}/saisie', [DatesSaisieController::class, 'regler']);
});

// Lot 4c : bulletins du trimestre (décision 082). La secrétaire prépare, le
// professeur principal ajuste l'appréciation, la direction publie.
// PDF (étape 3) : fabriquer un PDF coûte cher, d'où une limite plus basse.
// « bulletins/pdf » avant « bulletins/{bulletin} » pour ne pas être pris pour un numéro.
Route::get('bulletins/pdf', [BulletinsPdfController::class, 'classe'])->middleware(['droit:bulletins', 'throttle:6,1']);
Route::get('bulletins/{bulletin}/pdf', [BulletinsPdfController::class, 'telecharger'])->middleware(['droit:bulletins', 'throttle:30,1']);
Route::middleware(['droit:bulletins', 'throttle:120,1'])->group(function () {
    Route::get('bulletins', [BulletinsController::class, 'lister']);
    Route::post('bulletins/preparer', [BulletinsController::class, 'preparer']);
    Route::get('bulletins/{bulletin}', [BulletinsController::class, 'afficher']);
});
// Professeur principal ou droit « bulletins » : la règle est dans le contrôleur.
Route::put('bulletins/{bulletin}/appreciation', [BulletinsController::class, 'appreciation'])->middleware('throttle:120,1');
Route::post('bulletins/publier', [BulletinsController::class, 'publier'])->middleware(['droit:bulletins.publier', 'throttle:30,1']);
// Parent : seulement les bulletins publiés de son enfant (sinon 404).
Route::get('parent/eleves/{eleve}/bulletins', [BulletinsParentController::class, 'lister'])->middleware('throttle:120,1');
Route::get('parent/eleves/{eleve}/bulletins/{bulletin}/pdf', [BulletinsPdfController::class, 'parent'])->middleware('throttle:30,1');

// Étape 2a : élèves et leurs parents (décisions 022 à 025, 066 et 070).
// La classe et l'année arrivent avec l'inscription (étape 2b).
Route::middleware('droit:eleves')->group(function () {
    Route::get('eleves', [ElevesController::class, 'lister']);
    Route::post('eleves', [ElevesController::class, 'creer']);
    Route::get('eleves/{eleve}', [ElevesController::class, 'afficher']);
    Route::put('eleves/{eleve}', [ElevesController::class, 'modifier']);
    // Lot 11 (faille 1.4) : le droit « supprimer » coché par le directeur est enfin contrôlé.
    Route::delete('eleves/{eleve}', [ElevesController::class, 'supprimer'])->middleware(['droit:supprimer', 'mdp.confirme']);
    Route::post('eleves/{eleve}/tuteurs', [ElevesController::class, 'lierTuteur']);
    Route::put('eleves/{eleve}/tuteurs/{tuteur}', [ElevesController::class, 'modifierLien']);
    Route::delete('eleves/{eleve}/tuteurs/{tuteur}', [ElevesController::class, 'retirerTuteur']);
    // Lot 2 : photo facultative (décision 074) et anciennes années, en lecture seule.
    Route::post('eleves/{eleve}/photo', [PhotosElevesController::class, 'enregistrer'])->middleware('throttle:30,1');
    Route::delete('eleves/{eleve}/photo', [PhotosElevesController::class, 'supprimer'])->middleware('throttle:30,1');
    Route::get('anciennes-annees', [AnciennesAnneesController::class, 'lister'])->middleware('droit:archives');
    Route::get('anciennes-annees/{annee}', [AnciennesAnneesController::class, 'afficher'])->middleware('droit:archives');
});

// Voir la photo : personnel avec le droit « eleves » OU parent de cet élève ;
// la règle est dans PhotoEleve, tout refus répond 404 (TelechargementControle).
Route::get('eleves/{eleve}/photo', [PhotosElevesController::class, 'afficher'])->middleware('throttle:120,1');

Route::middleware('droit:parents')->group(function () {
    Route::get('tuteurs', [TuteursController::class, 'lister']);
    Route::get('tuteurs/{tuteur}', [TuteursController::class, 'afficher']);
    Route::put('tuteurs/{tuteur}', [TuteursController::class, 'modifier']);
    // Lot 9c et décision 106 : code de 6 chiffres de l'espace parent, et « Voir le code »
    // (mot de passe redemandé, 10 affichages par heure et par personne).
    Route::post('tuteurs/{tuteur}/acces', [TuteursController::class, 'donnerAcces'])->middleware('throttle:30,1');
    Route::post('tuteurs/{tuteur}/code', [TuteursController::class, 'voirCode'])->middleware(['throttle:10,60,voir-code-parent', 'mdp.confirme']);
});

// Étape 2b : inscriptions et réinscriptions (décision 071) ; une inscription
// par élève et par année, garantie par la base.
Route::middleware('droit:inscriptions')->group(function () {
    Route::get('inscriptions', [InscriptionsController::class, 'lister']);
    Route::post('inscriptions', [InscriptionsController::class, 'creer']);
    Route::get('inscriptions/a-reinscrire', [InscriptionsController::class, 'aReinscrire']);
    // Étape 2c : changement de classe, départ, décisions de fin d'année (décision 072).
    Route::post('inscriptions/{inscription}/changer-classe', [ParcoursController::class, 'changerClasse']);
    Route::post('inscriptions/{inscription}/depart', [ParcoursController::class, 'enregistrerDepart']);
    Route::delete('inscriptions/{inscription}/depart', [ParcoursController::class, 'annulerDepart']);
    Route::put('classes/{classe}/decisions', [ParcoursController::class, 'decider']);
});

// Bulletin importé par le Super Admin et validé pour CETTE école (décision 081).
// Rien de validé : data = null, l'école garde le bulletin FRANCK SCHOOL.
Route::middleware(['droit:bulletins', 'throttle:120,1'])->group(function () {
    Route::get('modele-bulletin', [ModeleBulletinController::class, 'afficher']);
    Route::get('modele-bulletin/fond', [ModeleBulletinController::class, 'fond']);
});

// Étape 5a : frais de scolarité par niveau et journal (décision 084).
// Lire : administration ou secrétaire (« caisse »). Changer : administration.
Route::get('frais', [FraisController::class, 'lister'])->middleware('droit:frais.gerer,caisse');
Route::put('frais/{niveau}', [FraisController::class, 'fixer'])->whereNumber('niveau')->middleware('droit:frais.gerer');
Route::get('journal', [JournalController::class, 'lister'])->middleware('droit:journal.voir');
// Lot 9e : « Mon activité », les lignes de la personne connectée seulement.
Route::get('mon-journal', [JournalController::class, 'miennes'])->middleware('throttle:60,1');

// Étape 5b : encaisser un paiement et imprimer le reçu (décision 085), droit « caisse ».
// Chercher un élève et voir ses paiements sert aussi aux remboursements (décision 087).
Route::middleware('droit:caisse,remboursements')->prefix('caisse')->group(function () {
    Route::get('modes', [CaisseController::class, 'modes']);
    Route::get('eleves', [CaisseController::class, 'eleves']);
    Route::get('inscriptions/{inscription}', [CaisseController::class, 'situation']);
});
Route::middleware('droit:caisse')->prefix('caisse')->group(function () {
    Route::post('inscriptions/{inscription}/paiements', [CaisseController::class, 'encaisser'])->middleware('throttle:60,1');
    Route::get('recus/{recu}/pdf', [CaisseController::class, 'recu'])->middleware('throttle:60,1');
});

// Dépenses de l'école (décision 086), droit « depenses » : jamais effacées, annulées avec un motif.
Route::middleware('droit:depenses')->prefix('depenses')->group(function () {
    Route::get('options', [DepenseController::class, 'options']);
    Route::get('/', [DepenseController::class, 'lister']);
    Route::post('/', [DepenseController::class, 'enregistrer'])->middleware('throttle:30,1');
    Route::post('{depense}/annulation', [DepenseController::class, 'annuler'])->whereNumber('depense')->middleware('throttle:30,1');
    Route::get('{depense}/facture', [DepenseController::class, 'facture'])->whereNumber('depense')->middleware('throttle:120,1');
});

// Remboursements (décision 087) : demander et rendre l'argent (« remboursements »),
// approuver ou refuser (« remboursements.approuver », administration).
Route::prefix('remboursements')->group(function () {
    Route::get('/', [RemboursementController::class, 'lister'])->middleware('droit:remboursements,remboursements.approuver');
    Route::get('inscriptions/{inscription}/paiements', [RemboursementController::class, 'paiements'])->middleware('droit:remboursements');
    Route::post('/', [RemboursementController::class, 'demander'])->middleware(['droit:remboursements', 'throttle:30,1']);
    Route::post('{demande}/decision', [RemboursementController::class, 'decider'])->whereNumber('demande')
        ->middleware(['droit:remboursements.approuver', 'throttle:30,1']);
    Route::post('{demande}/execution', [RemboursementController::class, 'executer'])->whereNumber('demande')
        ->middleware(['droit:remboursements', 'throttle:30,1']);
});

// Clôture de caisse (décision 088) : compter les billets (« clotures »),
// commenter un écart (« journal.voir », administration).
Route::prefix('clotures')->group(function () {
    Route::get('/', [ClotureController::class, 'apercu'])->middleware('droit:clotures,journal.voir');
    Route::post('/', [ClotureController::class, 'cloturer'])->middleware(['droit:clotures', 'throttle:20,1']);
    Route::post('{cloture}/controle', [ClotureController::class, 'controler'])->whereNumber('cloture')
        ->middleware(['droit:journal.voir', 'throttle:30,1']);
});

// Parent : frais, paiements et reçus de SON enfant (sinon 404).
Route::get('parent/eleves', [ScolariteParentController::class, 'enfants'])->middleware('throttle:120,1');
Route::get('parent/eleves/{eleve}/scolarite', [ScolariteParentController::class, 'situation'])->middleware('throttle:120,1');
Route::get('parent/eleves/{eleve}/recus/{recu}/pdf', [ScolariteParentController::class, 'recu'])->middleware('throttle:30,1');

// Lot 8a : payer la scolarité en ligne (Nelsius, décision 098). Même règle : parent de CET élève.
Route::get('parent/eleves/{eleve}/paiement-en-ligne', [PaiementEnLigneParentController::class, 'etat'])->middleware('throttle:120,1');
Route::post('parent/eleves/{eleve}/paiement-en-ligne', [PaiementEnLigneParentController::class, 'demarrer'])->middleware('throttle:10,1');
Route::get('parent/paiements-en-ligne/{reference}', [PaiementEnLigneParentController::class, 'voir'])
    ->where('reference', 'FS-[0-9A-Z]{26}')->middleware('throttle:30,1');

// Clés Nelsius de l'école : administration seulement (changer la clé change le compte qui reçoit l'argent).
Route::middleware('droit:parametres.gerer')->prefix('parametres/paiement-en-ligne')->group(function () {
    Route::get('/', [PaiementEnLigneEcoleController::class, 'voir'])->middleware('throttle:60,1');
    // Lot 9d : action grave, le mot de passe est redemandé (mdp.confirme).
    Route::put('/', [PaiementEnLigneEcoleController::class, 'enregistrer'])->middleware(['throttle:10,1', 'mdp.confirme']);
    Route::delete('/', [PaiementEnLigneEcoleController::class, 'retirer'])->middleware(['throttle:10,1', 'mdp.confirme']);
});

// Lot 8b : l'école renouvelle son abonnement en ligne (compte Nelsius du propriétaire). Direction seulement.
Route::middleware('droit:parametres.gerer')->prefix('abonnement/en-ligne')->group(function () {
    Route::get('/', [AbonnementEnLigneController::class, 'voir'])->middleware('throttle:60,1');
    Route::post('/', [AbonnementEnLigneController::class, 'demarrer'])->middleware('throttle:10,1');
    Route::get('{reference}', [AbonnementEnLigneController::class, 'suivre'])
        ->where('reference', 'FS-ABO-[0-9A-Z]{26}')->middleware('throttle:30,1');
});

// Lot 6 : la cloche de chacun (décision 089). Pas de droit : chacun ne voit que SES messages.
Route::prefix('notifications')->middleware('throttle:120,1')->group(function () {
    Route::get('/', [NotificationController::class, 'lister']);
    Route::post('tout-lu', [NotificationController::class, 'toutLire']);
    Route::get('preferences', [NotificationController::class, 'preferences']);
    Route::put('preferences', [NotificationController::class, 'enregistrerPreferences']);
    Route::post('telephone', [NotificationController::class, 'abonner'])->middleware('throttle:10,1');
    Route::delete('telephone', [NotificationController::class, 'desabonner']);
    Route::post('{notification}/lue', [NotificationController::class, 'lire'])->whereUuid('notification');
    Route::post('{notification}/archiver', [NotificationController::class, 'archiver'])->whereUuid('notification');
});

// Assistant IA de la secrétaire (décision 112). L'IA n'écrit rien : seule la
// dernière route enregistre, avec le droit « inscriptions », après relecture.
Route::get('assistant', [AssistantController::class, 'etat']);
Route::post('assistant/question', [AssistantController::class, 'question'])->middleware('throttle:10,1,ia-question');
Route::middleware('droit:inscriptions')->group(function () {
    Route::post('assistant/fiche', [AssistantController::class, 'lireFiche'])->middleware('throttle:5,1,ia-fiche');
    Route::post('assistant/fiche/{demande}/enregistrer', [AssistantController::class, 'enregistrerFiche'])->whereNumber('demande')->middleware('throttle:10,1,ia-enregistrer');
});
