<?php

namespace App\Domaines\Bulletins\Calcul;

use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\Enseignants\Modeles\ProfesseurMatiere;
use App\Domaines\Evaluations\Modeles\Evaluation;
use App\Domaines\Evaluations\Modeles\Note;
use App\Domaines\Structure\Modeles\Classe;
use App\Domaines\Structure\Modeles\Matiere;
use App\Domaines\Structure\Modeles\PeriodeScolaire;
use Illuminate\Database\Eloquent\Collection as EloquentCollection;
use Illuminate\Support\Collection;

/**
 * Moyennes et rangs d'une classe pour un trimestre (lot 4c, décision 082).
 *
 * Règles de l'école (13/12/2026) :
 *  1. chaque note est ramenée sur 20 (7 sur 10 → 14) ; 0 compte comme une note ;
 *  2. note de séquence d'une matière = moyenne de ses évaluations validées,
 *     selon leur poids (une seule évaluation : sa note) ;
 *  3. moyenne du trimestre d'une matière = (séquence 1 + séquence 2) ÷ 2 ;
 *  4. moyenne générale = Σ (moyenne × coefficient) ÷ Σ coefficients ;
 *  5. rang = 1 + nombre d'élèves ayant une moyenne plus haute (ex aequo : même rang).
 *
 * Chaque nombre est arrondi à 2 chiffres et le calcul suivant part du nombre
 * arrondi : le parent retrouve les mêmes résultats avec une calculatrice.
 * « absent » et « dispense » (encore possibles dans la saisie, point N6) comptent 0.
 *
 * Au 3e trimestre, CalculerAnnuel ajoute la moyenne annuelle, le rang annuel
 * et la décision du conseil de classe (clé « annuel »).
 *
 * Rien n'est calculé tant qu'un relevé du trimestre n'est pas validé : la liste
 * « manquants » dit lesquels (« Mathématiques, Séquence 2 : relevé pas encore validé »).
 */
final class CalculerMoyennes
{
    public const STATUTS_VALIDES = ['validee', 'verrouillee'];

    public const NOTE_MAX = 20;

    private const MANQUANTS_MAX = 30;

    public function __construct(private readonly CalculerAnnuel $annuel) {}

    /**
     * @return array{
     *     sequences: list<array{id: int, numero: int, libelle: string}>,
     *     manquants: list<string>,
     *     matieres: array<int, array{id: int, nom: string, coefficient: float, groupe: int|null, ordre: int, professeur: string|null, moyenne_classe: float, min: float, max: float}>,
     *     eleves: array<int, array{inscription_id: int, lignes: array<int, array{sequences: list<float>, moyenne: float, total: float, rang: int}>, moyenne: float, rang: int, ex_aequo: bool}>,
     *     classe: array{effectif?: int, moyenne?: float, premier?: float, dernier?: float, taux_reussite?: float, total_coefficients?: float},
     *     empreinte: string
     * }
     */
    public function pour(Classe $classe, PeriodeScolaire $trimestre): array
    {
        $sequences = PeriodeScolaire::where('parent_id', $trimestre->id)->where('type', 'sequence')->orderBy('numero')->get();
        $matieres = Matiere::where('classe_id', $classe->id)->orderBy('ordre_affichage')->orderBy('nom')->get();
        $inscriptions = Inscription::query()
            ->whereIn('inscriptions.statut', Inscription::STATUTS_EN_COURS)
            ->where('inscriptions.classe_id', $classe->id)
            ->join('eleves', 'eleves.id', '=', 'inscriptions.eleve_id')
            ->orderBy('eleves.nom')->orderBy('eleves.prenom')
            ->select('inscriptions.*')->with('eleve')->get();

        $resultat = [
            'sequences' => $sequences->map(fn (PeriodeScolaire $s) => ['id' => $s->id, 'numero' => $s->numero, 'libelle' => $s->libelle])->values()->all(),
            'manquants' => [], 'matieres' => [], 'eleves' => [], 'classe' => [], 'empreinte' => '',
        ];

        $manquants = $this->structureManquante($sequences, $matieres, $inscriptions);
        $evaluations = $manquants === []
            ? Evaluation::whereIn('matiere_id', $matieres->modelKeys())->whereIn('periode_id', $sequences->modelKeys())->get()
            : new EloquentCollection;
        $notes = Note::whereIn('evaluation_id', $evaluations->modelKeys())->get()
            ->groupBy('evaluation_id')->map(fn (Collection $n) => $n->keyBy('inscription_id'));
        $manquants = [...$manquants, ...$this->relevesManquants($sequences, $matieres, $inscriptions, $evaluations, $notes)];

        if ($manquants !== []) {
            return [...$resultat, 'manquants' => array_slice(array_values(array_unique($manquants)), 0, self::MANQUANTS_MAX)];
        }

        $eleves = $this->notesDesEleves($sequences, $matieres, $inscriptions, $evaluations, $notes);
        [$eleves, $statsMatieres] = $this->classerMatieres($eleves, $matieres);
        $eleves = $this->annuel->ajouter($trimestre, $this->classerEleves($eleves));

        $resultat['eleves'] = $eleves;
        $resultat['matieres'] = $this->presenterMatieres($matieres, $statsMatieres);
        $resultat['classe'] = $this->chiffresDeLaClasse($eleves, $matieres);
        // L'empreinte dit si un chiffre a changé entre la préparation et la publication.
        $resultat['empreinte'] = hash('sha256', (string) json_encode([$eleves, $resultat['classe'], array_map(
            fn (array $m) => array_diff_key($m, ['professeur' => true]), $resultat['matieres'],
        )]));

        return $resultat;
    }

    public static function arrondir(float $valeur): float
    {
        return round($valeur, 2);
    }

    /**
     * @param  Collection<int, PeriodeScolaire>  $sequences
     * @param  Collection<int, Matiere>  $matieres
     * @param  Collection<int, Inscription>  $inscriptions
     * @return list<string>
     */
    private function structureManquante(Collection $sequences, Collection $matieres, Collection $inscriptions): array
    {
        return array_values(array_filter([
            $sequences->count() !== PeriodeScolaire::SEQUENCES_PAR_TRIMESTRE ? 'Le trimestre doit avoir ses deux séquences.' : null,
            $matieres->isEmpty() ? 'La classe n\'a aucune matière.' : null,
            $inscriptions->isEmpty() ? 'La classe n\'a aucun élève inscrit.' : null,
        ]));
    }

    /**
     * Chaque matière doit avoir, pour chaque séquence, au moins une évaluation,
     * toutes validées, et une note pour chaque élève inscrit.
     *
     * @param  Collection<int, PeriodeScolaire>  $sequences
     * @param  Collection<int, Matiere>  $matieres
     * @param  Collection<int, Inscription>  $inscriptions
     * @param  Collection<int, Evaluation>  $evaluations
     * @param  Collection<int, Collection<int, Note>>  $notes
     * @return list<string>
     */
    private function relevesManquants(Collection $sequences, Collection $matieres, Collection $inscriptions, Collection $evaluations, Collection $notes): array
    {
        if ($sequences->count() !== PeriodeScolaire::SEQUENCES_PAR_TRIMESTRE || $matieres->isEmpty() || $inscriptions->isEmpty()) {
            return [];
        }

        $manquants = [];

        foreach ($matieres as $matiere) {
            foreach ($sequences as $sequence) {
                $releve = $evaluations->where('matiere_id', $matiere->id)->where('periode_id', $sequence->id);
                $nom = "{$matiere->nom}, {$sequence->libelle}";

                if ($releve->isEmpty()) {
                    $manquants[] = "{$nom} : aucune note.";
                } elseif ($releve->contains(fn (Evaluation $e) => ! in_array($e->statut, self::STATUTS_VALIDES, true))) {
                    $manquants[] = "{$nom} : relevé pas encore validé.";
                } else {
                    $manquants = [...$manquants, ...$this->notesManquantes($nom, $releve, $notes, $inscriptions)];
                }
            }
        }

        return $manquants;
    }

    /**
     * @param  Collection<int, Evaluation>  $releve
     * @param  Collection<int, Collection<int, Note>>  $notes
     * @param  Collection<int, Inscription>  $inscriptions
     * @return list<string>
     */
    private function notesManquantes(string $nom, Collection $releve, Collection $notes, Collection $inscriptions): array
    {
        return $inscriptions
            ->filter(fn (Inscription $i) => $releve->contains(fn (Evaluation $e) => ! ($notes->get($e->id)?->has($i->id) ?? false)))
            ->map(fn (Inscription $i) => "{$nom} : note manquante pour {$i->eleve->nomComplet()}.")
            ->values()->all();
    }

    /**
     * Notes de séquence et moyenne de chaque matière, pour chaque élève.
     *
     * @param  Collection<int, PeriodeScolaire>  $sequences
     * @param  Collection<int, Matiere>  $matieres
     * @param  Collection<int, Inscription>  $inscriptions
     * @param  Collection<int, Evaluation>  $evaluations
     * @param  Collection<int, Collection<int, Note>>  $notes
     * @return array<int, array{inscription_id: int, lignes: array<int, array{sequences: list<float>, moyenne: float, total: float, rang: int}>, moyenne: float, rang: int, ex_aequo: bool}>
     */
    private function notesDesEleves(Collection $sequences, Collection $matieres, Collection $inscriptions, Collection $evaluations, Collection $notes): array
    {
        $coefficients = (float) $matieres->sum(fn (Matiere $m) => (float) $m->coefficient);
        $eleves = [];

        foreach ($inscriptions as $inscription) {
            $lignes = [];
            $totalPondere = 0.0;

            foreach ($matieres as $matiere) {
                $notesSequences = $sequences->map(fn (PeriodeScolaire $s) => $this->noteDeSequence(
                    $evaluations->where('matiere_id', $matiere->id)->where('periode_id', $s->id), $notes, $inscription->id,
                ))->values()->all();
                $moyenne = self::arrondir(array_sum($notesSequences) / count($notesSequences));
                $total = self::arrondir($moyenne * (float) $matiere->coefficient);
                $totalPondere += $total;
                $lignes[$matiere->id] = ['sequences' => $notesSequences, 'moyenne' => $moyenne, 'total' => $total, 'rang' => 0];
            }

            $eleves[$inscription->id] = [
                'inscription_id' => $inscription->id, 'lignes' => $lignes,
                'moyenne' => self::arrondir($totalPondere / $coefficients), 'rang' => 0, 'ex_aequo' => false,
            ];
        }

        return $eleves;
    }

    /**
     * @param  Collection<int, Evaluation>  $releve
     * @param  Collection<int, Collection<int, Note>>  $notes
     */
    private function noteDeSequence(Collection $releve, Collection $notes, int $inscriptionId): float
    {
        $somme = 0.0;
        $poids = 0.0;

        foreach ($releve as $evaluation) {
            $note = $notes->get($evaluation->id)?->get($inscriptionId);
            $sur20 = $note?->statut === 'saisie' ? (float) $note->valeur * self::NOTE_MAX / (float) $evaluation->note_sur : 0.0;
            $somme += $sur20 * (float) $evaluation->poids;
            $poids += (float) $evaluation->poids;
        }

        return self::arrondir($somme / $poids);
    }

    /**
     * Rang de chaque élève dans chaque matière, et chiffres de la classe par matière.
     *
     * @param  array<int, array{inscription_id: int, lignes: array<int, array{sequences: list<float>, moyenne: float, total: float, rang: int}>, moyenne: float, rang: int, ex_aequo: bool}>  $eleves
     * @param  Collection<int, Matiere>  $matieres
     * @return array{0: array<int, array{inscription_id: int, lignes: array<int, array{sequences: list<float>, moyenne: float, total: float, rang: int}>, moyenne: float, rang: int, ex_aequo: bool}>, 1: array<int, array{moyenne_classe: float, min: float, max: float}>}
     */
    private function classerMatieres(array $eleves, Collection $matieres): array
    {
        $stats = [];

        foreach ($matieres as $matiere) {
            $moyennes = array_map(fn (array $e) => $e['lignes'][$matiere->id]['moyenne'], $eleves);

            foreach ($eleves as $id => $eleve) {
                $eleves[$id]['lignes'][$matiere->id]['rang'] = self::rang($eleve['lignes'][$matiere->id]['moyenne'], $moyennes);
            }

            $stats[$matiere->id] = [
                'moyenne_classe' => self::arrondir(array_sum($moyennes) / count($moyennes)),
                'min' => min($moyennes), 'max' => max($moyennes),
            ];
        }

        return [$eleves, $stats];
    }

    /**
     * @param  array<int, array{inscription_id: int, lignes: array<int, array{sequences: list<float>, moyenne: float, total: float, rang: int}>, moyenne: float, rang: int, ex_aequo: bool}>  $eleves
     * @return array<int, array{inscription_id: int, lignes: array<int, array{sequences: list<float>, moyenne: float, total: float, rang: int}>, moyenne: float, rang: int, ex_aequo: bool}>
     */
    private function classerEleves(array $eleves): array
    {
        $moyennes = array_column($eleves, 'moyenne');
        $occurrences = array_count_values(array_map(fn (float $m) => number_format($m, 2, '.', ''), $moyennes));

        foreach ($eleves as $id => $eleve) {
            $eleves[$id]['rang'] = self::rang($eleve['moyenne'], $moyennes);
            $eleves[$id]['ex_aequo'] = $occurrences[number_format($eleve['moyenne'], 2, '.', '')] > 1;
        }

        return $eleves;
    }

    /**
     * @param  array<int, array{moyenne: float}>  $eleves
     * @param  Collection<int, Matiere>  $matieres
     * @return array{effectif: int, moyenne: float, premier: float, dernier: float, taux_reussite: float, total_coefficients: float}
     */
    private function chiffresDeLaClasse(array $eleves, Collection $matieres): array
    {
        $moyennes = array_column($eleves, 'moyenne');

        return [
            'effectif' => count($moyennes),
            'moyenne' => self::arrondir(array_sum($moyennes) / count($moyennes)),
            'premier' => max($moyennes),
            'dernier' => min($moyennes),
            'taux_reussite' => self::arrondir(count(array_filter($moyennes, fn (float $m) => $m >= 10)) * 100 / count($moyennes)),
            'total_coefficients' => self::arrondir((float) $matieres->sum(fn (Matiere $m) => (float) $m->coefficient)),
        ];
    }

    /** @param  array<array-key, float>  $toutes */
    /** Rang = 1 + nombre de valeurs plus hautes (ex æquo : même rang). */
    public static function rang(float $valeur, array $toutes): int
    {
        return 1 + count(array_filter($toutes, fn (float $autre) => $autre > $valeur));
    }

    /**
     * @param  Collection<int, Matiere>  $matieres
     * @param  array<int, array{moyenne_classe: float, min: float, max: float}>  $stats
     * @return array<int, array{id: int, nom: string, coefficient: float, groupe: int|null, ordre: int, professeur: string|null, moyenne_classe: float, min: float, max: float}>
     */
    private function presenterMatieres(Collection $matieres, array $stats): array
    {
        $professeurs = ProfesseurMatiere::whereIn('matiere_id', $matieres->modelKeys())->whereNull('date_fin')
            ->with('professeur.compte')->get()->keyBy('matiere_id');
        $presentees = [];

        foreach ($matieres->values() as $ordre => $matiere) {
            $presentees[$matiere->id] = [
                'id' => $matiere->id, 'nom' => $matiere->nom, 'coefficient' => (float) $matiere->coefficient,
                'groupe' => $matiere->groupe, 'ordre' => $ordre + 1,
                'professeur' => $professeurs->get($matiere->id)?->professeur?->nomAffiche(),
                ...$stats[$matiere->id],
            ];
        }

        return $presentees;
    }
}
