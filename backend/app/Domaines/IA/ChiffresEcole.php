<?php

namespace App\Domaines\IA;

use App\Domaines\Caisse\Modeles\Transaction;
use App\Domaines\Caisse\SituationEleve;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Domaines\Structure\Modeles\Classe;
use App\Domaines\VieScolaire\Modeles\AbsenceRetard;
use App\Socle\Temps\HeureLocale;
use Illuminate\Support\Collection;

/**
 * Les tableaux montrés par l'assistant, lus directement dans la base de
 * l'école (lecture seule). Gemini ne les voit pas et ne calcule rien : il a
 * seulement dit quel tableau montrer.
 *
 * @phpstan-type Tableau array{colonnes: list<string>, lignes: list<list<string>>, total?: string}
 */
final class ChiffresEcole
{
    /** Droit de la secrétaire demandé pour chaque tableau. */
    public const DROITS = ['reste_a_payer' => 'caisse', 'encaissements' => 'caisse', 'absences' => 'absences'];

    /** @return array{intro: string, tableau: array{colonnes: list<string>, lignes: list<list<string>>, total?: string}|null} */
    public function pour(string $sujet, ?Classe $classe, string $periode): array
    {
        return match ($sujet) {
            'reste_a_payer' => $this->resteAPayer($classe),
            'absences' => $this->absences($classe, $periode),
            'encaissements' => $this->encaissements($periode),
        };
    }

    /** @return array{intro: string, tableau: array{colonnes: list<string>, lignes: list<list<string>>, total?: string}|null} */
    private function resteAPayer(?Classe $classe): array
    {
        $annee = $this->annee();
        if ($annee === null) {
            return ['intro' => __('Aucune année scolaire active : il n\'y a rien à calculer.'), 'tableau' => null];
        }

        $inscrits = $this->inscrits($annee, $classe);
        $situations = SituationEleve::attenduEtVerse($annee, $inscrits);
        $doivent = $inscrits->map(fn (Inscription $i) => [$i, max(0, $situations[$i->id][0] - $situations[$i->id][1]), $situations[$i->id][1]])
            ->filter(fn (array $l) => $l[1] > 0);

        // Sans frais fixés, « rien à payer » serait faux : on le dit.
        $sansFrais = $inscrits->filter(fn (Inscription $i) => $situations[$i->id][0] <= 0)->map(fn (Inscription $i) => $i->classe->nom)->unique()->sort(SORT_NATURAL)->implode(', ');
        $alerte = $sansFrais === '' ? '' : ' '.__('Attention, frais de scolarité pas encore fixés pour : :classes.', ['classes' => $sansFrais]);

        if ($doivent->isEmpty()) {
            return ['intro' => __('Aucun reste à payer trouvé pour cette demande.').$alerte, 'tableau' => null];
        }

        $total = self::argent((int) $doivent->sum(fn (array $l) => $l[1]));
        if ($classe !== null) {
            return [
                'intro' => __('Reste à payer en :classe : :nombre élève(s).', ['classe' => $classe->nom, 'nombre' => $doivent->count()]).$alerte,
                'tableau' => [
                    'colonnes' => [__('Élève'), __('Déjà payé'), __('Reste')],
                    'lignes' => $doivent->sortBy(fn (array $l) => $l[0]->eleve->nomComplet())
                        ->map(fn (array $l) => [$l[0]->eleve->nomComplet(), self::argent($l[2]), self::argent($l[1])])->values()->all(),
                    'total' => __('Total : :montant', ['montant' => $total]),
                ],
            ];
        }

        return [
            'intro' => __('Reste à payer par classe : :nombre élève(s).', ['nombre' => $doivent->count()]).$alerte,
            'tableau' => [
                'colonnes' => [__('Classe'), __('Élèves'), __('Reste')],
                'lignes' => $doivent->groupBy(fn (array $l) => $l[0]->classe->nom)->sortKeys(SORT_NATURAL)
                    ->map(fn (Collection $g, string $nom) => [$nom, (string) $g->count(), self::argent((int) $g->sum(fn (array $l) => $l[1]))])->values()->all(),
                'total' => __('Total : :montant', ['montant' => $total]),
            ],
        ];
    }

    /** @return array{intro: string, tableau: array{colonnes: list<string>, lignes: list<list<string>>, total?: string}|null} */
    private function absences(?Classe $classe, string $periode): array
    {
        $inscrits = $this->inscrits($this->annee(), $classe)->keyBy('id');
        $absences = AbsenceRetard::where('statut', '!=', 'justifiee')->whereIn('inscription_id', $inscrits->keys())
            ->when($periode !== 'annee', fn ($q) => $q->whereBetween('date_absence', [$this->debut($periode), HeureLocale::aujourdhui()]))
            ->get(['id', 'inscription_id', 'type']);

        if ($absences->isEmpty()) {
            return ['intro' => __('Aucune absence non justifiée (:periode).', ['periode' => $this->libelle($periode)]), 'tableau' => null];
        }

        $nom = fn (AbsenceRetard $a) => $classe === null ? $inscrits[$a->inscription_id]->classe->nom : $inscrits[$a->inscription_id]->eleve->nomComplet();

        return [
            'intro' => __('Absences et retards non justifiés (:periode).', ['periode' => $this->libelle($periode)]),
            'tableau' => [
                'colonnes' => [$classe === null ? __('Classe') : __('Élève'), __('Absences'), __('Retards')],
                // Par élève et non par nom : deux homonymes gardent chacun leur ligne.
                'lignes' => $absences->groupBy(fn (AbsenceRetard $a) => $classe === null ? $nom($a) : $a->inscription_id)
                    ->map(fn (Collection $g) => [$nom($g->first()), (string) $g->where('type', 'absence')->count(), (string) $g->where('type', 'retard')->count()])
                    ->sortBy(fn (array $l) => $l[0], SORT_NATURAL)->values()->all(),
            ],
        ];
    }

    /** @return array{intro: string, tableau: array{colonnes: list<string>, lignes: list<list<string>>, total?: string}|null} */
    private function encaissements(string $periode): array
    {
        $annee = $this->annee();
        $recettes = Transaction::where('type', 'recette')->where('statut', 'validee')
            ->when($periode === 'annee', fn ($q) => $q->where('annee_scolaire_id', $annee?->id))
            ->when($periode !== 'annee', fn ($q) => $q->where('created_at', '>=', HeureLocale::bornesJournee($this->debut($periode))[0]))
            ->with('mode')->get(['id', 'montant', 'mode_paiement_id']);

        if ($recettes->isEmpty()) {
            return ['intro' => __('Aucun argent reçu (:periode).', ['periode' => $this->libelle($periode)]), 'tableau' => null];
        }

        return [
            'intro' => __('Argent reçu à la caisse, toute l\'école (:periode).', ['periode' => $this->libelle($periode)]),
            'tableau' => [
                'colonnes' => [__('Moyen de paiement'), __('Paiements'), __('Montant')],
                'lignes' => $recettes->groupBy(fn (Transaction $r) => $r->mode->libelle)->sortKeys()
                    ->map(fn (Collection $g, string $mode) => [$mode, (string) $g->count(), self::argent((int) $g->sum('montant'))])->values()->all(),
                'total' => __('Total : :montant', ['montant' => self::argent((int) $recettes->sum('montant'))]),
            ],
        ];
    }

    private function annee(): ?AnneeScolaire
    {
        return AnneeScolaire::where('statut', 'active')->first();
    }

    /** @return Collection<int, Inscription> */
    private function inscrits(?AnneeScolaire $annee, ?Classe $classe): Collection
    {
        return $annee === null ? collect() : Inscription::where('annee_scolaire_id', $annee->id)
            ->whereIn('statut', Inscription::STATUTS_EN_COURS)->whereHas('eleve')
            ->when($classe, fn ($q) => $q->where('classe_id', $classe->id))
            ->with('eleve', 'classe')->get();
    }

    /** Premier jour de la période, date de Douala. */
    private function debut(string $periode): string
    {
        $jour = HeureLocale::maintenant();

        return (match ($periode) {
            'jour' => $jour,
            'semaine' => $jour->startOfWeek(),
            default => $jour->startOfMonth(),
        })->toDateString();
    }

    private function libelle(string $periode): string
    {
        return match ($periode) {
            'jour' => __('aujourd\'hui'),
            'semaine' => __('cette semaine'),
            'mois' => __('ce mois'),
            default => __('cette année scolaire'),
        };
    }

    private static function argent(int $montant): string
    {
        return number_format($montant, 0, ',', ' ').' FCFA';
    }
}
