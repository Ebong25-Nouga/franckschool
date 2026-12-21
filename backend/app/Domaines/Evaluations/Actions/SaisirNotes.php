<?php

namespace App\Domaines\Evaluations\Actions;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\Evaluations\Modeles\Evaluation;
use App\Domaines\Evaluations\Modeles\Note;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

/**
 * L'enseignant saisit les notes d'une évaluation, en brouillon (lot 4a).
 *
 * Exemple : « Devoir 1 » sur 20 → Luc 14, Marie 12,5, Paul : case vide
 * (absent, il composera plus tard). Toujours un nombre, 0 compris (décision 083).
 * Il peut envoyer une partie des élèves à la fois (Entrée passe au suivant) ;
 * « aucune » efface une note saisie par erreur.
 *
 * Règles : seulement les élèves inscrits (en cours) dans la classe ; une note
 * entre 0 et le barème ; plus rien ne change quand le relevé est soumis.
 * Une note déjà envoyée à la secrétaire est bloquée, sauf si elle renvoie le
 * relevé « à corriger » (décision 083, partie 4).
 */
class SaisirNotes
{
    /** Effacer la note d'un élève (retour à « pas encore saisie »). */
    public const AUCUNE = 'aucune';

    public function __construct(private GererEvaluations $evaluations) {}

    /** @return Collection<int, Inscription> élèves en cours de la classe, par ordre alphabétique */
    public function elevesDe(Evaluation $evaluation): Collection
    {
        return Inscription::query()
            ->whereIn('inscriptions.statut', Inscription::STATUTS_EN_COURS)
            ->where('inscriptions.classe_id', $evaluation->matiere->classe_id)
            ->join('eleves', 'eleves.id', '=', 'inscriptions.eleve_id')
            ->orderBy('eleves.nom')->orderBy('eleves.prenom')
            ->select('inscriptions.*')->with('eleve')->get();
    }

    /**
     * Après la première soumission (correction demandée), chaque note créée,
     * changée ou effacée est copiée dans historique_notes avec le motif donné,
     * ou à défaut le commentaire de la direction.
     *
     * @param  list<array{inscription_id: int, statut: string, valeur?: float|string|null, appreciation?: string|null}>  $saisies
     */
    public function executer(Evaluation $evaluation, Utilisateur $auteur, array $saisies, ?string $motif = null): void
    {
        $this->evaluations->verifierAcces($evaluation, $auteur);
        $this->verifierEleves($evaluation, $saisies);

        try {
            // Sous le verrou du relevé : barème, séquence, année et statut relus.
            $this->evaluations->sousVerrou($evaluation, fn (Evaluation $fraiche) => $this->enregistrer($fraiche, $auteur, $saisies, $motif));
        } catch (UniqueConstraintViolationException) {
            throw new ConflictHttpException(__('Ces notes viennent d\'être enregistrées ailleurs : rechargez la page.'));
        }
    }

    /** @param  list<array{inscription_id: int, statut: string, valeur?: float|string|null, appreciation?: string|null}>  $saisies */
    private function verifierEleves(Evaluation $evaluation, array $saisies): void
    {
        $inscrits = $this->elevesDe($evaluation)->pluck('id')->all();
        // Un élève parti de la classe : sa note peut encore être effacée, pas changée.
        $dejaNotes = Note::where('evaluation_id', $evaluation->id)->pluck('inscription_id')->all();
        $vus = [];

        foreach ($saisies as $i => $s) {
            $id = (int) $s['inscription_id'];
            $permis = in_array($id, $inscrits, true) || ($s['statut'] === self::AUCUNE && in_array($id, $dejaNotes, true));

            if (! $permis) {
                throw ValidationException::withMessages(["notes.$i.inscription_id" => __('Cet élève n\'est pas inscrit dans cette classe.')]);
            }

            if (isset($vus[$id])) {
                throw ValidationException::withMessages(["notes.$i.inscription_id" => __('Cet élève apparaît deux fois.')]);
            }
            $vus[$id] = true;
        }
    }

    /** @param  list<array{inscription_id: int, statut: string, valeur?: float|string|null, appreciation?: string|null}>  $saisies */
    private function enregistrer(Evaluation $evaluation, Utilisateur $auteur, array $saisies, ?string $motif): void
    {
        $journal = new JournalDesNotes($evaluation, $auteur, $motif);
        // Barème relu sous verrou : un changement de barème simultané est pris en compte.
        $bareme = (float) $evaluation->note_sur;

        foreach ($saisies as $i => $s) {
            if ($s['statut'] === 'saisie' && (float) $s['valeur'] > $bareme) {
                throw ValidationException::withMessages(["notes.$i.valeur" => __('La note ne dépasse pas :valeur.', ['valeur' => GererEvaluations::format($bareme)])]);
            }
        }

        $existantes = Note::where('evaluation_id', $evaluation->id)
            ->whereIn('inscription_id', array_map(fn ($s) => (int) $s['inscription_id'], $saisies))
            ->get()->keyBy('inscription_id');

        if ($evaluation->statut !== 'rejetee') {
            $this->verifierNonEnvoyees($existantes, $saisies);
        }

        foreach ($saisies as $s) {
            $id = (int) $s['inscription_id'];
            $note = $existantes->get($id);

            if ($s['statut'] === self::AUCUNE) {
                if ($note !== null) {
                    $journal->noter($id, $note, null);
                    $note->delete();
                }

                continue;
            }

            $valeurs = [
                'statut' => $s['statut'],
                'valeur' => $s['statut'] === 'saisie' ? $s['valeur'] : null,
                'appreciation' => $s['appreciation'] ?? null,
            ];

            if ($note === null) {
                $nouvelle = Note::create([...$valeurs, 'evaluation_id' => $evaluation->id, 'inscription_id' => $id, 'saisie_par' => $auteur->id]);
                $journal->noter($id, null, $nouvelle);

                continue;
            }

            $avant = $note->replicate();
            $note->fill($valeurs);

            if ($note->isDirty('valeur')) {
                $note->zero_automatique = false;
            }

            if ($note->isDirty()) {
                $journal->noter($id, $avant, $note);
                $note->modifie_par = $auteur->id;
                $note->save();
            }
        }
    }

    /**
     * Une note envoyée ne change plus : « La note de NGONO Marie est déjà
     * envoyée… ». Renvoyer la même valeur (l'écran envoie toute la liste) est permis.
     *
     * @param  Collection<int, Note>  $existantes
     * @param  list<array{inscription_id: int, statut: string, valeur?: float|string|null, appreciation?: string|null}>  $saisies
     */
    private function verifierNonEnvoyees(Collection $existantes, array $saisies): void
    {
        foreach ($saisies as $i => $s) {
            $note = $existantes->get((int) $s['inscription_id']);

            if ($note === null || ! $note->estEnvoyee()) {
                continue;
            }

            $memeNote = $s['statut'] === 'saisie'
                && (int) round((float) $s['valeur'] * 100) === (int) round((float) $note->valeur * 100)
                && ($s['appreciation'] ?? null) === $note->appreciation;

            if (! $memeNote) {
                $nom = Inscription::with('eleve')->find($note->inscription_id)?->eleve?->nomComplet() ?? 'cet élève';

                throw new ConflictHttpException(__('La note de :nom est déjà envoyée : pour la changer, demandez au secrétariat de vous renvoyer le relevé.', ['nom' => $nom]));
            }
        }
    }
}
