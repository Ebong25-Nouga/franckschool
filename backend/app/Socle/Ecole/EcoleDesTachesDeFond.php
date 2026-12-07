<?php

namespace App\Socle\Ecole;

use Illuminate\Queue\Events\JobProcessing;
use Illuminate\Support\Facades\Event;
use Illuminate\Support\Facades\Queue;

/**
 * L'école voyage avec chaque tâche de fond (envoi de bulletins, rappels...).
 *
 * - Au moment où la tâche est mise en file, l'école courante est écrite dans
 *   la tâche.
 * - Quand un travailleur exécute la tâche, il repart d'une école vide (Laravel
 *   oublie les objets « scoped » entre deux tâches), puis fixe l'école écrite.
 * - Une tâche lancée hors de toute école ne voit aucune donnée d'école.
 */
final class EcoleDesTachesDeFond
{
    public const CLE = 'etablissement_id_courant';

    public static function brancher(): void
    {
        Queue::createPayloadUsing(fn () => [
            self::CLE => app(EcoleCourante::class)->id(),
        ]);

        Event::listen(JobProcessing::class, function (JobProcessing $evenement) {
            $etablissementId = $evenement->job->payload()[self::CLE] ?? null;

            if ($etablissementId === null) {
                return;
            }

            $ecole = app(EcoleCourante::class);

            // File « sync » : la tâche tourne dans la demande elle-même, déjà dans cette école.
            if ($ecole->id() === (int) $etablissementId) {
                return;
            }

            $ecole->fixer((int) $etablissementId);
        });
    }
}
