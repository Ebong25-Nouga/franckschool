<?php

namespace App\Domaines\PaiementEnLigne;

use App\Domaines\Caisse\Modeles\FraisScolaire;
use App\Domaines\Caisse\SituationEleve;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\PaiementEnLigne\Modeles\PaiementEnLigne;

/**
 * Ce qu'un parent peut payer en ligne pour un enfant, maintenant.
 *
 * Exemple : frais 150 000, déjà payé 140 000 → reste 10 000.
 * Papa a 6 000 en cours (moins de 15 minutes) → réservé 6 000, maximum 4 000.
 * Minimum : 1 000 FCFA, ou tout le maximum s'il est plus petit (ex. il reste 500).
 */
final class EtatScolarite
{
    /** @return array{total: ?int, paye: int, reste: ?int, reserve: int, maximum: int, minimum: int} */
    public static function pour(Inscription $inscription): array
    {
        $inscription->loadMissing('classe');
        $frais = FraisScolaire::where('annee_scolaire_id', $inscription->annee_scolaire_id)
            ->where('niveau_id', $inscription->classe->niveau_id)->where('type', 'scolarite')->first();

        $paye = SituationEleve::payeScolarite($inscription);
        $reste = $frais === null ? null : max(0, $frais->montant_total - $paye);
        $reserve = (int) PaiementEnLigne::where('inscription_id', $inscription->id)->reservant()->sum('montant');
        $maximum = max(0, ($reste ?? 0) - $reserve);

        return [
            'total' => $frais?->montant_total,
            'paye' => $paye,
            'reste' => $reste,
            'reserve' => $reserve,
            'maximum' => $maximum,
            'minimum' => min((int) config('nelsius.montant_minimum'), $maximum),
        ];
    }
}
