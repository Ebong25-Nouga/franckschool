<?php

namespace App\Domaines\Structure\Actions;

use App\Domaines\Structure\CalendrierDesSequences;
use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Domaines\Structure\Modeles\PeriodeScolaire;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

/**
 * Crée une année de l'école courante avec ses 3 trimestres et 6 séquences
 * (décisions 003 et 033). Tout est enregistré, ou rien.
 *
 * - Aucune année active : c'est la première année de l'école, elle est active.
 * - Une année active : la nouvelle est l'année suivante, « en préparation »
 *   (page « Préparer l'année suivante ») ; une seule à la fois.
 */
class CreerAnneeScolaire
{
    /** @param  list<array{debut: string, fin: string}>  $sequences */
    public function executer(string $libelle, array $sequences): AnneeScolaire
    {
        CalendrierDesSequences::verifier($libelle, $sequences);

        try {
            return DB::transaction(function () use ($libelle, $sequences) {
                $active = AnneeScolaire::where('statut', 'active')->lockForUpdate()->first();

                if ($active !== null) {
                    $this->verifierAnneeSuivante($active, $libelle, $sequences);
                }

                $annee = AnneeScolaire::create([
                    'libelle' => $libelle,
                    'date_debut' => $sequences[0]['debut'],
                    'date_fin' => $sequences[5]['fin'],
                    'statut' => $active === null ? 'active' : 'preparation',
                ]);

                $this->creerPeriodes($annee, $sequences);

                return $annee->load('periodes');
            });
        } catch (UniqueConstraintViolationException $erreur) {
            $message = match (true) {
                str_contains($erreur->getMessage(), 'uq_annees_etab_libelle') => __("L'année :libelle existe déjà.", ['libelle' => $libelle]),
                str_contains($erreur->getMessage(), 'uq_annee_active') => __('Une année active existe déjà.'),
                default => __('Une année est déjà en préparation.'),
            };

            throw new ConflictHttpException($message, $erreur);
        }
    }

    /** @param  list<array{debut: string, fin: string}>  $sequences */
    private function verifierAnneeSuivante(AnneeScolaire $active, string $libelle, array $sequences): void
    {
        if (AnneeScolaire::where('statut', 'preparation')->exists()) {
            throw new ConflictHttpException(__('Une année est déjà en préparation.'));
        }

        $attendu = AnneeScolaire::libelleSuivant($active->libelle);

        if ($libelle !== $attendu) {
            throw ValidationException::withMessages(['libelle' => __('L\'année suivante de :libelle est :attendu.', ['libelle' => $active->libelle, 'attendu' => $attendu])]);
        }

        if ($sequences[0]['debut'] <= $active->date_fin->toDateString()) {
            throw ValidationException::withMessages([
                'sequences.0.debut' => __('L\'année :libelle doit commencer après la fin de :libelle2 (:valeur).', ['libelle' => $libelle, 'libelle2' => $active->libelle, 'valeur' => $active->date_fin->format('d/m/Y')]),
            ]);
        }
    }

    /** @param  list<array{debut: string, fin: string}>  $sequences */
    private function creerPeriodes(AnneeScolaire $annee, array $sequences): void
    {
        $parTrimestre = PeriodeScolaire::SEQUENCES_PAR_TRIMESTRE;

        foreach (array_chunk($sequences, $parTrimestre) as $i => $deuxSequences) {
            $numeroTrimestre = $i + 1;

            $trimestre = PeriodeScolaire::create([
                'annee_scolaire_id' => $annee->id,
                'type' => 'trimestre',
                'numero' => $numeroTrimestre,
                'libelle' => PeriodeScolaire::libelleTrimestre($numeroTrimestre),
                'date_debut' => $deuxSequences[0]['debut'],
                'date_fin' => $deuxSequences[$parTrimestre - 1]['fin'],
            ]);

            foreach ($deuxSequences as $j => $dates) {
                $numero = $i * $parTrimestre + $j + 1;

                PeriodeScolaire::create([
                    'annee_scolaire_id' => $annee->id,
                    'parent_id' => $trimestre->id,
                    'type' => 'sequence',
                    'numero' => $numero,
                    'libelle' => "Séquence {$numero}",
                    'date_debut' => $dates['debut'],
                    'date_fin' => $dates['fin'],
                ]);
            }
        }
    }
}
