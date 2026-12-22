<?php

namespace App\Providers;

use App\Domaines\Acces\DroitsEffectifs;
use App\Domaines\Acces\Modeles\CodeConnexion;
use App\Domaines\Acces\Modeles\LienActivation;
use App\Domaines\Acces\Modeles\Permission;
use App\Domaines\Acces\Modeles\Role;
use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Acces\Modeles\ValidationConnexion;
use App\Domaines\Bulletins\Lecture\LecteurBulletin;
use App\Domaines\Bulletins\Lecture\LecteurTesseract;
use App\Domaines\Bulletins\Modeles\Bulletin;
use App\Domaines\Bulletins\Modeles\BulletinLigne;
use App\Domaines\Bulletins\Modeles\ModeleBulletin;
use App\Domaines\Caisse\Modeles\CategorieDepense;
use App\Domaines\Caisse\Modeles\ClotureCaisse;
use App\Domaines\Caisse\Modeles\DemandeRemboursement;
use App\Domaines\Caisse\Modeles\Depense;
use App\Domaines\Caisse\Modeles\EcheancePaiement;
use App\Domaines\Caisse\Modeles\FraisScolaire;
use App\Domaines\Caisse\Modeles\ModePaiement;
use App\Domaines\Caisse\Modeles\Paiement;
use App\Domaines\Caisse\Modeles\PaiementEcheance;
use App\Domaines\Caisse\Modeles\Recu;
use App\Domaines\Caisse\Modeles\Transaction;
use App\Domaines\Eleves\Modeles\ChangementClasse;
use App\Domaines\Eleves\Modeles\Eleve;
use App\Domaines\Eleves\Modeles\EleveTuteur;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\Eleves\Modeles\Tuteur;
use App\Domaines\Enseignants\Modeles\Professeur;
use App\Domaines\Enseignants\Modeles\ProfesseurMatiere;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Domaines\Evaluations\Modeles\Evaluation;
use App\Domaines\Evaluations\Modeles\HistoriqueNote;
use App\Domaines\Evaluations\Modeles\Note;
use App\Domaines\IA\Modeles\IaAcces;
use App\Domaines\IA\Modeles\IaDemande;
use App\Domaines\Journal\Modeles\JournalActivite;
use App\Domaines\Notifications\Modeles\Notification;
use App\Domaines\PaiementEnLigne\Modeles\PaiementEnLigne;
use App\Domaines\Plateforme\Modeles\Abonnement;
use App\Domaines\Plateforme\Modeles\ConfigurationPlateforme;
use App\Domaines\Plateforme\Modeles\DemandeInscription;
use App\Domaines\Plateforme\Modeles\HistoriqueAbonnement;
use App\Domaines\Plateforme\Modeles\PaiementAbonnement;
use App\Domaines\Plateforme\Modeles\PlanAbonnement;
use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Domaines\Structure\Modeles\Classe;
use App\Domaines\Structure\Modeles\Matiere;
use App\Domaines\Structure\Modeles\Niveau;
use App\Domaines\Structure\Modeles\ParametresEtablissement;
use App\Domaines\Structure\Modeles\PeriodeScolaire;
use App\Domaines\Structure\Modeles\Serie;
use App\Domaines\VieScolaire\Modeles\AbsenceRetard;
use App\Domaines\VieScolaire\Modeles\Appel;
use App\Domaines\VieScolaire\Modeles\AppelSignalement;
use App\Domaines\VieScolaire\Modeles\Cours;
use App\Domaines\VieScolaire\Modeles\JustificationAbsence;
use App\Domaines\VieScolaire\Modeles\Pause;
use App\Socle\Ecole\EcoleCourante;
use App\Socle\Ecole\EcoleDesTachesDeFond;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\Relation;
use Illuminate\Database\Events\QueryExecuted;
use Illuminate\Database\Events\TransactionRolledBack;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\ServiceProvider;
use RuntimeException;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Nom stable enregistré dans les colonnes « *_type » des relations
     * polymorphiques (jetons Sanctum, notifications, journaux…), à la place
     * du nom complet de la classe PHP. Déplacer ou renommer une classe ne
     * rend donc plus les données illisibles : seule la valeur de droite change.
     *
     * Ces noms sont écrits en base : ne jamais modifier un nom existant.
     * Tout nouveau modèle doit être ajouté ici (un test le vérifie).
     */
    public const CORRESPONDANCE_MODELES = [
        'utilisateur' => Utilisateur::class,
        'validation_connexion' => ValidationConnexion::class,
        'etablissement' => Etablissement::class,
        'role' => Role::class,
        'permission' => Permission::class,
        'parametres_etablissement' => ParametresEtablissement::class,
        'annee_scolaire' => AnneeScolaire::class,
        'periode_scolaire' => PeriodeScolaire::class,
        'niveau' => Niveau::class,
        'serie' => Serie::class,
        'classe' => Classe::class,
        'matiere' => Matiere::class,
        'professeur' => Professeur::class,
        'professeur_matiere' => ProfesseurMatiere::class,
        'cours' => Cours::class,
        'eleve' => Eleve::class,
        'tuteur' => Tuteur::class,
        'eleve_tuteur' => EleveTuteur::class,
        'inscription' => Inscription::class,
        'changement_classe' => ChangementClasse::class,
        'pause' => Pause::class,
        'appel' => Appel::class,
        'appel_signalement' => AppelSignalement::class,
        'absence_retard' => AbsenceRetard::class,
        'justification_absence' => JustificationAbsence::class,
        'evaluation' => Evaluation::class,
        'note' => Note::class,
        'historique_note' => HistoriqueNote::class,
        'modele_bulletin' => ModeleBulletin::class,
        'bulletin' => Bulletin::class,
        'bulletin_ligne' => BulletinLigne::class,
        'frais_scolaire' => FraisScolaire::class,
        'echeance_paiement' => EcheancePaiement::class,
        'mode_paiement' => ModePaiement::class,
        'transaction' => Transaction::class,
        'paiement' => Paiement::class,
        'paiement_echeance' => PaiementEcheance::class,
        'paiement_en_ligne' => PaiementEnLigne::class,
        'recu' => Recu::class,
        'categorie_depense' => CategorieDepense::class,
        'depense' => Depense::class,
        'demande_remboursement' => DemandeRemboursement::class,
        'cloture_caisse' => ClotureCaisse::class,
        'ia_acces' => IaAcces::class,
        'ia_demande' => IaDemande::class,
        'journal_activite' => JournalActivite::class,
        'notification' => Notification::class,
        'plan_abonnement' => PlanAbonnement::class,
        'paiement_abonnement' => PaiementAbonnement::class,
        'configuration_plateforme' => ConfigurationPlateforme::class,
        'abonnement' => Abonnement::class,
        'historique_abonnement' => HistoriqueAbonnement::class,
        'lien_activation' => LienActivation::class,
        'code_connexion' => CodeConnexion::class,
        'demande_inscription' => DemandeInscription::class,
    ];

    public function register(): void
    {
        // Une école courante par demande (ou par tâche en file d'attente), jamais partagée.
        $this->app->scoped(EcoleCourante::class);

        // Droits calculés gardés en mémoire le temps d'une demande ou d'une tâche.
        $this->app->scoped(DroitsEffectifs::class);

        // Lecture des bulletins importés : Tesseract, installé sur le serveur (décision 081).
        $this->app->bind(LecteurBulletin::class, LecteurTesseract::class);
    }

    /**
     * En ligne, FRONTEND_URL doit être l'adresse publique du site : oubliée, elle vaut
     * « localhost » et les liens d'activation, les e-mails et les cookies seraient faux.
     */
    public static function exigerAdresseDuSite(bool $enLigne, ?string $adresse): void
    {
        $hote = strtolower((string) parse_url((string) $adresse, PHP_URL_HOST));
        if ($enLigne && ($hote === '' || in_array($hote, ['localhost', '127.0.0.1', '0.0.0.0', '[::1]'], true) || str_ends_with($hote, '.localhost'))) {
            throw new RuntimeException('FRONTEND_URL manque dans .env : mettez l\'adresse publique du site (ex. https://franckschool.cm).');
        }
    }

    public function boot(): void
    {
        // Pas pendant les commandes : « composer install » passe ici avant que .env existe.
        self::exigerAdresseDuSite($this->app->isProduction() && ! $this->app->runningInConsole(), config('app.frontend_url'));

        // En développement : erreur si un champ non autorisé est rempli en masse,
        // ou si une relation est chargée ligne par ligne sans le savoir.
        Model::shouldBeStrict(! $this->app->isProduction());

        // Tout modèle utilisé dans une relation polymorphique doit avoir un nom
        // stable : un modèle absent de la liste provoque une erreur immédiate.
        Relation::enforceMorphMap(self::CORRESPONDANCE_MODELES);

        // Jamais de droit périmé : toute écriture sur une table de droits, ou
        // toute transaction annulée, efface les droits gardés en mémoire.
        DB::listen(function (QueryExecuted $requete) {
            if ($this->app->resolved(DroitsEffectifs::class) && DroitsEffectifs::requeteModifieLesDroits($requete->sql)) {
                $this->app->make(DroitsEffectifs::class)->oublier();
            }
        });
        Event::listen(TransactionRolledBack::class, function () {
            if ($this->app->resolved(DroitsEffectifs::class)) {
                $this->app->make(DroitsEffectifs::class)->oublier();
            }
        });

        // Chaque tâche de fond retrouve l'école dans laquelle elle a été lancée.
        EcoleDesTachesDeFond::brancher();
    }
}
