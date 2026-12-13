<?php

namespace App\Domaines\Evaluations\Actions;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Evaluations\Modeles\Evaluation;
use App\Domaines\Evaluations\Modeles\HistoriqueNote;
use App\Domaines\Evaluations\Modeles\Note;

/**
 * Écrit l'historique d'une note changée après la première soumission, ou
 * d'une note déjà envoyée à la secrétaire (audit § 3.5, constat C5 ;
 * décision 083) : « Marie · Devoir 1 · 8 → 12 ».
 *
 * Une note jamais envoyée est un brouillon : rien n'est noté.
 * Seuls la valeur et le statut comptent (une appréciation changée n'est pas une note changée).
 */
final class JournalDesNotes
{
    private readonly bool $actif;

    private readonly ?string $motif;

    public function __construct(private readonly Evaluation $evaluation, private readonly Utilisateur $auteur, ?string $motif)
    {
        $this->actif = $evaluation->soumise_at !== null;
        $this->motif = $motif ?? $evaluation->motif_rejet;
    }

    public function noter(int $inscriptionId, ?Note $avant, ?Note $apres): void
    {
        if (! $this->actif && $avant?->envoyee_at === null) {
            return;
        }

        $ancienne = $avant?->statut === 'saisie' ? $avant->valeur : null;
        $nouvelle = $apres?->statut === 'saisie' ? $apres->valeur : null;

        if ($avant?->statut === $apres?->statut && $this->memeValeur($ancienne, $nouvelle)) {
            return;
        }

        HistoriqueNote::create([
            'evaluation_id' => $this->evaluation->id, 'inscription_id' => $inscriptionId,
            'ancienne_valeur' => $ancienne, 'nouvelle_valeur' => $nouvelle,
            'ancien_statut' => $avant?->statut, 'nouveau_statut' => $apres?->statut,
            'motif' => $this->motif === null ? null : mb_substr($this->motif, 0, 500),
            'modifie_par' => $this->auteur->id,
        ]);
    }

    private function memeValeur(?string $a, ?string $b): bool
    {
        // Deux décimales au plus : comparer en centièmes évite les arrondis des nombres à virgule.
        return $a === null || $b === null ? $a === $b : (int) round((float) $a * 100) === (int) round((float) $b * 100);
    }
}
