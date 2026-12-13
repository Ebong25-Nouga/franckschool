<?php

namespace App\Console\Commands;

use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Domaines\Evaluations\Actions\FermerSaisie;
use App\Socle\Ecole\EcoleCourante;
use Illuminate\Console\Command;
use Throwable;

/**
 * Chaque nuit à 00h05 (heure de Douala) : fin des dates de saisie des notes
 * (décision 083, partie 4). Pour chaque école, les élèves sans note reçoivent 0
 * et les relevés sont envoyés à l'administration (voir FermerSaisie).
 *
 * Relancer la commande ne change rien : seuls les relevés « en cours » sont traités.
 */
class FermerSaisieNotes extends Command
{
    protected $signature = 'notes:fermer-saisie';

    protected $description = 'Ferme la saisie des notes à la date de fin : 0 aux élèves sans note, relevés envoyés';

    public function handle(EcoleCourante $ecole, FermerSaisie $fermer): int
    {
        $echec = false;

        foreach (Etablissement::orderBy('id')->pluck('id') as $id) {
            // Une école en erreur n'empêche pas de fermer les suivantes.
            try {
                $bilan = $ecole->dans((int) $id, fn () => $fermer->executer());
            } catch (Throwable $e) {
                report($e);
                $this->error("École {$id} : erreur, reprise la nuit prochaine.");
                $echec = true;

                continue;
            }

            if ($bilan['releves'] > 0) {
                $this->line("École {$id} : {$bilan['releves']} relevé(s) envoyé(s), {$bilan['zeros']} zéro(s) automatique(s).");
            }

            if ($bilan['erreurs'] > 0) {
                $this->error("École {$id} : {$bilan['erreurs']} relevé(s) en erreur, repris la nuit prochaine.");
                $echec = true;
            }
        }

        return $echec ? self::FAILURE : self::SUCCESS;
    }
}
