<?php

namespace App\Domaines\Notifications\Actions;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Caisse\Actions\EnregistrerDepense;
use App\Domaines\Caisse\Modeles\DemandeRemboursement;
use App\Domaines\Caisse\Modeles\Paiement;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\PaiementEnLigne\Modeles\PaiementEnLigne;
use App\Domaines\Structure\Modeles\Classe;
use App\Domaines\Structure\Modeles\Matiere;
use App\Domaines\Structure\Modeles\PeriodeScolaire;
use App\Domaines\VieScolaire\Modeles\AbsenceRetard;
use App\Domaines\VieScolaire\Modeles\JustificationAbsence;
use Closure;

/**
 * Les moments de l'école où quelqu'un est prévenu (décision 089), avec le texte
 * du message. Un seul endroit pour les textes ; les actions appellent juste
 * la bonne méthode, dans leur transaction.
 */
final class PrevenirEcole
{
    public function __construct(private Notifier $notifier) {}

    /** Ex. « ABENA Luc était absent(e) en Mathématiques le 14/09/2026 (07:30 – 09:20). » */
    public function absence(AbsenceRetard $absence): void
    {
        $inscription = Inscription::with('eleve')->findOrFail($absence->inscription_id);
        $matiere = $absence->matiere_id ? Matiere::whereKey($absence->matiere_id)->value('nom') : null;
        $quand = $absence->date_absence->format('d/m/Y')
            .($absence->heure_debut ? ' ('.substr($absence->heure_debut, 0, 5).($absence->heure_fin ? ' – '.substr($absence->heure_fin, 0, 5) : '').')' : '');
        $retard = $absence->type === 'retard';
        $v = ['eleve' => $inscription->eleve->nomComplet(), 'matiere' => $matiere, 'quand' => $quand, 'minutes' => $absence->duree_minutes];

        $this->notifier->envoyer($this->notifier->parentsDe([$inscription->eleve_id]), $absence->type, 'absences',
            fn () => $retard ? __('Retard de :eleve', $v) : __('Absence de :eleve', $v),
            fn () => match (true) {
                $retard && $v['minutes'] && $matiere => __(':eleve était en retard de :minutes min en :matiere le :quand.', $v),
                $retard && $v['minutes'] => __(':eleve était en retard de :minutes min le :quand.', $v),
                $retard && $matiere => __(':eleve était en retard en :matiere le :quand.', $v),
                $retard => __(':eleve était en retard le :quand.', $v),
                $matiere !== null => __(':eleve était absent(e) en :matiere le :quand.', $v),
                default => __(':eleve était absent(e) le :quand.', $v),
            }.' '.__('Vous pouvez justifier depuis votre espace.'),
            '/parent/presences', $absence);
    }

    public function justificationRecue(JustificationAbsence $justification, AbsenceRetard $absence): void
    {
        $v = [
            'eleve' => Inscription::with('eleve')->findOrFail($absence->inscription_id)->eleve->nomComplet(),
            'date' => $absence->date_absence->format('d/m/Y'),
        ];

        $this->notifier->envoyer($this->notifier->ayantLeDroit('absences'), 'justification_recue', 'absences',
            fn () => __('Justification reçue pour :eleve', $v),
            fn () => __("Un parent a justifié l'absence du :date. À accepter ou refuser.", $v),
            '/secretariat/absences', $justification);
    }

    public function justificationTraitee(JustificationAbsence $justification, AbsenceRetard $absence): void
    {
        $inscription = Inscription::with('eleve')->findOrFail($absence->inscription_id);
        $v = ['eleve' => $inscription->eleve->nomComplet(), 'date' => $absence->date_absence->format('d/m/Y'), 'raison' => (string) $justification->motif_refus];
        $acceptee = $justification->statut === 'acceptee';

        $this->notifier->envoyer($this->notifier->parentsDe([$inscription->eleve_id]), 'justification_'.$justification->statut, 'absences',
            fn () => $acceptee ? __('Justification acceptée pour :eleve', $v) : __('Justification refusée pour :eleve', $v),
            fn () => $acceptee ? __("L'absence du :date est maintenant justifiée.", $v)
                : __("L'absence du :date reste non justifiée. Raison : :raison", $v),
            '/parent/presences', $justification);
    }

    /** Ex. « Paiement de 60 000 FCFA enregistré pour NGONO Marie (reçu REC-2026-00012). Merci. » */
    public function paiementRecu(Paiement $paiement, Inscription $inscription, string $numeroRecu): void
    {
        $v = ['eleve' => $inscription->eleve->nomComplet(), 'montant' => EnregistrerDepense::fcfa($paiement->montant), 'recu' => $numeroRecu];

        $this->notifier->envoyer($this->notifier->parentsDe([$inscription->eleve_id]), 'paiement_recu', 'paiements',
            fn () => __('Paiement reçu pour :eleve', $v),
            fn () => __('Paiement de :montant enregistré pour :eleve (reçu :recu). Merci.', $v),
            '/parent/paiements', $paiement);
    }

    /**
     * Lot 8a, pour la caisse : « Paiement en ligne de 10 000 FCFA reçu pour NGONO Marie ».
     * Argent en trop (scolarité déjà soldée) : dit clairement, à garder ou à rembourser.
     */
    public function paiementEnLigne(PaiementEnLigne $paiement, Inscription $inscription): void
    {
        $enTrop = $paiement->montant_en_trop > 0;
        $v = [
            'eleve' => $inscription->eleve->nomComplet(),
            'montant' => EnregistrerDepense::fcfa($paiement->montant),
            'en_trop' => EnregistrerDepense::fcfa((int) $paiement->montant_en_trop),
        ];

        $this->notifier->envoyer($this->notifier->ayantLeDroit('caisse'), 'paiement_en_ligne', 'paiements',
            fn () => $enTrop ? __('Paiement en ligne en trop pour :eleve', $v) : __('Paiement en ligne reçu pour :eleve', $v),
            fn () => $enTrop
                ? __('Paiement en ligne de :montant reçu pour :eleve. Attention : :en_trop en trop (scolarité déjà soldée). À garder pour plus tard ou à rembourser depuis Nelsius.', $v)
                : __('Paiement en ligne de :montant reçu pour :eleve, enregistré dans la caisse.', $v),
            '/secretariat/caisse', $paiement);
    }

    public function remboursementDemande(DemandeRemboursement $demande, string $eleve, Utilisateur $auteur): void
    {
        $v = ['montant' => EnregistrerDepense::fcfa($demande->montant), 'eleve' => $eleve, 'motif' => (string) $demande->motif];

        $this->notifier->envoyer($this->notifier->ayantLeDroit('remboursements.approuver', $auteur), 'remboursement_demande', 'paiements',
            fn () => __('Remboursement à décider'),
            fn () => __('Demande de :montant pour :eleve : :motif', $v),
            '/direction/remboursements', $demande);
    }

    public function releveSoumis(Matiere $matiere, PeriodeScolaire $periode, Utilisateur $auteur): void
    {
        $v = ['auteur' => $auteur->nomComplet(), 'matiere' => $matiere->nom, 'classe' => (string) Classe::whereKey($matiere->classe_id)->value('nom'), 'periode' => $periode->libelle];

        $this->notifier->envoyer($this->notifier->ayantLeDroit('notes.valider', $auteur), 'releve_soumis', 'notes',
            fn () => __('Notes à valider'),
            fn () => __(':auteur a envoyé les notes de :matiere (:classe, :periode).', $v),
            '/direction/notes', $matiere);
    }

    /** Changement de salle ou d'emploi du temps : les parents de la classe. */
    public function parentsDeLaClasse(Classe $classe, string $type, Closure $titre, Closure $texte): void
    {
        $eleves = Inscription::where('classe_id', $classe->id)->whereIn('statut', Inscription::STATUTS_EN_COURS)->pluck('eleve_id');

        $this->notifier->envoyer($this->notifier->parentsDe($eleves), $type, 'informations', $titre, $texte, '/parent/emploi-du-temps', $classe);
    }
}
