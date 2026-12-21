<?php

namespace App\Domaines\Enseignants\Actions;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Enseignants\Modeles\Professeur;
use App\Domaines\Enseignants\Modeles\ProfesseurMatiere;
use App\Domaines\Structure\Modeles\Matiere;
use App\Domaines\VieScolaire\ConflitsHoraires;
use App\Domaines\VieScolaire\Modeles\Cours;
use App\Socle\Temps\HeureLocale;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

/**
 * Qui assure quelle matière (audit § 4.2 « professeur_matieres », décision 016).
 *
 * - Une matière d'une classe a un seul enseignant à la fois.
 * - Confier une matière déjà assurée par un autre enseignant demande une
 *   confirmation (« remplacer ») : l'ancienne affectation se termine
 *   aujourd'hui, la nouvelle commence aujourd'hui ; l'historique reste.
 * - Rien ne change dans une année archivée, ni pour un enseignant désactivé.
 * - L'enseignant ne doit pas avoir deux cours au même moment : les cours de
 *   la matière sont comparés à son emploi du temps (étape 1d, décision 069).
 */
class AffecterMatieres
{
    public function __construct(private readonly ConflitsHoraires $conflits) {}

    public function affecter(Professeur $professeur, Matiere $matiere, bool $remplacer, ?Utilisateur $auteur = null): ProfesseurMatiere
    {
        if (! $professeur->estActif()) {
            throw new ConflictHttpException(__('Cet enseignant est désactivé : réactivez-le avant de lui confier une matière.'));
        }

        $this->verifierAnneeOuverte($matiere);

        try {
            return DB::transaction(function () use ($professeur, $matiere, $remplacer, $auteur) {
                $actuelle = ProfesseurMatiere::where('matiere_id', $matiere->id)->whereNull('date_fin')
                    ->with('professeur.compte')->lockForUpdate()->first();

                if ($actuelle?->professeur_id === $professeur->id) {
                    return $actuelle;
                }

                $this->verifierEmploiDuTemps($professeur, $matiere);

                if ($actuelle !== null) {
                    if (! $remplacer) {
                        throw new ConflictHttpException(__(':libelle est déjà assurée par :nom_affiche. Confirmez le remplacement.', ['libelle' => $this->libelle($matiere), 'nom_affiche' => $actuelle->professeur->nomAffiche()]));
                    }

                    $actuelle->update(['date_fin' => HeureLocale::aujourdhui()]);
                }

                return ProfesseurMatiere::create([
                    'professeur_id' => $professeur->id,
                    'matiere_id' => $matiere->id,
                    'date_debut' => HeureLocale::aujourdhui(),
                    'attribue_par' => $auteur?->id,
                ]);
            });
        } catch (UniqueConstraintViolationException) {
            // Deux confirmations au même instant : la seconde est refusée.
            throw new ConflictHttpException(__(':libelle vient d\'être confiée à un autre enseignant. Rechargez la page.', ['libelle' => $this->libelle($matiere)]));
        }
    }

    /** La matière n'est plus assurée par cet enseignant à partir d'aujourd'hui. */
    public function retirer(Professeur $professeur, Matiere $matiere): void
    {
        $this->verifierAnneeOuverte($matiere);

        $nombre = ProfesseurMatiere::where('professeur_id', $professeur->id)->where('matiere_id', $matiere->id)
            ->whereNull('date_fin')->update(['date_fin' => HeureLocale::aujourdhui()]);

        if ($nombre === 0) {
            throw new ConflictHttpException(__('Cet enseignant n\'assure pas cette matière.'));
        }
    }

    /** Refuse si un cours de la matière tombe pendant un autre cours de l'enseignant. */
    private function verifierEmploiDuTemps(Professeur $professeur, Matiere $matiere): void
    {
        Professeur::whereKey($professeur->id)->lockForUpdate()->first();

        foreach (Cours::where('matiere_id', $matiere->id)->orderBy('jour_semaine')->orderBy('heure_debut')->get() as $cours) {
            $ailleurs = $this->conflits->pourLEnseignant($professeur, $matiere->classe->annee_scolaire_id,
                $cours->jour_semaine, $cours->heure_debut, $cours->heure_fin, saufMatiere: $matiere->id);

            if ($ailleurs !== null) {
                throw new ConflictHttpException(__(':nom_affiche a déjà cours :creneau (:nom en :nom2), au même moment que :libelle. Changez d\'abord l\'emploi du temps.', ['nom_affiche' => $professeur->nomAffiche(), 'creneau' => $ailleurs->creneau(), 'nom' => $ailleurs->matiere->nom, 'nom2' => $ailleurs->classe->nom, 'libelle' => $this->libelle($matiere)]));
            }
        }
    }

    private function verifierAnneeOuverte(Matiere $matiere): void
    {
        $annee = $matiere->classe->annee;

        if (! $annee->estModifiable()) {
            throw new ConflictHttpException(__('L\'année :libelle est archivée : ses enseignants ne changent plus.', ['libelle' => $annee->libelle]));
        }
    }

    private function libelle(Matiere $matiere): string
    {
        return "{$matiere->nom} ({$matiere->classe->nom})";
    }
}
