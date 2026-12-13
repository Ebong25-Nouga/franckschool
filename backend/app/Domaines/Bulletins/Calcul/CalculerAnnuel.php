<?php

namespace App\Domaines\Bulletins\Calcul;

use App\Domaines\Bulletins\Modeles\Bulletin;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\Structure\Modeles\PeriodeScolaire;

/**
 * Résultats de l'année, ajoutés au bulletin du 3e trimestre (lot 4c, étape 4).
 *
 * Règles de l'école :
 *  1. moyenne annuelle = (T1 + T2 + T3) ÷ 3, arrondie à 2 chiffres ;
 *     T1 et T2 sont les moyennes des bulletins PUBLIÉS de l'élève.
 *     Exemple : 12 + 13 + 14 = 39, 39 ÷ 3 = 13.
 *  2. sans bulletin publié pour T1 ou T2 (élève arrivé en cours d'année),
 *     pas de moyenne annuelle : le bulletin affiche « — » ;
 *  3. rang annuel = 1 + nombre d'élèves ayant une moyenne annuelle plus haute ;
 *  4. décision : celle du conseil de classe, saisie dans le parcours de l'élève (lot 2c).
 */
final class CalculerAnnuel
{
    public const TRIMESTRE_FINAL = 3;

    /**
     * @param  array<int, array<string, mixed>>  $eleves  inscription_id → résultat du trimestre (clé « moyenne »)
     * @return array<int, array<string, mixed>> les mêmes, avec « annuel » au 3e trimestre
     */
    public function ajouter(PeriodeScolaire $trimestre, array $eleves): array
    {
        if ($trimestre->numero !== self::TRIMESTRE_FINAL || $eleves === []) {
            return $eleves;
        }

        $inscriptions = array_keys($eleves);
        $precedents = PeriodeScolaire::where('annee_scolaire_id', $trimestre->annee_scolaire_id)
            ->where('type', 'trimestre')->where('numero', '<', self::TRIMESTRE_FINAL)
            ->orderBy('numero')->pluck('id')->all();
        $publies = Bulletin::where('statut', Bulletin::PUBLIE)
            ->whereIn('periode_id', $precedents)->whereIn('inscription_id', $inscriptions)
            ->get(['inscription_id', 'periode_id', 'moyenne_generale'])
            ->groupBy('inscription_id')->map(fn ($b) => $b->pluck('moyenne_generale', 'periode_id'));
        $decisions = Inscription::whereIn('id', $inscriptions)->pluck('decision_fin_annee', 'id');

        $annuels = [];
        foreach ($eleves as $inscriptionId => $eleve) {
            $trimestres = array_map(function (int $periodeId) use ($publies, $inscriptionId) {
                $moyenne = $publies->get($inscriptionId)?->get($periodeId);

                return $moyenne === null ? null : (float) $moyenne;
            }, $precedents);
            $trimestres[] = (float) $eleve['moyenne'];

            $annuels[$inscriptionId] = [
                'trimestres' => $trimestres,
                'moyenne' => in_array(null, $trimestres, true) ? null : CalculerMoyennes::arrondir(array_sum($trimestres) / count($trimestres)),
                'decision' => $decisions->get($inscriptionId),
            ];
        }

        $toutes = array_values(array_filter(array_column($annuels, 'moyenne'), fn ($m) => $m !== null));
        foreach ($annuels as $inscriptionId => $annuel) {
            $annuel['rang'] = $annuel['moyenne'] === null ? null : 1 + count(array_filter($toutes, fn (float $m) => $m > $annuel['moyenne']));
            $eleves[$inscriptionId]['annuel'] = $annuel;
        }

        return $eleves;
    }
}
