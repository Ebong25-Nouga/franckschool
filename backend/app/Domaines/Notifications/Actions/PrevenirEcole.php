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

/**
 * Les moments de l'école où quelqu'un est prévenu (décision 089), avec le texte
 * du message. Un seul endroit pour les textes ; les actions appellent juste
 * la bonne méthode, dans leur transaction.
 */
final class PrevenirEcole
{
    public function __construct(private Notifier $notifier) {}

    /** Ex. « ABENA Luc : absent en Mathématiques le 14/09/2026 (07:30 – 09:20) ». */
    public function absence(AbsenceRetard $absence): void
    {
        $inscription = Inscription::with('eleve')->findOrFail($absence->inscription_id);
        $matiere = $absence->matiere_id ? Matiere::whereKey($absence->matiere_id)->value('nom') : null;
        $quand = $absence->date_absence->format('d/m/Y')
            .($absence->heure_debut ? ' ('.substr($absence->heure_debut, 0, 5).($absence->heure_fin ? ' – '.substr($absence->heure_fin, 0, 5) : '').')' : '');
        $quoi = $absence->type === 'retard'
            ? 'en retard'.($absence->duree_minutes ? " de {$absence->duree_minutes} min" : '')
            : 'absent(e)';
        $eleve = $inscription->eleve->nomComplet();

        $this->notifier->envoyer($this->notifier->parentsDe([$inscription->eleve_id]), $absence->type, 'absences',
            $absence->type === 'retard' ? "Retard de {$eleve}" : "Absence de {$eleve}",
            "{$eleve} était {$quoi}".($matiere ? " en {$matiere}" : '')." le {$quand}. Vous pouvez justifier depuis votre espace.",
            '/parent/presences', $absence);
    }

    public function justificationRecue(JustificationAbsence $justification, AbsenceRetard $absence): void
    {
        $eleve = Inscription::with('eleve')->findOrFail($absence->inscription_id)->eleve->nomComplet();

        $this->notifier->envoyer($this->notifier->ayantLeDroit('absences'), 'justification_recue', 'absences',
            "Justification reçue pour {$eleve}",
            "Un parent a justifié l'absence du {$absence->date_absence->format('d/m/Y')}. À accepter ou refuser.",
            '/secretariat/absences', $justification);
    }

    public function justificationTraitee(JustificationAbsence $justification, AbsenceRetard $absence): void
    {
        $inscription = Inscription::with('eleve')->findOrFail($absence->inscription_id);
        $eleve = $inscription->eleve->nomComplet();
        $date = $absence->date_absence->format('d/m/Y');
        $acceptee = $justification->statut === 'acceptee';

        $this->notifier->envoyer($this->notifier->parentsDe([$inscription->eleve_id]), 'justification_'.$justification->statut, 'absences',
            $acceptee ? "Justification acceptée pour {$eleve}" : "Justification refusée pour {$eleve}",
            $acceptee ? "L'absence du {$date} est maintenant justifiée."
                : "L'absence du {$date} reste non justifiée. Raison : {$justification->motif_refus}",
            '/parent/presences', $justification);
    }

    /** Ex. « Paiement de 60 000 FCFA reçu pour NGONO Marie (reçu REC-2026-00012) ». */
    public function paiementRecu(Paiement $paiement, Inscription $inscription, string $numeroRecu): void
    {
        $eleve = $inscription->eleve->nomComplet();

        $this->notifier->envoyer($this->notifier->parentsDe([$inscription->eleve_id]), 'paiement_recu', 'paiements',
            "Paiement reçu pour {$eleve}",
            'Paiement de '.EnregistrerDepense::fcfa($paiement->montant)." enregistré pour {$eleve} (reçu {$numeroRecu}). Merci.",
            '/parent/paiements', $paiement);
    }

    /**
     * Lot 8a, pour la caisse : « Paiement en ligne de 10 000 FCFA reçu pour NGONO Marie ».
     * Argent en trop (scolarité déjà soldée) : dit clairement, à garder ou à rembourser.
     */
    public function paiementEnLigne(PaiementEnLigne $paiement, Inscription $inscription): void
    {
        $eleve = $inscription->eleve->nomComplet();
        $texte = 'Paiement en ligne de '.EnregistrerDepense::fcfa($paiement->montant)." reçu pour {$eleve}, enregistré dans la caisse.";

        if ($paiement->montant_en_trop > 0) {
            $texte = 'Paiement en ligne de '.EnregistrerDepense::fcfa($paiement->montant)." reçu pour {$eleve}. Attention : "
                .EnregistrerDepense::fcfa($paiement->montant_en_trop).' en trop (scolarité déjà soldée). À garder pour plus tard ou à rembourser depuis Nelsius.';
        }

        $this->notifier->envoyer($this->notifier->ayantLeDroit('caisse'), 'paiement_en_ligne', 'paiements',
            $paiement->montant_en_trop > 0 ? "Paiement en ligne en trop pour {$eleve}" : "Paiement en ligne reçu pour {$eleve}",
            $texte, '/secretariat/caisse', $paiement);
    }

    public function remboursementDemande(DemandeRemboursement $demande, string $eleve, Utilisateur $auteur): void
    {
        $this->notifier->envoyer($this->notifier->ayantLeDroit('remboursements.approuver', $auteur), 'remboursement_demande', 'paiements',
            'Remboursement à décider',
            'Demande de '.EnregistrerDepense::fcfa($demande->montant)." pour {$eleve} : {$demande->motif}",
            '/direction/remboursements', $demande);
    }

    public function releveSoumis(Matiere $matiere, PeriodeScolaire $periode, Utilisateur $auteur): void
    {
        $classe = Classe::whereKey($matiere->classe_id)->value('nom');

        $this->notifier->envoyer($this->notifier->ayantLeDroit('notes.valider', $auteur), 'releve_soumis', 'notes',
            'Notes à valider',
            "{$auteur->nomComplet()} a envoyé les notes de {$matiere->nom} ({$classe}, {$periode->libelle}).",
            '/direction/notes', $matiere);
    }

    /** Changement de salle ou d'emploi du temps : les parents de la classe. */
    public function parentsDeLaClasse(Classe $classe, string $type, string $titre, string $texte): void
    {
        $eleves = Inscription::where('classe_id', $classe->id)->whereIn('statut', Inscription::STATUTS_EN_COURS)->pluck('eleve_id');

        $this->notifier->envoyer($this->notifier->parentsDe($eleves), $type, 'informations', $titre, $texte, '/parent/emploi-du-temps', $classe);
    }
}
