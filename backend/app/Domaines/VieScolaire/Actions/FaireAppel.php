<?php

namespace App\Domaines\VieScolaire\Actions;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\Enseignants\Modeles\Professeur;
use App\Domaines\Notifications\Actions\PrevenirEcole;
use App\Domaines\VieScolaire\ConflitsHoraires;
use App\Domaines\VieScolaire\Modeles\AbsenceRetard;
use App\Domaines\VieScolaire\Modeles\Appel;
use App\Domaines\VieScolaire\Modeles\AppelSignalement;
use App\Domaines\VieScolaire\Modeles\Cours;
use App\Socle\Temps\HeureLocale;
use Carbon\CarbonImmutable;
use Illuminate\Database\DeadlockException;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * L'enseignant fait l'appel de son cours (décision 038).
 *
 * Exemple : lundi 14/09 à 07:35, M. Ekotto valide l'appel de « 4e A,
 * Mathématiques 07:30 – 09:30 » : Marie absente, Paul 15 min de retard.
 * Deux lignes vont chez la secrétaire (absences_retards).
 *
 * Règles :
 *  - seul l'enseignant qui assure la matière aujourd'hui fait l'appel ;
 *  - toujours pour AUJOURD'HUI (heure de Douala), le jour du cours, à partir
 *    de l'heure de début : pas d'appel pour demain, ni pour un jour passé ;
 *  - le même jour, il peut corriger : un élève redevenu présent voit son
 *    absence retirée (corbeille, motif « Appel corrigé par l'enseignant »),
 *    sauf si un parent l'a déjà justifiée ou attend une réponse : alors
 *    c'est la secrétaire qui décide (409) ;
 *  - seuls les élèves inscrits (en cours) dans la classe peuvent être signalés.
 */
class FaireAppel
{
    /** Nouveaux essais si deux validations simultanées se bloquent dans MySQL. */
    private const ESSAIS = 3;

    public function __construct(private ConflitsHoraires $conflits, private PrevenirEcole $prevenir) {}

    /** Le compte connecté est-il l'enseignant de ce cours ? Sinon 403. */
    public function enseignantDuCours(Cours $cours, Utilisateur $utilisateur): Professeur
    {
        if ($cours->matiere === null || $cours->classe === null) {
            throw new NotFoundHttpException;
        }

        $professeur = $this->conflits->enseignantDe($cours->matiere);

        if ($professeur === null || $professeur->utilisateur_id !== $utilisateur->id || ! $professeur->estActif()) {
            throw new AccessDeniedHttpException(__('Seul l\'enseignant de ce cours peut faire son appel.'));
        }

        return $professeur;
    }

    /** « L'appel s'ouvre à 07:30. » si ce n'est pas encore possible. */
    public function verifierOuverture(Cours $cours, CarbonImmutable $maintenant): void
    {
        $annee = $cours->classe->annee;

        if (! $annee->estModifiable()) {
            throw new ConflictHttpException(__('L\'année :libelle est archivée : plus d\'appel possible.', ['libelle' => $annee->libelle]));
        }

        if ($maintenant->dayOfWeekIso !== $cours->jour_semaine) {
            $jour = Cours::JOURS[$cours->jour_semaine] ?? '';

            throw new ConflictHttpException(__('Ce cours a lieu le :jour : l\'appel se fait ce jour-là.', ['jour' => $jour]));
        }

        if ($maintenant->format('H:i') < $cours->heure_debut) {
            throw new ConflictHttpException(__('L\'appel s\'ouvre à :heure_debut, au début du cours.', ['heure_debut' => $cours->heure_debut]));
        }
    }

    /**
     * @param  list<array{inscription_id: int, statut: string, minutes_retard?: int|null}>  $signalements
     */
    public function executer(Cours $cours, Utilisateur $auteur, array $signalements): Appel
    {
        // Une seule lecture de l'heure : la vérification et l'enregistrement
        // portent sur la même date, même à 23:59:59.
        $maintenant = HeureLocale::maintenant();
        $professeur = $this->enseignantDuCours($cours, $auteur);
        $this->verifierOuverture($cours, $maintenant);
        $effectif = $this->verifierEleves($cours, $signalements);
        $date = $maintenant->toDateString();

        try {
            return DB::transaction(
                fn () => $this->enregistrer($cours, $professeur, $auteur, $signalements, $date, $effectif),
                self::ESSAIS,
            );
        } catch (UniqueConstraintViolationException|DeadlockException) {
            // Deux validations au même instant : la première a gagné.
            throw new ConflictHttpException(__('L\'appel vient d\'être enregistré : rechargez la page puis corrigez-le si besoin.'));
        }
    }

    /** @return Collection<int, Inscription> élèves inscrits de la classe, par ordre alphabétique */
    public function elevesDuCours(Cours $cours): Collection
    {
        return Inscription::query()
            ->whereIn('inscriptions.statut', Inscription::STATUTS_EN_COURS)
            ->where('inscriptions.classe_id', $cours->classe_id)
            ->join('eleves', 'eleves.id', '=', 'inscriptions.eleve_id')
            ->orderBy('eleves.nom')->orderBy('eleves.prenom')
            ->select('inscriptions.*')->with('eleve')->get();
    }

    /** L'appel du jour de ce cours, s'il est déjà fait. */
    public function appelDuJour(Cours $cours): ?Appel
    {
        return Appel::where('emploi_temps_id', $cours->id)
            ->where('date_cours', HeureLocale::aujourdhui())->with('signalements')->first();
    }

    /**
     * @param  list<array{inscription_id: int, statut: string, minutes_retard?: int|null}>  $signalements
     * @return int l'effectif de la classe
     */
    private function verifierEleves(Cours $cours, array $signalements): int
    {
        $inscrits = $this->elevesDuCours($cours)->pluck('id')->all();
        $duree = $cours->dureeMinutes();
        $vus = [];

        foreach ($signalements as $i => $s) {
            $id = (int) $s['inscription_id'];

            if (! in_array($id, $inscrits, true)) {
                throw ValidationException::withMessages(["signalements.$i.inscription_id" => __('Cet élève n\'est pas inscrit dans cette classe.')]);
            }

            if (isset($vus[$id])) {
                throw ValidationException::withMessages(["signalements.$i.inscription_id" => __('Cet élève est signalé deux fois.')]);
            }
            $vus[$id] = true;

            if ($s['statut'] === 'retard' && ($s['minutes_retard'] ?? 0) >= $duree) {
                throw ValidationException::withMessages(["signalements.$i.minutes_retard" => __('Le retard doit être plus court que le cours (:duree min) : sinon, marquez l\'élève absent.', ['duree' => $duree])]);
            }
        }

        return count($inscrits);
    }

    /** @param  list<array{inscription_id: int, statut: string, minutes_retard?: int|null}>  $signalements */
    private function enregistrer(Cours $cours, Professeur $professeur, Utilisateur $auteur, array $signalements, string $date, int $effectif): Appel
    {
        $appel = Appel::where('emploi_temps_id', $cours->id)->where('date_cours', $date)->lockForUpdate()->first();

        if ($appel === null) {
            $appel = Appel::create([
                'emploi_temps_id' => $cours->id, 'date_cours' => $date, 'professeur_id' => $professeur->id,
                'effectif' => $effectif, 'valide_le' => now(),
            ]);
        } else {
            // professeur_id garde l'auteur de l'appel ; seule l'heure de correction change.
            $appel->update(['effectif' => $effectif, 'corrige_le' => now()]);
        }

        $anciens = $appel->signalements()->get()->keyBy('inscription_id');
        $nouveaux = collect($signalements)->keyBy(fn (array $s) => (int) $s['inscription_id']);
        $absences = AbsenceRetard::whereIn('appel_signalement_id', $anciens->pluck('id'))
            ->lockForUpdate()->get()->keyBy('appel_signalement_id');

        // Élèves redevenus présents : absence retirée, signalement effacé.
        foreach ($anciens->diffKeys($nouveaux) as $ancien) {
            $this->retirerAbsence($ancien, $absences->get($ancien->id));
            $ancien->delete();
        }

        foreach ($nouveaux as $inscriptionId => $s) {
            $signalement = $anciens->get($inscriptionId)
                ?? new AppelSignalement(['appel_id' => $appel->id, 'inscription_id' => $inscriptionId]);
            $signalement->fill([
                'statut' => $s['statut'],
                'minutes_retard' => $s['statut'] === 'retard' ? (int) $s['minutes_retard'] : null,
            ])->save();

            $this->noterAbsence($cours, $signalement, $absences->get($signalement->id), $auteur, $date);
        }

        return $appel->load('signalements');
    }

    private function noterAbsence(Cours $cours, AppelSignalement $signalement, ?AbsenceRetard $absence, Utilisateur $auteur, string $date): void
    {
        $absence ??= new AbsenceRetard(['appel_signalement_id' => $signalement->id, 'statut' => 'non_justifiee']);

        $absence->fill([
            'inscription_id' => $signalement->inscription_id,
            'type' => $signalement->statut === 'retard' ? 'retard' : 'absence',
            'date_absence' => $date,
            'heure_debut' => $cours->heure_debut, 'heure_fin' => $cours->heure_fin,
            'duree_minutes' => $signalement->minutes_retard ?? $cours->dureeMinutes(),
            'matiere_id' => $cours->matiere_id, 'emploi_temps_id' => $cours->id,
        ]);
        $absence->signale_par ??= $auteur->id;
        $nouvelle = ! $absence->exists;
        $absence->save();

        // Les parents sont prévenus une fois, à la première saisie (pas à chaque correction de l'appel).
        if ($nouvelle) {
            $this->prevenir->absence($absence);
        }
    }

    /**
     * L'élève était là finalement : l'absence part à la corbeille (restaurable),
     * détachée du signalement qui, lui, est effacé. Une absence déjà justifiée
     * ou dont la justification attend une réponse n'est pas retirée ainsi.
     */
    private function retirerAbsence(AppelSignalement $signalement, ?AbsenceRetard $absence): void
    {
        if ($absence === null) {
            return;
        }

        if ($absence->statut !== 'non_justifiee') {
            $eleve = $signalement->inscription()->with('eleve')->first()?->eleve?->nomComplet() ?? 'Cet élève';

            throw new ConflictHttpException(__(':eleve : un parent a déjà justifié cette absence. Demandez à la secrétaire de la retirer.', ['eleve' => $eleve]));
        }

        $absence->appel_signalement_id = null;
        $absence->motif_retrait = AbsenceRetard::MOTIF_CORRECTION;
        $absence->save();
        $absence->delete();
    }
}
