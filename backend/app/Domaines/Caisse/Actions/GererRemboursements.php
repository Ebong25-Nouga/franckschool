<?php

namespace App\Domaines\Caisse\Actions;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Caisse\Compteurs;
use App\Domaines\Caisse\Modeles\DemandeRemboursement;
use App\Domaines\Caisse\Modeles\ModePaiement;
use App\Domaines\Caisse\Modeles\Paiement;
use App\Domaines\Caisse\Modeles\Transaction;
use App\Domaines\Journal\Journaliser;
use App\Domaines\Notifications\Actions\PrevenirEcole;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * Remboursements (décision 087), en trois temps :
 *  1. demander : la secrétaire demande à rendre 20 000 FCFA sur un paiement
 *     de 60 000 FCFA, avec un motif ;
 *  2. décider : l'administration approuve ou refuse, avec un commentaire ;
 *  3. exécuter : la caisse rend l'argent → transaction « remboursement /
 *     sortie » numérotée, et le « payé » de l'élève baisse d'autant.
 * Un paiement ne peut jamais être rendu plus qu'il n'a rapporté.
 */
final class GererRemboursements
{
    /** MySQL peut abandonner une transaction bloquée (1213) : on la rejoue. */
    private const ESSAIS = 3;

    public function __construct(private Journaliser $journal, private Compteurs $compteurs, private PrevenirEcole $prevenir) {}

    /** Ce qu'on peut encore demander à rendre sur ce paiement. */
    public static function remboursable(Paiement $paiement): int
    {
        $retenu = (int) DemandeRemboursement::where('paiement_id', $paiement->id)
            ->whereIn('statut', DemandeRemboursement::STATUTS_RETENUS)->sum('montant');

        return max(0, $paiement->montant - $retenu);
    }

    public function demander(Utilisateur $auteur, Paiement $paiement, int $montant, string $motif): DemandeRemboursement
    {
        return DB::transaction(function () use ($auteur, $paiement, $montant, $motif) {
            // Verrou sur le paiement : deux demandes en même temps ne dépassent jamais son montant.
            $paiement = Paiement::whereKey($paiement->id)->lockForUpdate()->with('transaction', 'inscription.eleve')->firstOrFail();

            if ($paiement->transaction->statut !== 'validee') {
                throw new HttpException(409, __('Ce paiement n\'est pas valide : rien à rembourser.'));
            }

            $enCours = DemandeRemboursement::where('paiement_id', $paiement->id)->whereIn('statut', ['en_attente', 'approuvee'])->exists();
            if ($enCours) {
                throw ValidationException::withMessages(['paiement_id' => __('Une demande est déjà en cours pour ce paiement.')]);
            }

            $reste = self::remboursable($paiement);
            if ($montant > $reste) {
                throw ValidationException::withMessages(['montant' => $reste === 0
                    ? __('Ce paiement a déjà été entièrement remboursé.')
                    : __('Le montant dépasse ce qui peut être rendu sur ce paiement (:valeur).', ['valeur' => EnregistrerDepense::fcfa($reste)])]);
            }

            $demande = new DemandeRemboursement([
                'paiement_id' => $paiement->id, 'inscription_id' => $paiement->inscription_id, 'montant' => $montant, 'motif' => $motif,
            ]);
            $demande->statut = 'en_attente';
            $demande->demandee_par = $auteur->id;
            $demande->save();

            $this->journal->ecrire($auteur, 'creation', 'Remboursements', 'demande_remboursement', $demande->id,
                sprintf('Demande de remboursement de %s pour %s (paiement %s) : %s',
                    EnregistrerDepense::fcfa($montant), self::eleve($paiement), $paiement->transaction->numero, $motif),
                ['montant' => $montant, 'motif' => $motif, 'paiement' => $paiement->transaction->numero]);
            $this->prevenir->remboursementDemande($demande, self::eleve($paiement), $auteur);

            return $demande;
        }, self::ESSAIS);
    }

    public function decider(Utilisateur $auteur, DemandeRemboursement $demande, bool $approuver, string $commentaire): DemandeRemboursement
    {
        return DB::transaction(function () use ($auteur, $demande, $approuver, $commentaire) {
            $demande = DemandeRemboursement::whereKey($demande->id)->lockForUpdate()->with('paiement.transaction', 'inscription.eleve')->firstOrFail();

            if ($demande->demandee_par === $auteur->id) {
                throw new HttpException(403, __('Vous ne pouvez pas décider de votre propre demande.'));
            }
            if ($demande->statut !== 'en_attente') {
                throw new HttpException(409, __('Cette demande a déjà été décidée.'));
            }
            if ($approuver && $demande->paiement->transaction->statut !== 'validee') {
                throw new HttpException(409, __('Ce paiement a été annulé : il ne peut plus être remboursé.'));
            }

            $demande->statut = $approuver ? 'approuvee' : 'refusee';
            $demande->decidee_par = $auteur->id;
            $demande->decidee_le = now();
            $demande->commentaire_decision = $commentaire;
            $demande->save();

            $this->journal->ecrire($auteur, 'modification', 'Remboursements', 'demande_remboursement', $demande->id,
                sprintf('Remboursement de %s pour %s %s : %s', EnregistrerDepense::fcfa($demande->montant),
                    self::eleve($demande->paiement), $approuver ? 'approuvé' : 'refusé', $commentaire),
                ['avant' => ['statut' => 'en_attente'], 'apres' => ['statut' => $demande->statut], 'commentaire' => $commentaire]);

            return $demande;
        }, self::ESSAIS);
    }

    public function executer(Utilisateur $auteur, DemandeRemboursement $demande, string $codeMode, ?string $reference): DemandeRemboursement
    {
        $mode = ModePaiement::where('code', $codeMode)->where('actif', true)->firstOrFail();
        if ($mode->reference_obligatoire && $reference === null) {
            throw ValidationException::withMessages(['reference_externe' => __('Indiquez la référence de l\'opération (:libelle).', ['libelle' => $mode->libelle])]);
        }

        try {
            return DB::transaction(fn () => $this->rendre($auteur, $demande, $mode, $reference), self::ESSAIS);
        } catch (UniqueConstraintViolationException) {
            throw ValidationException::withMessages(['reference_externe' => __('Cette référence a déjà été enregistrée.')]);
        }
    }

    private function rendre(Utilisateur $auteur, DemandeRemboursement $demande, ModePaiement $mode, ?string $reference): DemandeRemboursement
    {
        // Verrou sur la demande : un double clic ne rend jamais l'argent deux fois.
        $demande = DemandeRemboursement::whereKey($demande->id)->lockForUpdate()
            ->with('paiement.transaction.annee', 'inscription.eleve')->firstOrFail();

        if ($demande->statut === 'executee') {
            throw new HttpException(409, __('Ce remboursement a déjà été fait.'));
        }
        if ($demande->statut !== 'approuvee') {
            throw new HttpException(409, __('Ce remboursement doit d\'abord être approuvé par l\'administration.'));
        }

        $origine = $demande->paiement->transaction;
        if ($origine->statut !== 'validee') {
            throw new HttpException(409, __('Ce paiement a été annulé : il ne peut plus être remboursé.'));
        }
        $transaction = new Transaction([
            'annee_scolaire_id' => $origine->annee_scolaire_id,
            'numero' => sprintf('TRX-%d-%05d', (int) substr($origine->annee->libelle, 0, 4), $this->compteurs->suivant('transaction', $origine->annee_scolaire_id)),
            'type' => 'remboursement', 'sens' => 'sortie', 'montant' => $demande->montant,
            'mode_paiement_id' => $mode->id, 'reference_externe' => $reference, 'statut' => 'validee',
        ]);
        $transaction->transaction_origine_id = $origine->id;
        $transaction->effectue_par = $auteur->id;
        $transaction->save();

        $demande->statut = 'executee';
        $demande->executee_par = $auteur->id;
        $demande->executee_le = now();
        $demande->transaction_id = $transaction->id;
        $demande->save();

        $this->journal->ecrire($auteur, 'modification', 'Remboursements', 'demande_remboursement', $demande->id,
            sprintf('%s rendus à %s (%s), %s', EnregistrerDepense::fcfa($demande->montant), self::eleve($demande->paiement),
                $transaction->numero, $mode->libelle),
            ['montant' => $demande->montant, 'mode' => $mode->code, 'reference' => $reference, 'transaction' => $transaction->numero,
                'paiement' => $origine->numero, 'avant' => ['statut' => 'approuvee'], 'apres' => ['statut' => 'executee']]);

        return $demande;
    }

    private static function eleve(Paiement $paiement): string
    {
        $eleve = $paiement->inscription->eleve;

        return mb_strtoupper($eleve->nom).' '.$eleve->prenom;
    }
}
