<?php

namespace App\Domaines\Plateforme\Actions;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Notifications\AvisHorsApplication;
use App\Domaines\Plateforme\Modeles\DemandeInscription;
use App\Domaines\Plateforme\Modeles\PaiementAbonnement;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Notification;
use Illuminate\Validation\ValidationException;

/**
 * Nelsius a donné l'état d'un paiement d'abonnement (lu par NOUS avec GET payments/{référence},
 * jamais cru depuis l'avis reçu). Lot 8b, décision 100.
 *
 *  - Renouvellement (FS-ABO-…) « completed » : l'abonnement est prolongé TOUT DE SUITE
 *    (ValiderPaiementAbonnement, comme une validation à la main), l'école et le propriétaire sont prévenus.
 *  - Inscription (FS-INS-…) « completed » : la demande passe « à vérifier » ; le propriétaire
 *    est prévenu et décide dans Demandes (valider = ouvrir l'école, refuser = rembourser).
 *  - « failed » : échoué. Un échoué peut encore réussir plus tard (même page Nelsius).
 *  - Montant différent : rien n'est crédité, une ligne d'avertissement est écrite.
 * Deux avis en même temps (webhook + page de retour) : verrous, le second trouve le travail fait.
 */
final class ConfirmerAbonnementEnLigne
{
    public function __construct(private ValiderPaiementAbonnement $valider) {}

    /** @param  array<string, mixed>  $etatNelsius */
    public function executer(string $reference, array $etatNelsius): void
    {
        if (($etatNelsius['reference'] ?? null) !== $reference) {
            Log::warning('Nelsius : la référence lue ne correspond pas.', ['reference' => $reference]);

            return;
        }

        $paiement = PaiementAbonnement::where('mode', 'en_ligne')->where('reference_externe', $reference)->first();
        if ($paiement !== null) {
            $this->renouvellement($paiement, $etatNelsius);

            return;
        }

        $demande = DemandeInscription::where('reference', $reference)->first();
        if ($demande !== null) {
            $this->inscription($demande, $etatNelsius);
        }
    }

    /** @param  array<string, mixed>  $etat */
    private function renouvellement(PaiementAbonnement $paiement, array $etat): void
    {
        if (! in_array($paiement->statut, ['en_attente', 'echoue'], true)) {
            return;
        }

        $statut = $etat['status'] ?? null;
        if ($statut === 'failed') {
            PaiementAbonnement::whereKey($paiement->id)->where('statut', 'en_attente')->update(['statut' => 'echoue']);

            return;
        }
        if ($statut !== 'completed' || ! self::bonMontant($etat, $paiement->montant, $paiement->reference_externe)) {
            return;
        }

        // Un « échoué » qui finit par réussir redevient « en attente » pour être validé.
        PaiementAbonnement::whereKey($paiement->id)->where('statut', 'echoue')->update(['statut' => 'en_attente']);

        try {
            $this->valider->executer($paiement->refresh(), Utilisateur::withTrashed()->findOrFail($paiement->saisi_par), 'Paiement en ligne vérifié auprès de Nelsius');
        } catch (ValidationException) {
            return; // déjà validé par l'autre avis arrivé au même moment
        }

        $paiement->load('etablissement:id,nom', 'plan:id,nom');
        self::prevenirProprietaire('Abonnement payé en ligne',
            "{$paiement->etablissement->nom} a payé ".self::fcfa($paiement->montant)." ({$paiement->plan->nom}, {$paiement->duree_mois} mois). L'abonnement est prolongé.",
            '/plateforme/paiements');
    }

    /** @param  array<string, mixed>  $etat */
    private function inscription(DemandeInscription $demande, array $etat): void
    {
        $payee = DB::transaction(function () use ($demande, $etat) {
            $demande = DemandeInscription::lockForUpdate()->findOrFail($demande->id);
            if (! in_array($demande->statut, DemandeInscription::EN_ATTENTE_DE_PAIEMENT, true)) {
                return null;
            }

            $statut = $etat['status'] ?? null;
            if ($statut === 'failed' && $demande->statut === 'paiement_en_cours') {
                $demande->forceFill(['statut' => 'echoue'])->save();
            }
            if ($statut !== 'completed' || ! self::bonMontant($etat, $demande->montant, $demande->reference)) {
                return null;
            }

            $demande->forceFill(['statut' => 'a_verifier', 'paye_le' => now()])->save();

            return $demande;
        });

        if ($payee !== null) {
            self::prevenirProprietaire('Nouvelle école inscrite et payée',
                "{$payee->nom_ecole} ({$payee->ville}) a payé ".self::fcfa($payee->montant).'. À vérifier dans Demandes : valider ou refuser.',
                '/plateforme/demandes');
        }
    }

    /** @param  array<string, mixed>  $etat */
    private static function bonMontant(array $etat, int $attendu, ?string $reference): bool
    {
        if ((int) ($etat['amount'] ?? 0) === $attendu) {
            return true;
        }
        Log::warning('Nelsius : montant différent, abonnement non crédité.', ['reference' => $reference]);

        return false;
    }

    /** E-mail (et téléphone si activé) aux comptes Super Admin : ils n'ont pas de cloche d'école. */
    private static function prevenirProprietaire(string $titre, string $texte, string $lien): void
    {
        try {
            $proprietaires = Utilisateur::where('est_super_admin', true)->where('statut', 'actif')->get();
            Notification::send($proprietaires, new AvisHorsApplication('paiements', $titre, $texte, $lien, 'FRANCK SCHOOL'));
        } catch (\Throwable $e) {
            report($e); // un message raté n'annule jamais le paiement
        }
    }

    private static function fcfa(int $montant): string
    {
        return number_format($montant, 0, ',', ' ').' FCFA';
    }
}
