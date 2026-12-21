<?php

namespace App\Domaines\Structure\Actions;

use App\Domaines\Structure\Modeles\PeriodeScolaire;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * L'administration fixe les dates de saisie des notes d'un trimestre (décision 083).
 *
 * Deux façons, au choix de l'école :
 *  - « sequence »  : Séquence 1 du 20/10 au 20/11, Séquence 2 du 21/11 au 15/12 ;
 *  - « trimestre » : une seule période, du 01/09 au 15/12, pour les deux séquences.
 * Le soir du dernier jour, la saisie se ferme d'elle-même (voir PeriodeScolaire).
 * Changer les dates d'un trimestre déjà fermé le rouvre : c'est voulu.
 */
class ReglerDatesSaisie
{
    /**
     * @param  array{saisie_par: string, debut?: string, fin?: string, sequences?: list<array{debut: string, fin: string}>}  $donnees
     */
    public function executer(PeriodeScolaire $trimestre, array $donnees): PeriodeScolaire
    {
        if ($trimestre->type !== 'trimestre') {
            throw new NotFoundHttpException;
        }

        $trimestre->loadMissing('annee');

        if (! $trimestre->annee->estModifiable()) {
            throw new ConflictHttpException(__('L\'année :libelle est archivée : ses dates ne changent plus.', ['libelle' => $trimestre->annee->libelle]));
        }

        return DB::transaction(function () use ($trimestre, $donnees) {
            $trimestre = PeriodeScolaire::whereKey($trimestre->id)->lockForUpdate()->firstOrFail();
            $sequences = PeriodeScolaire::where('parent_id', $trimestre->id)->where('type', 'sequence')
                ->orderBy('numero')->lockForUpdate()->get();

            if ($donnees['saisie_par'] === 'trimestre') {
                $this->verifierDebut($donnees['debut'], $trimestre, 'debut');
                $trimestre->update(['saisie_par' => 'trimestre', 'saisie_debut' => $donnees['debut'], 'saisie_fin' => $donnees['fin']]);
                $sequences->each->update(['saisie_debut' => null, 'saisie_fin' => null]);

                return $trimestre;
            }

            foreach ($sequences as $i => $sequence) {
                $this->verifierDebut($donnees['sequences'][$i]['debut'], $sequence, "sequences.{$i}.debut");
            }

            $trimestre->update(['saisie_par' => 'sequence', 'saisie_debut' => null, 'saisie_fin' => null]);

            foreach ($sequences as $i => $sequence) {
                $sequence->update(['saisie_debut' => $donnees['sequences'][$i]['debut'], 'saisie_fin' => $donnees['sequences'][$i]['fin']]);
            }

            return $trimestre;
        });
    }

    /** La saisie ne s'ouvre pas avant le début de la période : on ne note pas avant les cours. */
    private function verifierDebut(string $debut, PeriodeScolaire $periode, string $champ): void
    {
        if ($debut < $periode->date_debut->toDateString()) {
            throw ValidationException::withMessages([
                $champ => __('La saisie ne peut pas ouvrir avant le début (:libelle : :valeur).', ['libelle' => $periode->libelle, 'valeur' => $periode->date_debut->format('d/m/Y')]),
            ]);
        }
    }
}
