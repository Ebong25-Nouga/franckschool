<?php

namespace App\Domaines\Evaluations\Actions;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Enseignants\Modeles\Professeur;
use App\Domaines\Evaluations\Modeles\Evaluation;
use App\Domaines\Evaluations\Modeles\Note;
use App\Domaines\Structure\Modeles\Matiere;
use App\Domaines\Structure\Modeles\PeriodeScolaire;
use App\Domaines\VieScolaire\ConflitsHoraires;
use Illuminate\Database\DeadlockException;
use Illuminate\Database\QueryException;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * L'enseignant crée, modifie ou supprime ses évaluations (lot 4a).
 *
 * Exemple : M. KAMGA crée « Devoir 1 » en Mathématiques 4e A, séquence 1,
 * le 25/09/2026, sur 20, poids 1.
 *
 * Règles :
 *  - seul l'enseignant qui assure la matière aujourd'hui (403 sinon) ;
 *  - une séquence de l'année de la classe, dont la saisie est ouverte ;
 *  - une date comprise dans la séquence ; un nom unique dans le relevé ;
 *  - une seule évaluation par séquence (décision 083) ;
 *  - plus rien ne change quand le relevé est soumis ou validé (409) ;
 *  - le barème ne descend pas sous une note déjà saisie.
 */
class GererEvaluations
{
    private const RELEVE_SOUMIS = 'Ce relevé est déjà soumis : les notes ne changent plus, sauf si une correction est demandée.';

    /** Nouveaux essais si deux écritures simultanées se bloquent dans MySQL. */
    private const ESSAIS = 3;

    private const ATTENTE_VERROU_TROP_LONGUE = 1205;

    private const MODIFIE_AILLEURS = 'Ce relevé est modifié en même temps ailleurs : rechargez la page puis réessayez.';

    public function __construct(private ConflitsHoraires $conflits) {}

    /** Le compte connecté assure-t-il cette matière ? Sinon 403. */
    public function enseignantDe(Matiere $matiere, Utilisateur $utilisateur): Professeur
    {
        $professeur = $this->conflits->enseignantDe($matiere);

        if ($professeur === null || $professeur->utilisateur_id !== $utilisateur->id || ! $professeur->estActif()) {
            throw new AccessDeniedHttpException(__('Seul l\'enseignant de cette matière peut gérer ses notes.'));
        }

        return $professeur;
    }

    /** La séquence appartient à l'année de la classe ; sinon erreur sur le champ. */
    public function sequenceDe(Matiere $matiere, int $periodeId, string $champ = 'sequence_id'): PeriodeScolaire
    {
        $matiere->loadMissing('classe.annee');

        if ($matiere->classe === null) {
            throw new NotFoundHttpException;
        }

        $sequence = PeriodeScolaire::where('id', $periodeId)->where('type', 'sequence')
            ->where('annee_scolaire_id', $matiere->classe->annee_scolaire_id)->first();

        if ($sequence === null) {
            throw ValidationException::withMessages([$champ => __('Choisissez une séquence de l\'année :libelle.', ['libelle' => $matiere->classe->annee->libelle])]);
        }

        return $sequence;
    }

    /**
     * Année non archivée et saisie de la séquence ouverte ; sinon 409.
     * Ouverte = statut « ouverte » et, si l'école a fixé des dates de saisie
     * (décision 083), aujourd'hui entre ces dates (le dernier jour compris).
     * Exception : un relevé renvoyé par la direction (« à corriger ») reste
     * corrigeable après la clôture, sinon il serait bloqué pour toujours.
     */
    public function verifierSaisieOuverte(Matiere $matiere, PeriodeScolaire $sequence): void
    {
        $this->verifierAnneeModifiable($matiere);

        $raison = $sequence->raisonSaisieFermee();

        if ($raison !== null && ! $this->estRenvoye($matiere->id, $sequence->id)) {
            throw new ConflictHttpException($raison);
        }
    }

    private function estRenvoye(int $matiereId, int $periodeId): bool
    {
        return Evaluation::where('matiere_id', $matiereId)->where('periode_id', $periodeId)->where('statut', 'rejetee')->exists();
    }

    /** Le relevé (même matière, même séquence) est-il encore en brouillon ou à corriger ? */
    public function verifierReleveModifiable(int $matiereId, int $periodeId): void
    {
        $bloquee = Evaluation::where('matiere_id', $matiereId)->where('periode_id', $periodeId)
            ->whereNotIn('statut', Evaluation::STATUTS_MODIFIABLES)->exists();

        if ($bloquee) {
            throw new ConflictHttpException(self::RELEVE_SOUMIS);
        }
    }

    /** @param  array{sequence_id: int, type: string, libelle: string, date_evaluation: string, note_sur?: float|string|null, poids?: float|string|null}  $donnees */
    public function creer(Matiere $matiere, Utilisateur $auteur, array $donnees): Evaluation
    {
        $this->enseignantDe($matiere, $auteur);
        $sequence = $this->sequenceDe($matiere, (int) $donnees['sequence_id']);
        $this->verifierSaisieOuverte($matiere, $sequence);
        $this->verifierDate($sequence, $donnees['date_evaluation']);

        return $this->sansDoublon(fn () => $this->transaction(function () use ($matiere, $sequence, $auteur, $donnees) {
            $this->verrouillerReleve($matiere->id, $sequence->id);
            $this->verifierUneParSequence($matiere->id, $sequence);

            return Evaluation::create([
                'matiere_id' => $matiere->id, 'periode_id' => $sequence->id,
                'type' => $donnees['type'], 'libelle' => $donnees['libelle'],
                'date_evaluation' => $donnees['date_evaluation'],
                'note_sur' => $donnees['note_sur'] ?? 20, 'poids' => $donnees['poids'] ?? 1,
                'cree_par' => $auteur->id,
            ]);
        }));
    }

    /**
     * Une seule évaluation par matière et par séquence (décision 083, partie 3).
     * Plusieurs devoirs en classe : l'enseignant fait lui-même le calcul et tape une note.
     * Dates réglées pour tout le trimestre : 2 évaluations, la 1re pour la
     * séquence 1, la 2e pour la séquence 2, dans cet ordre.
     * Appelée sous le verrou du relevé : deux clics simultanés n'en créent pas deux.
     */
    private function verifierUneParSequence(int $matiereId, PeriodeScolaire $sequence): void
    {
        if (Evaluation::where('matiere_id', $matiereId)->where('periode_id', $sequence->id)->exists()) {
            throw ValidationException::withMessages(['sequence_id' => __('Il y a déjà une évaluation pour la :libelle : une seule par séquence. Plusieurs devoirs ? Faites vous-même le calcul et tapez une seule note.', ['libelle' => $sequence->libelle])]);
        }

        $trimestre = $sequence->parent_id === null ? null : $sequence->loadMissing('trimestre')->trimestre;

        if ($trimestre?->saisie_par !== 'trimestre') {
            return;
        }

        $premiere = PeriodeScolaire::where('parent_id', $trimestre->id)->where('type', 'sequence')->orderBy('numero')->first();

        if ($premiere !== null && $premiere->id !== $sequence->id
            && ! Evaluation::where('matiere_id', $matiereId)->where('periode_id', $premiere->id)->exists()) {
            throw ValidationException::withMessages(['sequence_id' => __('Les dates sont réglées pour tout le :libelle : créez d\'abord l\'évaluation de la :libelle2.', ['libelle' => $trimestre->libelle, 'libelle2' => $premiere->libelle])]);
        }
    }

    /** @param  array{type?: string, libelle?: string, date_evaluation?: string, note_sur?: float|string, poids?: float|string}  $donnees */
    public function modifier(Evaluation $evaluation, Utilisateur $auteur, array $donnees): Evaluation
    {
        $this->verifierAcces($evaluation, $auteur);

        return $this->sansDoublon(fn () => $this->sousVerrou($evaluation, function (Evaluation $evaluation) use ($donnees) {
            if (isset($donnees['date_evaluation'])) {
                $this->verifierDate($evaluation->periode, $donnees['date_evaluation']);
            }

            if ($evaluation->soumise_at !== null || self::aDesNotesEnvoyees($evaluation)) {
                $this->verifierChampsGeles($evaluation, $donnees);
            }

            if (isset($donnees['note_sur'])) {
                $plusHaute = Note::where('evaluation_id', $evaluation->id)->max('valeur');

                if ($plusHaute !== null && (float) $plusHaute > (float) $donnees['note_sur']) {
                    throw ValidationException::withMessages(['note_sur' => __('Une note de :valeur est déjà saisie : le barème ne peut pas être plus petit.', ['valeur' => self::format($plusHaute)])]);
                }
            }

            $evaluation->update($donnees);

            return $evaluation;
        }));
    }

    /** Au moins une note envoyée à la secrétaire (décision 083, partie 4). */
    private static function aDesNotesEnvoyees(Evaluation $evaluation): bool
    {
        return Note::where('evaluation_id', $evaluation->id)->whereNotNull('envoyee_at')->exists();
    }

    /**
     * Après un envoi, le barème, le poids et le type ne changent plus :
     * ils pèsent sur les moyennes et ne sont pas dans l'historique des notes.
     *
     * @param  array<string, mixed>  $donnees
     */
    private function verifierChampsGeles(Evaluation $evaluation, array $donnees): void
    {
        $change = (isset($donnees['note_sur']) && (float) $donnees['note_sur'] !== (float) $evaluation->note_sur)
            || (isset($donnees['poids']) && (float) $donnees['poids'] !== (float) $evaluation->poids)
            || (isset($donnees['type']) && $donnees['type'] !== $evaluation->type);

        if ($change) {
            throw new ConflictHttpException(__('Des notes de cette évaluation sont déjà envoyées : son barème, son poids et son type ne changent plus.'));
        }
    }

    /**
     * Une évaluation jamais soumise s'efface avec ses notes (c'est un brouillon).
     * Une fois soumise, elle reste : ses notes et leur historique sont gardés.
     */
    public function supprimer(Evaluation $evaluation, Utilisateur $auteur): void
    {
        $this->verifierAcces($evaluation, $auteur);

        $this->sousVerrou($evaluation, function (Evaluation $evaluation) {
            if ($evaluation->soumise_at !== null || self::aDesNotesEnvoyees($evaluation)) {
                throw new ConflictHttpException(__('Des notes de cette évaluation sont déjà envoyées : elle ne peut plus être supprimée, seulement corrigée.'));
            }

            $evaluation->delete();
        });
    }

    /**
     * Exécute $fn sous le verrou du relevé, sur une évaluation relue : la
     * matière est verrouillée (la soumission du lot 4b prendra le même verrou),
     * puis la séquence, l'année et le statut du relevé sont revérifiés.
     *
     * @template T
     *
     * @param  callable(Evaluation): T  $fn
     * @return T
     */
    public function sousVerrou(Evaluation $evaluation, callable $fn): mixed
    {
        return $this->transaction(function () use ($evaluation, $fn) {
            $this->verrouillerReleve($evaluation->matiere_id, $evaluation->periode_id);

            return $fn(Evaluation::whereKey($evaluation->id)->with(['matiere.classe.annee', 'periode'])->firstOrFail());
        });
    }

    /** Enseignant de la matière, année non archivée, saisie de la séquence ouverte. */
    public function verifierAcces(Evaluation $evaluation, Utilisateur $auteur): void
    {
        $evaluation->loadMissing(['matiere.classe.annee', 'periode']);

        // Matière retirée de la classe : ses évaluations ne sont plus accessibles.
        if ($evaluation->matiere === null || $evaluation->matiere->classe === null) {
            throw new NotFoundHttpException;
        }

        $this->enseignantDe($evaluation->matiere, $auteur);
        $this->verifierSaisieOuverte($evaluation->matiere, $evaluation->periode);
    }

    /**
     * Le verrou du relevé, pris par toute écriture (saisie, soumission,
     * validation…) : la matière d'abord, toujours dans le même ordre, donc pas
     * d'interblocage. Puis la séquence et l'année sont relues et revérifiées.
     */
    public function verrouillerMatiere(int $matiereId, int $periodeId, bool $saisieOuverte = true): void
    {
        $matiere = Matiere::whereKey($matiereId)->lockForUpdate()->with('classe.annee')->firstOrFail();
        $sequence = PeriodeScolaire::whereKey($periodeId)->sharedLock()->firstOrFail();

        if ($saisieOuverte) {
            $this->verifierSaisieOuverte($matiere, $sequence);
        } else {
            $this->verifierAnneeModifiable($matiere);
        }
    }

    /** La validation reste possible quand la saisie est close : seule une année archivée l'arrête. */
    public function verifierAnneeModifiable(Matiere $matiere): void
    {
        $annee = $matiere->classe->annee;

        if (! $annee->estModifiable()) {
            throw new ConflictHttpException(__('L\'année :libelle est archivée : les notes ne changent plus.', ['libelle' => $annee->libelle]));
        }
    }

    private function verrouillerReleve(int $matiereId, int $periodeId): void
    {
        $this->verrouillerMatiere($matiereId, $periodeId);
        $this->verifierReleveModifiable($matiereId, $periodeId);
    }

    /**
     * Transaction avec nouveaux essais ; un interblocage persistant devient un 409.
     *
     * @template T
     *
     * @param  callable(): T  $fn
     * @return T
     */
    public function transaction(callable $fn): mixed
    {
        try {
            return DB::transaction($fn, self::ESSAIS);
        } catch (DeadlockException) {
            throw new ConflictHttpException(self::MODIFIE_AILLEURS);
        } catch (QueryException $e) {
            // MySQL 1205 : attente de verrou trop longue, même réponse qu'un interblocage.
            if (($e->errorInfo[1] ?? null) === self::ATTENTE_VERROU_TROP_LONGUE) {
                throw new ConflictHttpException(self::MODIFIE_AILLEURS);
            }

            throw $e;
        }
    }

    /** 12.50 → « 12,5 » ; 14.00 → « 14 ». */
    public static function format(string|float $valeur): string
    {
        return rtrim(rtrim(number_format((float) $valeur, 2, ',', ''), '0'), ',');
    }

    /**
     * La date de l'évaluation est dans les dates de saisie fixées par l'école
     * (décision 083) ; sans dates fixées, dans les dates de la séquence.
     */
    private function verifierDate(PeriodeScolaire $sequence, string $date): void
    {
        $fenetre = $sequence->fenetreSaisie();
        [$debut, $fin, $quoi] = $fenetre !== null
            ? [$fenetre['debut'], $fenetre['fin'], "les dates de saisie de la {$sequence->libelle}"]
            : [$sequence->date_debut->toDateString(), $sequence->date_fin->toDateString(), "la {$sequence->libelle}"];

        if ($date < $debut || $date > $fin) {
            throw ValidationException::withMessages(['date_evaluation' => __('La date doit être dans :quoi (du :jour au :jour2).', ['quoi' => $quoi, 'jour' => self::jour($debut), 'jour2' => self::jour($fin)])]);
        }
    }

    private static function jour(string $date): string
    {
        return implode('/', array_reverse(explode('-', $date)));
    }

    /**
     * @template T
     *
     * @param  callable(): T  $fn
     * @return T
     */
    private function sansDoublon(callable $fn): mixed
    {
        try {
            return $fn();
        } catch (UniqueConstraintViolationException) {
            throw ValidationException::withMessages(['libelle' => __('Une évaluation porte déjà ce nom dans cette séquence.')]);
        }
    }
}
