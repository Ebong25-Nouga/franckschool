<?php

namespace App\Console\Commands;

use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Domaines\Plateforme\Actions\VerifierEcheances;
use Illuminate\Console\Command;
use Throwable;

/**
 * Chaque nuit à 00h20 (heure de Douala) : rappels avant la fin de l'abonnement,
 * jours en plus, puis blocage (décision 094). Relancer le même jour ne change rien.
 */
class VerifierEcheancesAbonnements extends Command
{
    protected $signature = 'abonnements:echeances';

    protected $description = 'Rappels de fin d\'abonnement, jours en plus, puis blocage des écoles non payées';

    public function handle(VerifierEcheances $verifier): int
    {
        $echec = false;

        foreach (Etablissement::whereIn('statut', ['actif', 'suspendu'])->orderBy('id')->pluck('id') as $id) {
            // Une école en erreur n'empêche pas de traiter les suivantes.
            try {
                $fait = $verifier->executer((int) $id);
            } catch (Throwable $e) {
                report($e);
                $this->error("École {$id} : erreur, reprise la nuit prochaine.");
                $echec = true;

                continue;
            }

            if ($fait !== null) {
                $this->line("École {$id} : {$fait}.");
            }
        }

        return $echec ? self::FAILURE : self::SUCCESS;
    }
}
