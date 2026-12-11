<?php

namespace App\Domaines\Evaluations\Actions;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\Evaluations\Modeles\Evaluation;
use App\Domaines\Structure\Modeles\Matiere;
use App\Domaines\Structure\Modeles\PeriodeScolaire;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

/**
 * Le circuit du relevé (décision 061, audit § 3.5 et § 5.7).
 *
 * Un relevé = les évaluations d'une matière pendant une séquence, comme la
 * « fiche de notes » remise au censeur. Ce n'est pas une table : son état se
 * calcule à partir du statut de ses évaluations, qui changent toutes ensemble.
 *
 *   À saisir → Brouillon → Soumise → Validée
 *                              ↘ À corriger (commentaire) → Soumise …
 *   Validée → À corriger (rouvrir, motif obligatoire)
 *
 * Exemple : M. KAMGA soumet « Maths 4e A, séquence 1 » ; la direction demande
 * une correction (« La note de Marie semble fausse ») ; il corrige 8 → 12
 * (gardé dans historique_notes), soumet à nouveau ; la direction valide.
 *
 * Chaque changement prend le verrou du relevé (GererEvaluations::verrouillerMatiere)
 * et revérifie la séquence et l'année sous ce verrou.
 */
class CircuitReleve
{
    public const ETATS = ['a_saisir', 'brouillon', 'soumise', 'a_corriger', 'validee'];

    /** Nombre d'élèves sans note cités dans le message d'erreur. */
    private const MANQUANTS_CITES = 5;

    public function __construct(private GererEvaluations $evaluations) {}

    /** @param  iterable<string>  $statuts  statuts des évaluations du relevé */
    public static function etat(iterable $statuts): string
    {
        $liste = collect($statuts);

        return match (true) {
            $liste->isEmpty() => 'a_saisir',
            $liste->contains('rejetee') => 'a_corriger',
            $liste->every(fn ($s) => in_array($s, ['validee', 'verrouillee'], true)) => 'validee',
            $liste->every(fn ($s) => $s === 'soumise') => 'soumise',
            default => 'brouillon',
        };
    }

    /** L'enseignant remet sa fiche : toutes les notes doivent être là. */
    public function soumettre(Matiere $matiere, PeriodeScolaire $periode, Utilisateur $auteur): void
    {
        $this->evaluations->enseignantDe($matiere, $auteur);
        $sequence = $this->evaluations->sequenceDe($matiere, $periode->id, 'releve');

        $this->sousVerrou($matiere, $sequence, true, function (Collection $evaluations) use ($matiere, $auteur) {
            if ($evaluations->isEmpty()) {
                throw new ConflictHttpException('Ajoutez au moins une évaluation avant de soumettre ce relevé.');
            }

            if ($evaluations->contains(fn (Evaluation $e) => ! $e->estModifiable())) {
                throw new ConflictHttpException('Ce relevé est déjà soumis.');
            }

            $this->verifierComplet($matiere, $evaluations);
            $this->changer($evaluations, [
                'statut' => 'soumise', 'soumise_par' => $auteur->id, 'soumise_at' => now(),
                'validee_par' => null, 'validee_at' => null, 'motif_rejet' => null,
            ]);
        });
    }

    /** La direction signe la fiche. */
    public function valider(Matiere $matiere, PeriodeScolaire $periode, Utilisateur $auteur): void
    {
        // Possible même quand la saisie de la séquence est close.
        $this->transition($matiere, $periode, 'soumise', "Ce relevé n'attend pas de validation : il doit d'abord être soumis par l'enseignant.", [
            'statut' => 'validee', 'validee_par' => $auteur->id, 'validee_at' => now(), 'motif_rejet' => null,
        ], saisieOuverte: false);
    }

    /** La direction rend la fiche avec un commentaire. */
    public function demanderCorrection(Matiere $matiere, PeriodeScolaire $periode, string $commentaire): void
    {
        $this->transition($matiere, $periode, 'soumise', "Ce relevé n'attend pas de validation : il doit d'abord être soumis par l'enseignant.", [
            'statut' => 'rejetee', 'motif_rejet' => $commentaire,
        ], saisieOuverte: false);
    }

    /** Une fiche déjà signée est rouverte (ex. un parent signale une erreur). */
    public function rouvrir(Matiere $matiere, PeriodeScolaire $periode, string $motif): void
    {
        $this->transition($matiere, $periode, 'validee', 'Seul un relevé validé peut être rouvert.', [
            'statut' => 'rejetee', 'motif_rejet' => $motif, 'validee_par' => null, 'validee_at' => null,
        ], saisieOuverte: false);
    }

    /**
     * Élèves inscrits de la classe → nombre de notes de chaque évaluation
     * (une note « absent » ou « dispense » compte comme remplie).
     *
     * @param  list<int>  $evaluationIds
     * @return array<int, int> evaluation_id → notes
     */
    public static function notesParEvaluation(array $evaluationIds): array
    {
        if ($evaluationIds === []) {
            return [];
        }

        // Les identifiants viennent d'une requête déjà filtrée sur l'école.
        return DB::table('notes')
            ->join('evaluations', 'evaluations.id', '=', 'notes.evaluation_id')
            ->join('matieres', 'matieres.id', '=', 'evaluations.matiere_id')
            ->join('inscriptions', 'inscriptions.id', '=', 'notes.inscription_id')
            ->whereIn('notes.evaluation_id', $evaluationIds)
            ->whereColumn('inscriptions.classe_id', 'matieres.classe_id')
            ->whereIn('inscriptions.statut', Inscription::STATUTS_EN_COURS)
            ->groupBy('notes.evaluation_id')
            ->selectRaw('notes.evaluation_id, COUNT(*) AS n')
            ->pluck('n', 'evaluation_id')->map(fn ($n) => (int) $n)->all();
    }

    /** @param  array<string, mixed>  $valeurs */
    private function transition(Matiere $matiere, PeriodeScolaire $periode, string $attendu, string $refus, array $valeurs, bool $saisieOuverte = true): void
    {
        $sequence = $this->evaluations->sequenceDe($matiere, $periode->id, 'releve');

        $this->sousVerrou($matiere, $sequence, $saisieOuverte, function (Collection $evaluations) use ($attendu, $refus, $valeurs) {
            if ($evaluations->isEmpty() || $evaluations->contains(fn (Evaluation $e) => $e->statut !== $attendu)) {
                throw new ConflictHttpException($refus);
            }

            $this->changer($evaluations, $valeurs);
        });
    }

    /** @param  callable(Collection<int, Evaluation>): void  $fn */
    private function sousVerrou(Matiere $matiere, PeriodeScolaire $sequence, bool $saisieOuverte, callable $fn): void
    {
        $this->evaluations->transaction(function () use ($matiere, $sequence, $saisieOuverte, $fn) {
            $this->evaluations->verrouillerMatiere($matiere->id, $sequence->id, $saisieOuverte);
            $fn(Evaluation::where('matiere_id', $matiere->id)->where('periode_id', $sequence->id)->orderBy('id')->get());
        });
    }

    /**
     * « Il manque 2 notes : OWONA Paul (Devoir 1), ABENA Luc (Devoir 1). »
     *
     * @param  Collection<int, Evaluation>  $evaluations
     */
    private function verifierComplet(Matiere $matiere, Collection $evaluations): void
    {
        $inscrits = Inscription::query()
            ->whereIn('inscriptions.statut', Inscription::STATUTS_EN_COURS)
            ->where('inscriptions.classe_id', $matiere->classe_id)
            ->join('eleves', 'eleves.id', '=', 'inscriptions.eleve_id')
            ->orderBy('eleves.nom')->orderBy('eleves.prenom')
            ->select('inscriptions.*')->with('eleve')->get();

        $notees = DB::table('notes')->whereIn('evaluation_id', $evaluations->modelKeys())
            ->get(['evaluation_id', 'inscription_id'])
            ->groupBy('evaluation_id')->map(fn ($lignes) => $lignes->pluck('inscription_id')->map(fn ($id) => (int) $id)->all());

        $manquants = [];

        foreach ($evaluations as $e) {
            foreach ($inscrits as $i) {
                if (! in_array($i->id, $notees->get($e->id, []), true)) {
                    $manquants[] = "{$i->eleve->nomComplet()} ({$e->libelle})";
                }
            }
        }

        if ($manquants !== []) {
            $total = count($manquants);
            $cites = implode(', ', array_slice($manquants, 0, self::MANQUANTS_CITES));
            $suite = $total > self::MANQUANTS_CITES ? '…' : '';

            throw ValidationException::withMessages([
                'releve' => "Il manque {$total} ".($total > 1 ? 'notes' : 'note')." : {$cites}{$suite}. Mettez « absent » ou « dispense » si l'élève n'a pas composé.",
            ]);
        }
    }

    /**
     * @param  Collection<int, Evaluation>  $evaluations
     * @param  array<string, mixed>  $valeurs
     */
    private function changer(Collection $evaluations, array $valeurs): void
    {
        Evaluation::whereKey($evaluations->modelKeys())->update([...$valeurs, 'updated_at' => now()]);
    }
}
