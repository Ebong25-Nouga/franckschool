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
 *  - plus rien ne change quand le relevé est soumis ou validé (409) ;
 *  - le barème ne descend pas sous une note déjà saisie.
 */
class GererEvaluations
{
    private const RELEVE_SOUMIS = 'Ce relevé est déjà soumis : les notes ne changent plus, sauf si une correction est demandée.';

    /** Nouveaux essais si deux écritures simultanées se bloquent dans MySQL. */
    private const ESSAIS = 3;

    public function __construct(private ConflitsHoraires $conflits) {}

    /** Le compte connecté assure-t-il cette matière ? Sinon 403. */
    public function enseignantDe(Matiere $matiere, Utilisateur $utilisateur): Professeur
    {
        $professeur = $this->conflits->enseignantDe($matiere);

        if ($professeur === null || $professeur->utilisateur_id !== $utilisateur->id || ! $professeur->estActif()) {
            throw new AccessDeniedHttpException("Seul l'enseignant de cette matière peut gérer ses notes.");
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
            throw ValidationException::withMessages([$champ => "Choisissez une séquence de l'année {$matiere->classe->annee->libelle}."]);
        }

        return $sequence;
    }

    /** Année non archivée et saisie de la séquence ouverte ; sinon 409. */
    public function verifierSaisieOuverte(Matiere $matiere, PeriodeScolaire $sequence): void
    {
        $annee = $matiere->classe->annee;

        if (! $annee->estModifiable()) {
            throw new ConflictHttpException("L'année {$annee->libelle} est archivée : les notes ne changent plus.");
        }

        if ($sequence->statut !== 'ouverte') {
            throw new ConflictHttpException("La saisie des notes de la {$sequence->libelle} est close.");
        }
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

            return Evaluation::create([
                'matiere_id' => $matiere->id, 'periode_id' => $sequence->id,
                'type' => $donnees['type'], 'libelle' => $donnees['libelle'],
                'date_evaluation' => $donnees['date_evaluation'],
                'note_sur' => $donnees['note_sur'] ?? 20, 'poids' => $donnees['poids'] ?? 1,
                'cree_par' => $auteur->id,
            ]);
        }));
    }

    /** @param  array{type?: string, libelle?: string, date_evaluation?: string, note_sur?: float|string, poids?: float|string}  $donnees */
    public function modifier(Evaluation $evaluation, Utilisateur $auteur, array $donnees): Evaluation
    {
        $this->verifierAcces($evaluation, $auteur);

        return $this->sansDoublon(fn () => $this->sousVerrou($evaluation, function (Evaluation $evaluation) use ($donnees) {
            if (isset($donnees['date_evaluation'])) {
                $this->verifierDate($evaluation->periode, $donnees['date_evaluation']);
            }

            if (isset($donnees['note_sur'])) {
                $plusHaute = Note::where('evaluation_id', $evaluation->id)->max('valeur');

                if ($plusHaute !== null && (float) $plusHaute > (float) $donnees['note_sur']) {
                    throw ValidationException::withMessages(['note_sur' => 'Une note de '.self::format($plusHaute).' est déjà saisie : le barème ne peut pas être plus petit.']);
                }
            }

            $evaluation->update($donnees);

            return $evaluation;
        }));
    }

    /** Une évaluation en brouillon s'efface avec ses notes (c'est un brouillon). */
    public function supprimer(Evaluation $evaluation, Utilisateur $auteur): void
    {
        $this->verifierAcces($evaluation, $auteur);

        $this->sousVerrou($evaluation, fn (Evaluation $evaluation) => $evaluation->delete());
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

    /** Toujours dans le même ordre (matière d'abord) : pas d'interblocage entre deux écritures. */
    private function verrouillerReleve(int $matiereId, int $periodeId): void
    {
        $matiere = Matiere::whereKey($matiereId)->lockForUpdate()->with('classe.annee')->firstOrFail();
        $sequence = PeriodeScolaire::whereKey($periodeId)->sharedLock()->firstOrFail();
        $this->verifierSaisieOuverte($matiere, $sequence);
        $this->verifierReleveModifiable($matiereId, $periodeId);
    }

    /**
     * @template T
     *
     * @param  callable(): T  $fn
     * @return T
     */
    private function transaction(callable $fn): mixed
    {
        try {
            return DB::transaction($fn, self::ESSAIS);
        } catch (DeadlockException) {
            throw new ConflictHttpException('Ce relevé est modifié en même temps ailleurs : rechargez la page puis réessayez.');
        }
    }

    /** 12.50 → « 12,5 » ; 14.00 → « 14 ». */
    public static function format(string|float $valeur): string
    {
        return rtrim(rtrim(number_format((float) $valeur, 2, ',', ''), '0'), ',');
    }

    private function verifierDate(PeriodeScolaire $sequence, string $date): void
    {
        if ($date < $sequence->date_debut->toDateString() || $date > $sequence->date_fin->toDateString()) {
            throw ValidationException::withMessages(['date_evaluation' => "La date doit être dans la {$sequence->libelle} (du {$sequence->date_debut->format('d/m/Y')} au {$sequence->date_fin->format('d/m/Y')})."]);
        }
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
            throw ValidationException::withMessages(['libelle' => 'Une évaluation porte déjà ce nom dans cette séquence.']);
        }
    }
}
