<?php

namespace App\Domaines\Structure\Actions;

use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Socle\Temps\HeureLocale;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

/**
 * « Définir comme année active » : l'année en préparation devient active,
 * l'année active est archivée (ses données restent consultables, rien n'est
 * supprimé). Possible seulement après la fin de l'année en cours.
 */
class ActiverAnneeScolaire
{
    public function executer(AnneeScolaire $annee): AnneeScolaire
    {
        return DB::transaction(function () use ($annee) {
            $annee = AnneeScolaire::whereKey($annee->id)->lockForUpdate()->firstOrFail();

            if ($annee->statut !== 'preparation') {
                throw new ConflictHttpException(__('Seule l\'année en préparation peut devenir l\'année active.'));
            }

            $active = AnneeScolaire::where('statut', 'active')->lockForUpdate()->first();

            if ($active !== null) {
                if ($active->date_fin->toDateString() >= HeureLocale::aujourdhui()) {
                    throw new ConflictHttpException(__('Possible après la fin de l\'année en cours (:valeur).', ['valeur' => $active->date_fin->format('d/m/Y')]));
                }

                $active->update(['statut' => 'archivee']);
            }

            $annee->update(['statut' => 'active']);

            return $annee->load('periodes');
        });
    }
}
