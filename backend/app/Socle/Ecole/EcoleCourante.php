<?php

namespace App\Socle\Ecole;

use Closure;

/**
 * Mémorise l'école dans laquelle la demande en cours travaille.
 *
 * Tous les modèles qui utilisent AppartientAUneEcole sont filtrés sur cette école.
 * Si aucune école n'est fixée, ils ne renvoient RIEN (on préfère une liste vide à
 * une fuite de données). Seul le code de la plateforme (Super Admin, commandes,
 * données d'essai) peut lever le filtre, explicitement, avec sansFiltre().
 */
class EcoleCourante
{
    private ?int $etablissementId = null;

    private int $sansFiltre = 0;

    public function fixer(?int $etablissementId): void
    {
        $this->etablissementId = $etablissementId;
    }

    public function id(): ?int
    {
        return $this->etablissementId;
    }

    public function estFixee(): bool
    {
        return $this->etablissementId !== null;
    }

    public function filtreLeve(): bool
    {
        return $this->sansFiltre > 0;
    }

    /**
     * Exécute $action dans l'école donnée, puis remet l'école précédente.
     *
     * @template T
     *
     * @param  Closure(): T  $action
     * @return T
     */
    public function dans(int $etablissementId, Closure $action): mixed
    {
        $avant = $this->etablissementId;
        $this->etablissementId = $etablissementId;

        try {
            return $action();
        } finally {
            $this->etablissementId = $avant;
        }
    }

    /**
     * Exécute $action sans le filtre par école (réservé à la plateforme).
     *
     * @template T
     *
     * @param  Closure(): T  $action
     * @return T
     */
    public function sansFiltre(Closure $action): mixed
    {
        $this->sansFiltre++;

        try {
            return $action();
        } finally {
            $this->sansFiltre--;
        }
    }
}
