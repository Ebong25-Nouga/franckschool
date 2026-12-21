<?php

namespace App\Domaines\Journal;

use App\Domaines\Journal\Modeles\JournalActivite;
use App\Socle\Temps\HeureLocale;
use Illuminate\Contracts\Pagination\LengthAwarePaginator;
use Illuminate\Database\Eloquent\Builder;

/**
 * Lecture du journal, commune à l'école et à la plateforme : filtres,
 * pages de 50 lignes, plus récentes d'abord. L'appelant fixe l'école.
 */
final class LectureJournal
{
    public const PAR_PAGE = 50;

    public const REGLES = [
        'module' => ['sometimes', 'nullable', 'string', 'max:40'],
        'recherche' => ['sometimes', 'nullable', 'string', 'max:100'],
        'du' => ['sometimes', 'nullable', 'date_format:Y-m-d'],
        'au' => ['sometimes', 'nullable', 'date_format:Y-m-d', 'after_or_equal:du'],
        'page' => ['sometimes', 'integer', 'min:1'],
    ];

    /**
     * @param  Builder<JournalActivite>  $requete
     * @param  array<string, mixed>  $filtres
     * @return LengthAwarePaginator<int, JournalActivite>
     */
    public static function page(Builder $requete, array $filtres): LengthAwarePaginator
    {
        return $requete
            ->when($filtres['module'] ?? null, fn (Builder $q, string $m) => $q->where('module', $m))
            // Les jours choisis sont des jours de Douala ; created_at est en UTC.
            ->when($filtres['du'] ?? null, fn (Builder $q, string $d) => $q->where('created_at', '>=', HeureLocale::bornesJournee($d)[0]))
            ->when($filtres['au'] ?? null, fn (Builder $q, string $d) => $q->where('created_at', '<', HeureLocale::bornesJournee($d)[1]))
            ->when($filtres['recherche'] ?? null, function (Builder $q, string $texte) {
                $motif = '%'.addcslashes(trim($texte), '%_\\').'%';
                $q->where(fn (Builder $ou) => $ou->where('description', 'like', $motif)
                    ->orWhereHas('auteur', fn (Builder $a) => $a->where('nom', 'like', $motif)->orWhere('prenom', 'like', $motif)));
            })
            ->with('auteur', 'ecole')
            ->latest('id')
            ->paginate(self::PAR_PAGE);
    }

    /** @return array<string, mixed> */
    public static function presenter(JournalActivite $ligne, bool $avecAdresseIp = false): array
    {
        $donnees = [
            'id' => $ligne->id,
            // Heure de Douala (+01:00) : les écrans lisent l'heure directement dans le texte.
            'quand' => HeureLocale::versLocal($ligne->created_at)->toIso8601String(),
            'ecole' => $ligne->ecole === null ? null : ['id' => $ligne->ecole->id, 'nom' => $ligne->ecole->nom],
            'auteur' => $ligne->auteur?->nomComplet() ?? 'Compte supprimé',
            'action' => $ligne->action,
            'module' => $ligne->module,
            'description' => $ligne->description,
            'details' => $ligne->proprietes,
        ];

        // L'adresse IP est une donnée personnelle : seule la plateforme la voit.
        return $avecAdresseIp ? [...$donnees, 'adresse_ip' => $ligne->adresse_ip] : $donnees;
    }
}
