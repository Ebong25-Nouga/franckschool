<?php

namespace App\Domaines\Caisse\Actions;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Caisse\Compteurs;
use App\Domaines\Caisse\Modeles\FraisScolaire;
use App\Domaines\Caisse\Modeles\ModePaiement;
use App\Domaines\Caisse\Modeles\Paiement;
use App\Domaines\Caisse\Modeles\Transaction;
use App\Domaines\Caisse\RepartitionPaiements;
use App\Domaines\Caisse\SituationEleve;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\Journal\Journaliser;
use App\Domaines\Notifications\Actions\PrevenirEcole;
use App\Domaines\PaiementEnLigne\Modeles\PaiementEnLigne;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * Encaisser un paiement (étape 5b, décision 085) : le SEUL chemin d'entrée
 * de l'argent des familles, au guichet aujourd'hui, en ligne au lot 8.
 *
 * Exemple : 40 000 FCFA en espèces pour NGONO Marie, payés par sa maman.
 *  1. La même clé de double clic déjà vue → on rend le paiement déjà fait.
 *  2. L'inscription est verrouillée : deux encaissements du même élève passent
 *     l'un après l'autre (le reste à payer ne peut pas être dépassé).
 *  3. Plus que le reste à payer → refusé.
 *  4. Numéros de transaction et de reçu pris dans compteurs, ligne verrouillée.
 *  5. Répartition sur les tranches (la plus ancienne d'abord), reçu, journal.
 * Tout dans une transaction : rien n'est gardé si une étape échoue.
 *
 * @phpstan-type Donnees array{montant: int, mode: string, reference_externe: ?string, payeur_nom: string, payeur_telephone: ?string, cle_idempotence: string}
 */
final class EncaisserPaiement
{
    public function __construct(private Journaliser $journal, private Compteurs $compteurs, private PrevenirEcole $prevenir) {}

    /** @param  Donnees  $d */
    public function executer(Utilisateur $auteur, Inscription $inscription, array $d): Paiement
    {
        try {
            return $this->encaisser($auteur, $inscription, $d);
        } catch (UniqueConstraintViolationException $erreur) {
            // Deux envois exactement en même temps avec la même clé : le second retrouve le premier.
            return $this->dejaFait($d['cle_idempotence'], $inscription, $d['montant'])
                ?? throw ValidationException::withMessages(['reference_externe' => __('Cette référence de paiement a déjà été enregistrée.')]);
        }
    }

    /** @param  Donnees  $d */
    private function encaisser(Utilisateur $auteur, Inscription $inscription, array $d): Paiement
    {
        // 3 essais : MySQL peut abandonner une transaction bloquée (erreur 1213).
        return DB::transaction(function () use ($auteur, $inscription, $d) {
            // Le verrou d'abord, sans aucune lecture avant : MySQL fige sa « photo » des données
            // à la première lecture simple. Lire avant le verrou ferait manquer un paiement
            // fait au même instant pour le même élève (et il pourrait payer plus que les frais).
            $inscription = Inscription::whereKey($inscription->id)->lockForUpdate()->with('classe', 'eleve', 'annee')->firstOrFail();

            // Même clé déjà enregistrée (double clic, ou arrivée pendant l'attente) : on rend le paiement déjà fait.
            if (($deja = $this->dejaFait($d['cle_idempotence'], $inscription, $d['montant'])) !== null) {
                return $deja;
            }

            if (! in_array($inscription->statut, Inscription::STATUTS_EN_COURS, true)) {
                throw new HttpException(409, __('Cet élève n\'est plus inscrit cette année : pas d\'encaissement.'));
            }

            $frais = FraisScolaire::where('annee_scolaire_id', $inscription->annee_scolaire_id)
                ->where('niveau_id', $inscription->classe->niveau_id)->where('type', 'scolarite')
                ->with('echeances')->lockForUpdate()->first()
                ?? throw new HttpException(409, __('Les frais de ce niveau ne sont pas encore fixés par l\'administration.'));

            $mode = ModePaiement::where('code', $d['mode'])->where('actif', true)->firstOrFail();

            if ($mode->reference_obligatoire && ($d['reference_externe'] ?? null) === null) {
                throw ValidationException::withMessages(['reference_externe' => __('Indiquez la référence de l\'opération (:libelle).', ['libelle' => $mode->libelle])]);
            }

            // Tout ce qui a été payé pour la scolarité de l'année, même avant un changement de classe.
            $dejaPaye = SituationEleve::payeScolarite($inscription);
            $reste = $frais->montant_total - $dejaPaye;

            if ($reste <= 0) {
                throw ValidationException::withMessages(['montant' => __('Cet élève a déjà tout payé.')]);
            }

            if ($d['montant'] > $reste) {
                throw ValidationException::withMessages(['montant' => __('Le montant dépasse le reste à payer (:valeur).', ['valeur' => self::fcfa($reste)])]);
            }

            // Un paiement en ligne en cours (moins de 15 minutes) garde sa part : le guichet ne peut pas
            // la payer une deuxième fois (exemple : reste 10 000, 6 000 en ligne → 4 000 au plus au guichet).
            // Pas pour le paiement en ligne lui-même, qui est confirmé ici.
            if ($d['mode'] !== 'en_ligne') {
                $enLigne = (int) PaiementEnLigne::where('inscription_id', $inscription->id)->reservant()->sum('montant');
                if ($enLigne > 0 && $d['montant'] > $reste - $enLigne) {
                    throw ValidationException::withMessages(['montant' => $reste - $enLigne <= 0
                        ? __('Un paiement en ligne de :valeur est en cours et couvre tout le reste. Réessayez dans 15 minutes.', ['valeur' => self::fcfa($enLigne)])
                        : __('Un paiement en ligne de :valeur est en cours : vous pouvez encaisser au plus :valeur2.', ['valeur' => self::fcfa($enLigne), 'valeur2' => self::fcfa($reste - $enLigne)])]);
                }
            }

            $annee = (int) substr($inscription->annee->libelle, 0, 4);
            $transaction = new Transaction([
                'annee_scolaire_id' => $inscription->annee_scolaire_id,
                'numero' => sprintf('TRX-%d-%05d', $annee, $this->compteurs->suivant('transaction', $inscription->annee_scolaire_id)),
                'type' => 'recette', 'sens' => 'entree', 'montant' => $d['montant'], 'mode_paiement_id' => $mode->id,
                'reference_externe' => $d['reference_externe'] ?? null, 'statut' => 'validee', 'cle_idempotence' => $d['cle_idempotence'],
            ]);
            $transaction->effectue_par = $auteur->id;
            $transaction->save();

            $paiement = Paiement::create([
                'transaction_id' => $transaction->id, 'inscription_id' => $inscription->id, 'frais_scolaire_id' => $frais->id,
                'montant' => $d['montant'], 'payeur_nom' => $d['payeur_nom'], 'payeur_telephone' => $d['payeur_telephone'] ?? null,
                // Figés pour le reçu : un changement de prix plus tard ne change pas ce qui est imprimé.
                'total_du' => $frais->montant_total, 'reste_apres' => $reste - $d['montant'],
            ]);

            foreach (RepartitionPaiements::repartir($frais, $dejaPaye, $d['montant']) as $part) {
                $paiement->repartition()->create($part);
            }

            $recu = $paiement->recu()->create([
                'numero' => sprintf('REC-%d-%05d', $annee, $this->compteurs->suivant('recu', $inscription->annee_scolaire_id)),
                'statut' => 'valide',
            ]);
            $this->prevenir->paiementRecu($paiement, $inscription, $recu->numero);

            $eleve = $inscription->eleve;
            $this->journal->ecrire($auteur, 'encaissement', 'Caisse', 'paiement', $paiement->id,
                sprintf('%s reçus pour %s %s (%s), %s — reste %s', self::fcfa($d['montant']), mb_strtoupper($eleve->nom), $eleve->prenom,
                    $inscription->classe->nom, $mode->libelle, self::fcfa($reste - $d['montant'])),
                ['montant' => $d['montant'], 'mode' => $mode->code, 'reference' => $d['reference_externe'] ?? null,
                    'avant' => ['paye' => $dejaPaye], 'apres' => ['paye' => $dejaPaye + $d['montant']], 'transaction' => $transaction->numero]);

            return $paiement;
        }, 3);
    }

    private function dejaFait(string $cle, Inscription $inscription, int $montant): ?Paiement
    {
        $transaction = Transaction::where('cle_idempotence', $cle)->with('paiement')->first();

        if ($transaction === null) {
            return null;
        }

        if ($transaction->paiement?->inscription_id !== $inscription->id || $transaction->montant !== $montant) {
            throw new HttpException(409, __('Cet envoi a déjà servi pour un autre paiement. Rechargez la page.'));
        }

        return $transaction->paiement;
    }

    private static function fcfa(int $montant): string
    {
        return number_format($montant, 0, ',', ' ').' FCFA';
    }
}
