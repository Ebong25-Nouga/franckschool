<?php

namespace App\Domaines\Evaluations\Actions;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\Evaluations\Modeles\Evaluation;
use App\Domaines\Evaluations\Modeles\Note;
use App\Domaines\Notifications\Actions\PrevenirEcole;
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
 * L'enseignant peut envoyer ses notes en plusieurs fois (décision 083) : les
 * notes envoyées sont bloquées pour lui ; le relevé est soumis quand il est complet.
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

    public function __construct(private GererEvaluations $evaluations, private PrevenirEcole $prevenir) {}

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

    /**
     * L'enseignant envoie les notes tapées, même s'il manque des élèves
     * (décision 083, partie 4). Exemple : 25 élèves notés sur 30 → 25 notes
     * envoyées, bloquées pour lui et visibles par la secrétaire ; il ajoutera
     * les 5 autres plus tard. Quand tout le monde a sa note, le relevé est soumis.
     *
     * @return array{envoyees: int, manquantes: int, etat: string}
     */
    public function soumettre(Matiere $matiere, PeriodeScolaire $periode, Utilisateur $auteur): array
    {
        $this->evaluations->enseignantDe($matiere, $auteur);
        $sequence = $this->evaluations->sequenceDe($matiere, $periode->id, 'releve');

        $resultat = $this->sousVerrou($matiere, $sequence, true, function (Collection $evaluations) use ($matiere, $auteur) {
            if ($evaluations->isEmpty()) {
                throw new ConflictHttpException(__('Ajoutez au moins une évaluation avant de soumettre ce relevé.'));
            }

            if ($evaluations->contains(fn (Evaluation $e) => ! $e->estModifiable())) {
                throw new ConflictHttpException(__('Ce relevé est déjà soumis.'));
            }

            $envoyees = Note::whereIn('evaluation_id', $evaluations->modelKeys())->whereNull('envoyee_at')
                ->update(['envoyee_at' => now(), 'envoyee_par' => $auteur->id]);
            $manquants = self::manquants($matiere, $evaluations);

            if ($manquants === []) {
                $this->changer($evaluations, [
                    'statut' => 'soumise', 'soumise_par' => $auteur->id, 'soumise_at' => now(),
                    'validee_par' => null, 'validee_at' => null, 'motif_rejet' => null,
                ]);

                return ['envoyees' => $envoyees, 'manquantes' => 0, 'etat' => 'soumise'];
            }

            $renvoye = $evaluations->contains(fn (Evaluation $e) => $e->statut === 'rejetee');

            if ($envoyees === 0 && ! $renvoye) {
                throw ValidationException::withMessages(['releve' => __('Aucune nouvelle note à envoyer. :message_manquants', ['message_manquants' => self::messageManquants($manquants)])]);
            }

            if ($renvoye) {
                // Corrections faites, mais il manque encore des élèves : le relevé redevient « en cours ».
                $this->changer($evaluations, ['statut' => 'brouillon', 'motif_rejet' => null]);
            }

            return ['envoyees' => $envoyees, 'manquantes' => count($manquants), 'etat' => 'brouillon'];
        });

        if ($resultat['etat'] === 'soumise') {
            $this->prevenir->releveSoumis($matiere, $periode, $auteur);
        }

        return $resultat;
    }

    /** La direction signe la fiche. */
    public function valider(Matiere $matiere, PeriodeScolaire $periode, Utilisateur $auteur): void
    {
        // Possible même quand la saisie de la séquence est close.
        $this->transition($matiere, $periode, 'soumise', "Ce relevé n'attend pas de validation : il doit d'abord être soumis par l'enseignant.", [
            'statut' => 'validee', 'validee_par' => $auteur->id, 'validee_at' => now(), 'motif_rejet' => null,
        ], saisieOuverte: false);
    }

    /**
     * La direction rend la fiche avec un commentaire : un relevé soumis, ou
     * envoyé en partie (au moins une note envoyée, décision 083).
     */
    public function demanderCorrection(Matiere $matiere, PeriodeScolaire $periode, string $commentaire): void
    {
        $sequence = $this->evaluations->sequenceDe($matiere, $periode->id, 'releve');

        $this->sousVerrou($matiere, $sequence, false, function (Collection $evaluations) use ($commentaire) {
            $soumis = $evaluations->isNotEmpty() && $evaluations->every(fn (Evaluation $e) => $e->statut === 'soumise');
            $envoiPartiel = $evaluations->isNotEmpty() && $evaluations->every(fn (Evaluation $e) => $e->statut === 'brouillon')
                && Note::whereIn('evaluation_id', $evaluations->modelKeys())->whereNotNull('envoyee_at')->exists();

            if (! $soumis && ! $envoiPartiel) {
                throw new ConflictHttpException(__('Ce relevé n\'attend pas de validation : l\'enseignant n\'a encore envoyé aucune note.'));
            }

            $this->changer($evaluations, ['statut' => 'rejetee', 'motif_rejet' => $commentaire]);
        });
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
     *
     * @param  list<int>  $evaluationIds
     * @param  bool  $envoyees  seulement les notes envoyées à la secrétaire
     * @return array<int, int> evaluation_id → notes
     */
    public static function notesParEvaluation(array $evaluationIds, bool $envoyees = false): array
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
            ->when($envoyees, fn ($q) => $q->whereNotNull('notes.envoyee_at'))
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

    /**
     * @template T
     *
     * @param  callable(Collection<int, Evaluation>): T  $fn
     * @return T
     */
    public function sousVerrou(Matiere $matiere, PeriodeScolaire $sequence, bool $saisieOuverte, callable $fn): mixed
    {
        return $this->evaluations->transaction(function () use ($matiere, $sequence, $saisieOuverte, $fn) {
            $this->evaluations->verrouillerMatiere($matiere->id, $sequence->id, $saisieOuverte);

            return $fn(Evaluation::where('matiere_id', $matiere->id)->where('periode_id', $sequence->id)->orderBy('id')->get());
        });
    }

    /**
     * Les élèves en cours de la classe sans note, par évaluation.
     *
     * @param  Collection<int, Evaluation>  $evaluations
     * @return list<array{evaluation: Evaluation, inscription: Inscription}>
     */
    public static function manquants(Matiere $matiere, Collection $evaluations): array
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
                    $manquants[] = ['evaluation' => $e, 'inscription' => $i];
                }
            }
        }

        return $manquants;
    }

    /**
     * « Il manque 2 notes : OWONA Paul (Devoir 1), ABENA Luc (Devoir 1). … »
     *
     * @param  list<array{evaluation: Evaluation, inscription: Inscription}>  $manquants
     */
    private static function messageManquants(array $manquants): string
    {
        $total = count($manquants);
        $noms = array_map(fn ($m) => "{$m['inscription']->eleve->nomComplet()} ({$m['evaluation']->libelle})", array_slice($manquants, 0, self::MANQUANTS_CITES));
        $suite = $total > self::MANQUANTS_CITES ? '…' : '';

        return "Il manque {$total} ".($total > 1 ? 'notes' : 'note').' : '.implode(', ', $noms)."{$suite}. Un élève absent compose plus tard ; sinon mettez sa note (0 compris).";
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
