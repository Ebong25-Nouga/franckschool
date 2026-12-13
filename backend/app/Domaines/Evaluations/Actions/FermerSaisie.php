<?php

namespace App\Domaines\Evaluations\Actions;

use App\Domaines\Evaluations\Modeles\Evaluation;
use App\Domaines\Evaluations\Modeles\Note;
use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Domaines\Structure\Modeles\Matiere;
use App\Domaines\Structure\Modeles\PeriodeScolaire;
use App\Socle\Temps\HeureLocale;
use Illuminate\Database\Eloquent\Collection;
use Throwable;

/**
 * Fin des dates de saisie (décision 083, partie 4), pour l'école courante.
 *
 * Exemple : saisie de la Séquence 1 du 10/09 au 20/09. Dans la nuit du 20 au
 * 21, pour chaque relevé encore « en cours » :
 *  - les notes tapées mais pas envoyées sont envoyées ;
 *  - chaque élève sans note reçoit 0 (« 0 automatique ») ;
 *  - le relevé est soumis et attend la validation de l'administration.
 *
 * Seulement les séquences dont l'école a réglé des dates de saisie. Un relevé
 * renvoyé « à corriger », déjà soumis ou validé n'est pas touché : relancer
 * ne change donc rien.
 */
class FermerSaisie
{
    public function __construct(private CircuitReleve $circuit) {}

    /** @return array{releves: int, zeros: int, erreurs: int} relevés soumis, zéros automatiques, relevés en erreur */
    public function executer(): array
    {
        $aujourdhui = HeureLocale::aujourdhui();
        $bilan = ['releves' => 0, 'zeros' => 0, 'erreurs' => 0];

        $sequences = PeriodeScolaire::where('type', 'sequence')
            ->whereHas('annee', fn ($q) => $q->whereIn('statut', AnneeScolaire::STATUTS_MODIFIABLES))
            ->with('trimestre')->orderBy('id')->get()
            ->filter(fn (PeriodeScolaire $s) => ($fenetre = $s->fenetreSaisie()) !== null && $fenetre['fin'] < $aujourdhui);

        foreach ($sequences as $sequence) {
            $matiereIds = Evaluation::where('periode_id', $sequence->id)->where('statut', 'brouillon')
                ->distinct()->pluck('matiere_id');

            foreach (Matiere::whereIn('id', $matiereIds)->orderBy('id')->get() as $matiere) {
                // Une erreur sur un relevé (ex. base occupée) n'arrête pas les autres ;
                // il sera repris la nuit suivante.
                try {
                    $zeros = $this->fermerReleve($matiere, $sequence);
                } catch (Throwable $e) {
                    report($e);
                    $bilan['erreurs']++;

                    continue;
                }

                if ($zeros !== null) {
                    $bilan['releves']++;
                    $bilan['zeros'] += $zeros;
                }
            }
        }

        return $bilan;
    }

    /** @return int|null zéros mis, ou null si le relevé n'est pas « en cours » */
    private function fermerReleve(Matiere $matiere, PeriodeScolaire $sequence): ?int
    {
        // Sous le verrou du relevé, statuts relus : un envoi simultané de l'enseignant est pris en compte.
        return $this->circuit->sousVerrou($matiere, $sequence, false, function (Collection $evaluations) use ($matiere) {
            if ($evaluations->isEmpty() || $evaluations->contains(fn (Evaluation $e) => $e->statut !== 'brouillon')) {
                return null;
            }

            $maintenant = now();
            $manquants = CircuitReleve::manquants($matiere, $evaluations);

            foreach ($manquants as $m) {
                Note::create([
                    'evaluation_id' => $m['evaluation']->id, 'inscription_id' => $m['inscription']->id,
                    'statut' => 'saisie', 'valeur' => 0, 'zero_automatique' => true, 'envoyee_at' => $maintenant,
                ]);
            }

            Note::whereIn('evaluation_id', $evaluations->modelKeys())->whereNull('envoyee_at')->update(['envoyee_at' => $maintenant]);
            Evaluation::whereKey($evaluations->modelKeys())->update([
                'statut' => 'soumise', 'soumise_at' => $maintenant, 'soumise_par' => null,
                'validee_par' => null, 'validee_at' => null, 'motif_rejet' => null,
            ]);

            return count($manquants);
        });
    }
}
