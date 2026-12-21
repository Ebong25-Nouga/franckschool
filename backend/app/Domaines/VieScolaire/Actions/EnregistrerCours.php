<?php

namespace App\Domaines\VieScolaire\Actions;

use App\Domaines\Enseignants\Modeles\Professeur;
use App\Domaines\Notifications\Actions\PrevenirEcole;
use App\Domaines\Structure\Modeles\Classe;
use App\Domaines\Structure\Modeles\Matiere;
use App\Domaines\VieScolaire\ConflitsHoraires;
use App\Domaines\VieScolaire\Modeles\Cours;
use App\Domaines\VieScolaire\Modeles\Pause;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

/**
 * Ajouter, déplacer ou retirer un cours (décisions 036, 037, 058 et 066).
 *
 * Les vérifications se font sous verrou (la classe, puis l'enseignant) : deux
 * secrétaires qui placent un cours au même moment ne peuvent pas créer de
 * chevauchement.
 */
class EnregistrerCours
{
    public function __construct(private readonly ConflitsHoraires $conflits, private readonly GererPauses $pauses, private readonly PrevenirEcole $prevenir) {}

    public function creer(Matiere $matiere, int $jour, string $debut, string $fin): Cours
    {
        return DB::transaction(function () use ($matiere, $jour, $debut, $fin) {
            $this->verifier($matiere, $jour, $debut, $fin);

            return Cours::create([
                'classe_id' => $matiere->classe_id, 'matiere_id' => $matiere->id,
                'jour_semaine' => $jour, 'heure_debut' => $debut, 'heure_fin' => $fin,
            ]);
        });
    }

    /**
     * $prevenirParents (case cochée par défaut, décision 058) : le cours est
     * signalé « Modifié » aux parents avec ce qu'il était avant.
     */
    public function modifier(Cours $cours, Matiere $matiere, int $jour, string $debut, string $fin, bool $prevenirParents): Cours
    {
        $this->verifierAnneeOuverte($cours->classe);

        return DB::transaction(function () use ($cours, $matiere, $jour, $debut, $fin, $prevenirParents) {
            $this->verifier($matiere, $jour, $debut, $fin, $cours->id);

            $ancien = (clone $cours)->loadMissing('matiere');
            $avant = $this->description($ancien);
            $cours->fill([
                'classe_id' => $matiere->classe_id, 'matiere_id' => $matiere->id,
                'jour_semaine' => $jour, 'heure_debut' => $debut, 'heure_fin' => $fin,
            ]);

            $aPrevenir = $prevenirParents && $cours->isDirty(['matiere_id', 'jour_semaine', 'heure_debut', 'heure_fin']);
            if ($aPrevenir) {
                $cours->modifie_le = now();
                $cours->changement = "Avant : {$avant}";
            }

            $cours->save();

            if ($aPrevenir) {
                $classe = $cours->classe()->firstOrFail();
                $cours->load('matiere');
                $this->prevenir->parentsDeLaClasse($classe, 'cours_modifie',
                    fn () => __('Emploi du temps de la :classe modifié', ['classe' => $classe->nom]),
                    fn () => __('Maintenant : :maintenant. Avant : :avant.', ['maintenant' => $this->dansLaLangue($cours), 'avant' => $this->dansLaLangue($ancien)]));
            }

            return $cours;
        });
    }

    /** Le cours part à la corbeille : les appels déjà faits (lot 3) gardent leur cours. */
    public function supprimer(Cours $cours): void
    {
        $this->verifierAnneeOuverte($cours->classe);
        $cours->delete();
    }

    /**
     * « Lundi : tout supprimer » pour une classe (décision 073) : tous ses
     * cours de ce jour partent à la corbeille d'un coup.
     *
     * @return int le nombre de cours retirés
     */
    public function viderJournee(Classe $classe, int $jour): int
    {
        $this->verifierAnneeOuverte($classe);

        return DB::transaction(function () use ($classe, $jour) {
            $this->pauses->verrouillerEcole();
            $cours = Cours::where('classe_id', $classe->id)->where('jour_semaine', $jour)->lockForUpdate()->get();
            $cours->each(fn (Cours $c) => $c->delete());

            return $cours->count();
        });
    }

    private function verifier(Matiere $matiere, int $jour, string $debut, string $fin, ?int $saufCours = null): void
    {
        // Même verrou que les pauses : une pause et un cours ne se posent pas
        // au même moment sans se voir.
        $this->pauses->verrouillerEcole();
        $classe = Classe::whereKey($matiere->classe_id)->lockForUpdate()->firstOrFail();
        $this->verifierAnneeOuverte($classe);

        $pause = Pause::quiCroisent($jour, $debut, $fin)->first();
        if ($pause !== null) {
            throw new ConflictHttpException(__('C\'est la pause « :libelle » (:creneau) : aucun cours à ce moment.', ['libelle' => $pause->libelle, 'creneau' => $pause->creneau()]));
        }

        $occupe = $this->conflits->pourLaClasse($classe->id, $jour, $debut, $fin, $saufCours);
        if ($occupe !== null) {
            throw new ConflictHttpException(__('La :nom a déjà cours à ce moment : :nom2, :creneau.', ['nom' => $classe->nom, 'nom2' => $occupe->matiere->nom, 'creneau' => $occupe->creneau()]));
        }

        $enseignant = $this->conflits->enseignantDe($matiere);
        if ($enseignant === null) {
            return; // Matière sans enseignant pour l'instant : seule la classe compte.
        }

        Professeur::whereKey($enseignant->id)->lockForUpdate()->first();
        $ailleurs = $this->conflits->pourLEnseignant($enseignant, $classe->annee_scolaire_id, $jour, $debut, $fin, $saufCours);
        if ($ailleurs !== null) {
            throw new ConflictHttpException(__(':nom_affiche a déjà cours à ce moment : :nom en :nom2, :creneau.', ['nom_affiche' => $enseignant->nomAffiche(), 'nom' => $ailleurs->matiere->nom, 'nom2' => $ailleurs->classe->nom, 'creneau' => $ailleurs->creneau()]));
        }
    }

    private function verifierAnneeOuverte(Classe $classe): void
    {
        $annee = $classe->annee;

        if (! $annee->estModifiable()) {
            throw new ConflictHttpException(__('L\'année :libelle est archivée : son emploi du temps ne change plus.', ['libelle' => $annee->libelle]));
        }
    }

    /** « Mathématiques, lundi 07:30 – 09:30 » (état d'avant la modification). */
    /** Comme description(), avec le jour dans la langue de la personne prévenue. */
    private function dansLaLangue(Cours $cours): string
    {
        return "{$cours->matiere->nom}, ".__(Cours::JOURS[$cours->jour_semaine])." {$cours->heure_debut} – {$cours->heure_fin}";
    }

    private function description(Cours $cours): string
    {
        return "{$cours->matiere->nom}, {$cours->creneau()}";
    }
}
