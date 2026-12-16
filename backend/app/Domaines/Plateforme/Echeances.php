<?php

namespace App\Domaines\Plateforme;

use App\Domaines\Plateforme\Modeles\Abonnement;
use Carbon\CarbonImmutable;

/**
 * Règles de fin d'abonnement (décision 094), toutes modifiables dans
 * « Formules et tarifs » :
 *  - 12 mois : rappels 15, 7 et 1 jour avant la fin, puis 15 jours en plus ;
 *  - 6 mois : rappels 7 et 1 jour avant, puis 5 jours en plus ;
 *  - 3 mois, 1 mois et essai : rappels 7 et 1 jour avant, rien en plus
 *    (bloqué le lendemain de la fin).
 * Exemple : 6 mois payés, fin le 30 juin → tout marche jusqu'au 5 juillet,
 * bloqué le 6 juillet. Rien n'est jamais supprimé.
 */
final class Echeances
{
    public const FUSEAU = 'Africa/Douala';

    /** La date du jour au Cameroun (le serveur compte en UTC). */
    public static function aujourdhui(): CarbonImmutable
    {
        return CarbonImmutable::now(self::FUSEAU)->startOfDay();
    }

    /** @param  array<string, mixed>  $reglages */
    public static function joursEnPlus(?int $dureeMois, array $reglages): int
    {
        return match ($dureeMois) {
            12 => (int) $reglages['delai_grace_jours'],
            6 => (int) $reglages['delai_grace_6_mois_jours'],
            default => 0,
        };
    }

    /**
     * @param  array<string, mixed>  $reglages
     * @return list<int> du plus loin au plus proche, ex. [15, 7, 1]
     */
    public static function rappels(?int $dureeMois, array $reglages): array
    {
        $liste = $dureeMois === 12 ? $reglages['rappels_avant_echeance_jours'] : $reglages['rappels_autres_durees_jours'];

        return collect((array) $liste)->map(fn ($j) => (int) $j)->sortDesc()->values()->all();
    }

    /** La date de fin, lue comme un jour au Cameroun. */
    public static function fin(Abonnement $abonnement): CarbonImmutable
    {
        return CarbonImmutable::parse($abonnement->date_fin->toDateString(), self::FUSEAU);
    }

    /**
     * Dernier jour où l'école peut encore entrer.
     *
     * @param  array<string, mixed>  $reglages
     */
    public static function finAcces(Abonnement $abonnement, array $reglages): CarbonImmutable
    {
        return self::fin($abonnement)->addDays(self::joursEnPlus($abonnement->duree_mois, $reglages));
    }

    /** Jours entre aujourd'hui et la fin : 7 = « dans 7 jours », 0 = aujourd'hui, -2 = fini depuis 2 jours. */
    public static function joursAvantFin(Abonnement $abonnement, CarbonImmutable $jour): int
    {
        return (int) round($jour->diffInDays(self::fin($abonnement), false));
    }

    /**
     * Ce que voit la direction (bandeau) : bientôt la fin, ou « à payer »
     * pendant les jours en plus. `alerte` = afficher le bandeau.
     *
     * @param  array<string, mixed>  $reglages
     * @return array{statut: string, est_essai: bool, date_fin: string, fin_acces: string, jours_avant_fin: int, alerte: bool}
     */
    public static function etat(Abonnement $abonnement, array $reglages, ?CarbonImmutable $jour = null): array
    {
        $jour ??= self::aujourdhui();
        $jours = self::joursAvantFin($abonnement, $jour);
        $rappels = self::rappels($abonnement->duree_mois, $reglages);

        return [
            'statut' => $abonnement->statut,
            'est_essai' => $abonnement->est_essai,
            'date_fin' => $abonnement->date_fin->toDateString(),
            'fin_acces' => self::finAcces($abonnement, $reglages)->toDateString(),
            'jours_avant_fin' => $jours,
            'alerte' => $abonnement->statut === 'grace' || ($rappels !== [] && $jours <= $rappels[0]),
        ];
    }

    /** La période en cours d'une école : celle qui finit le plus tard. */
    public static function courant(int $etablissementId): ?Abonnement
    {
        return Abonnement::with('plan:id,nom')->where('etablissement_id', $etablissementId)
            ->orderByDesc('date_fin')->orderByDesc('id')->first();
    }
}
