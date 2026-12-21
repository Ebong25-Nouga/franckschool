<?php

namespace App\Domaines\Structure\Actions;

use App\Domaines\Structure\CalendrierDesSequences;
use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Domaines\Structure\Modeles\PeriodeScolaire;
use App\Socle\Temps\HeureLocale;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

/**
 * Change les dates des séquences d'une année active ou en préparation
 * (page « Années scolaires »). Une séquence terminée (date de fin passée, à
 * Douala) ne change plus. Les dates des trimestres et de l'année suivent.
 */
class ModifierDatesSequences
{
    /** @param  list<array{debut: string, fin: string}>  $sequences */
    public function executer(AnneeScolaire $annee, array $sequences): AnneeScolaire
    {
        if (! $annee->estModifiable()) {
            throw new ConflictHttpException(__('L\'année :libelle est archivée : ses dates ne changent plus.', ['libelle' => $annee->libelle]));
        }

        CalendrierDesSequences::verifier($annee->libelle, $sequences);

        return DB::transaction(function () use ($annee, $sequences) {
            $actuelles = $annee->sequences()->lockForUpdate()->get();
            $this->verifierSequencesTerminees($actuelles->all(), $sequences);
            $this->verifierApresLAnneeActive($annee, $sequences);

            foreach ($actuelles as $i => $sequence) {
                $sequence->update(['date_debut' => $sequences[$i]['debut'], 'date_fin' => $sequences[$i]['fin']]);
            }

            foreach ($annee->trimestres()->get() as $trimestre) {
                $premiere = ($trimestre->numero - 1) * PeriodeScolaire::SEQUENCES_PAR_TRIMESTRE;
                $trimestre->update([
                    'date_debut' => $sequences[$premiere]['debut'],
                    'date_fin' => $sequences[$premiere + PeriodeScolaire::SEQUENCES_PAR_TRIMESTRE - 1]['fin'],
                ]);
            }

            $annee->update(['date_debut' => $sequences[0]['debut'], 'date_fin' => $sequences[5]['fin']]);

            return $annee->load('periodes');
        });
    }

    /**
     * @param  list<PeriodeScolaire>  $actuelles
     * @param  list<array{debut: string, fin: string}>  $sequences
     */
    private function verifierSequencesTerminees(array $actuelles, array $sequences): void
    {
        $aujourdhui = HeureLocale::aujourdhui();
        $erreurs = [];

        foreach ($actuelles as $i => $sequence) {
            $terminee = $sequence->date_fin->toDateString() < $aujourdhui;
            $change = $sequence->date_debut->toDateString() !== $sequences[$i]['debut']
                || $sequence->date_fin->toDateString() !== $sequences[$i]['fin'];

            if ($terminee && $change) {
                $erreurs["sequences.{$i}"] = "La séquence {$sequence->numero} est terminée : ses dates ne changent plus.";
            }
        }

        if ($erreurs !== []) {
            throw ValidationException::withMessages($erreurs);
        }
    }

    /** @param  list<array{debut: string, fin: string}>  $sequences */
    private function verifierApresLAnneeActive(AnneeScolaire $annee, array $sequences): void
    {
        if ($annee->statut !== 'preparation') {
            return;
        }

        $active = AnneeScolaire::where('statut', 'active')->first();

        if ($active !== null && $sequences[0]['debut'] <= $active->date_fin->toDateString()) {
            throw ValidationException::withMessages([
                'sequences.0.debut' => __('L\'année :libelle doit commencer après la fin de :libelle2 (:valeur).', ['libelle' => $annee->libelle, 'libelle2' => $active->libelle, 'valeur' => $active->date_fin->format('d/m/Y')]),
            ]);
        }
    }
}
