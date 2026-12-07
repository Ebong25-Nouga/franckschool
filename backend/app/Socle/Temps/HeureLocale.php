<?php

namespace App\Socle\Temps;

use Carbon\CarbonImmutable;
use DateTimeInterface;
use InvalidArgumentException;

/**
 * Politique horaire de FRANCK SCHOOL (audit technique, constat R5).
 *
 *  - Les instants (colonnes TIMESTAMP / DATETIME : created_at, expires_at…)
 *    sont enregistrés en UTC : application en UTC, session MySQL en +00:00.
 *  - Le temps métier est celui du Cameroun : Africa/Douala (UTC+1, sans
 *    heure d'été). « Aujourd'hui », les limites d'une journée et les
 *    échéances se calculent toujours dans ce fuseau, jamais en UTC.
 *  - Les colonnes DATE (date_debut, date_echeance…) sont des dates civiles
 *    « AAAA-MM-JJ » : on les écrit et on les compare telles quelles, sans
 *    aucune conversion de fuseau, qui risquerait de décaler le jour.
 *  - L'affichage d'un instant se fait en heure de Douala (versLocal).
 */
final class HeureLocale
{
    public const FUSEAU = 'Africa/Douala';

    /** Instant présent, exprimé en heure de Douala. */
    public static function maintenant(): CarbonImmutable
    {
        return CarbonImmutable::now(self::FUSEAU);
    }

    /** Date civile du jour à Douala, à écrire dans une colonne DATE. */
    public static function aujourdhui(): string
    {
        return self::maintenant()->toDateString();
    }

    /** Date civile, à Douala, d'un instant (par exemple un created_at en UTC). */
    public static function dateLocale(DateTimeInterface $instant): string
    {
        return self::versLocal($instant)->toDateString();
    }

    /** Un instant, converti en heure de Douala pour l'affichage. */
    public static function versLocal(DateTimeInterface $instant): CarbonImmutable
    {
        return CarbonImmutable::instance($instant)->setTimezone(self::FUSEAU);
    }

    /**
     * Limites UTC d'une journée de Douala, pour filtrer des colonnes TIMESTAMP :
     * where(col, '>=', $debut)->where(col, '<', $fin). Intervalle semi-ouvert :
     * un instant à minuit pile appartient au jour qui commence.
     *
     * @return array{0: CarbonImmutable, 1: CarbonImmutable}
     */
    public static function bornesJournee(string $date): array
    {
        $debut = self::dateCivile($date);

        return [$debut->utc(), $debut->addDay()->utc()];
    }

    /**
     * Une échéance (colonne DATE) reste valable toute la journée indiquée,
     * heure de Douala ; elle est dépassée à partir du lendemain 00h00 locale.
     */
    public static function echeanceDepassee(string $dateEcheance, ?DateTimeInterface $instant = null): bool
    {
        $dateDuJour = $instant === null ? self::aujourdhui() : self::dateLocale($instant);

        return $dateDuJour > self::dateCivile($dateEcheance)->toDateString();
    }

    /** Début (00h00 à Douala) d'une date civile « AAAA-MM-JJ », vérifiée. */
    private static function dateCivile(string $date): CarbonImmutable
    {
        $jour = CarbonImmutable::createFromFormat('!Y-m-d', $date, self::FUSEAU);

        if ($jour === false || $jour->toDateString() !== $date) {
            throw new InvalidArgumentException("Date civile invalide : « {$date} » (format attendu AAAA-MM-JJ).");
        }

        return $jour;
    }
}
