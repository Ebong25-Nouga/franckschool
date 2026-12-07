<?php

namespace App\Socle\Ecole;

use Closure;
use LogicException;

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

    /**
     * Fixe l'école de la demande (ou de la tâche de fond). Une seule fois : un code
     * qui voudrait ensuite passer dans une autre école est arrêté. Pour un travail
     * ponctuel dans une autre école, la plateforme utilise dans(), qui remet
     * l'école d'origine à la fin.
     */
    public function fixer(int $etablissementId): void
    {
        if ($this->etablissementId !== null && $this->etablissementId !== $etablissementId) {
            throw new LogicException(sprintf(
                'École déjà fixée (%d) : impossible de passer à l\'école %d pendant la même demande.',
                $this->etablissementId,
                $etablissementId,
            ));
        }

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
