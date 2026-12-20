<?php

namespace App\Console\Commands;

use App\Domaines\PaiementEnLigne\Actions\ConfirmerPaiementEnLigne;
use App\Domaines\PaiementEnLigne\ClientNelsius;
use App\Domaines\PaiementEnLigne\Modeles\PaiementEnLigne;
use App\Domaines\Structure\Modeles\ParametresEtablissement;
use App\Socle\Ecole\EcoleCourante;
use Illuminate\Console\Command;
use Throwable;

/**
 * Toutes les heures : redemande à Nelsius l'état des paiements en ligne en attente ou
 * expirés des 3 derniers jours, et échoués de la dernière heure (B70). Si l'avis de Nelsius s'est perdu et que le
 * parent n'est pas revenu sur la page, l'argent est quand même encaissé, avec son reçu.
 * Se fait aussi pendant une pause (décision 099). Relancer ne crédite jamais deux fois.
 */
class VerifierPaiementsEnLigne extends Command
{
    /** Assez pour un parent qui valide son code très tard ; au-delà, l'école vérifie dans Nelsius. */
    private const JOURS = 3;

    /** On laisse d'abord au parent le temps de payer. */
    private const ATTENTE_MINUTES = 10;

    /** Un « échoué » peut encore réussir si le parent réessaie sur la même page Nelsius : 1 heure suffit. */
    private const ECHOUE_MINUTES = 60;

    /** Par école et par passage, pour ne pas surcharger Nelsius. */
    private const MAXIMUM = 200;

    /** Nelsius ne répond plus pour cette école : on passe à la suivante, nouvel essai dans une heure. */
    private const ERREURS_DE_SUITE = 3;

    protected $signature = 'paiements-en-ligne:verifier';

    protected $description = 'Redemande à Nelsius l\'état des paiements en ligne restés sans réponse';

    public function handle(EcoleCourante $ecole, ConfirmerPaiementEnLigne $confirmer): int
    {
        $echec = false;
        $parametres = $ecole->sansFiltre(fn () => ParametresEtablissement::orderBy('etablissement_id')->get())
            ->filter(fn (ParametresEtablissement $p) => $p->nelsiusConfigure());

        foreach ($parametres as $p) {
            $client = new ClientNelsius((string) $p->nelsius_cle_secrete);

            $ecole->dans($p->etablissement_id, function () use ($client, $confirmer, $p, &$echec) {
                // Les plus récents d'abord : ce sont ceux qu'un parent attend.
                $aVerifier = PaiementEnLigne::whereBetween('created_at', [now()->subDays(self::JOURS), now()->subMinutes(self::ATTENTE_MINUTES)])
                    ->where(fn ($q) => $q->whereIn('statut', ['en_attente', 'expire'])
                        ->orWhere(fn ($e) => $e->where('statut', 'echoue')->where('created_at', '>=', now()->subMinutes(self::ECHOUE_MINUTES))))
                    ->orderByDesc('id')->limit(self::MAXIMUM)->get();

                $erreurs = 0;
                foreach ($aVerifier as $paiement) {
                    if ($erreurs >= self::ERREURS_DE_SUITE) {
                        $this->error("École {$p->etablissement_id} : Nelsius ne répond pas, nouvel essai dans une heure.");
                        break;
                    }

                    // Un paiement en erreur (Nelsius injoignable…) n'empêche pas les suivants.
                    try {
                        $avant = $paiement->statut;
                        $apres = $confirmer->executer($paiement, $client->etat($paiement->reference))->statut;
                        $erreurs = 0;
                        if ($apres !== $avant) {
                            $this->line("École {$p->etablissement_id} : {$paiement->reference} {$avant} → {$apres}.");
                        }
                    } catch (Throwable $e) {
                        report($e);
                        $erreurs++;
                        $this->error("École {$p->etablissement_id} : {$paiement->reference} non vérifié, nouvel essai dans une heure.");
                        $echec = true;
                    }
                }
            });
        }

        return $echec ? self::FAILURE : self::SUCCESS;
    }
}
