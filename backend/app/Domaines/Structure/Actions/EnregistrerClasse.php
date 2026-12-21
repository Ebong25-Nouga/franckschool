<?php

namespace App\Domaines\Structure\Actions;

use App\Domaines\Enseignants\Modeles\Professeur;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Domaines\Notifications\Actions\PrevenirEcole;
use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Domaines\Structure\Modeles\Classe;
use App\Domaines\Structure\Modeles\Niveau;
use App\Domaines\Structure\Modeles\Serie;
use App\Socle\Ecole\EcoleCourante;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

/**
 * Crée ou modifie une classe de l'école courante (décisions 066 et 067).
 *
 * - L'année doit être active ou en préparation ; une classe ne change pas d'année.
 * - Le niveau et la série viennent de la liste de la plateforme, pour la
 *   section et l'enseignement de l'école ; la série va avec le niveau
 *   (« 1ère » + « D », « Lower Sixth » + « Science »).
 * - Pas deux classes du même nom dans la même année.
 */
class EnregistrerClasse
{
    public function __construct(private EcoleCourante $ecole, private PrevenirEcole $prevenir) {}

    /** @param  array{annee_scolaire_id?: int, niveau_id?: int, serie_id?: int|null, nom?: string, salle?: string|null, capacite?: int}  $donnees */
    public function executer(array $donnees, ?Classe $classe = null): Classe
    {
        $annee = $classe?->annee ?? AnneeScolaire::find($donnees['annee_scolaire_id'] ?? null)
            ?? throw ValidationException::withMessages(['annee_scolaire_id' => __('Année scolaire introuvable.')]);

        if (! $annee->estModifiable()) {
            throw new ConflictHttpException(__('L\'année :libelle est archivée : ses classes ne changent plus.', ['libelle' => $annee->libelle]));
        }

        $niveau = $this->niveau($donnees, $classe);
        $this->verifierSerie($donnees, $classe, $niveau);
        $principal = $this->professeurPrincipal($donnees, $classe);

        if (array_key_exists('nom', $donnees)) {
            $donnees['nom'] = trim(preg_replace('/\s+/u', ' ', $donnees['nom']) ?? '');
        }

        if (array_key_exists('salle', $donnees)) {
            $donnees['salle'] = trim((string) $donnees['salle']) === '' ? null : trim((string) $donnees['salle']);
        }

        // Case « Prévenir les parents » (cochée par défaut) quand la salle change (décision 077).
        $prevenir = (bool) ($donnees['prevenir_parents'] ?? true);
        unset($donnees['annee_scolaire_id'], $donnees['prevenir_parents']);

        try {
            if ($classe === null) {
                return Classe::create([...$donnees, 'annee_scolaire_id' => $annee->id])->load('niveau', 'serie', 'professeurPrincipal.compte');
            }

            DB::transaction(function () use ($classe, $donnees, $prevenir) {
                // Même verrou que les inscriptions : l'effectif ne bouge pas pendant la vérification.
                Classe::whereKey($classe->id)->lockForUpdate()->value('id');
                $this->verifierCapacite($classe, $donnees['capacite'] ?? null);
                $ancienneSalle = $classe->salle;
                $classe->update($donnees);

                if ($prevenir && $classe->wasChanged('salle')) {
                    $v = ['classe' => $classe->nom, 'salle' => $classe->salle, 'avant' => $ancienneSalle];
                    $this->prevenir->parentsDeLaClasse($classe, 'salle_changee',
                        fn () => __('Nouvelle salle pour la :classe', $v),
                        fn () => match (true) {
                            $v['salle'] === null => __('Les cours de la :classe ont lieu maintenant dans une salle à préciser.', $v),
                            $v['avant'] !== null => __('Les cours de la :classe ont lieu maintenant en :salle (avant : :avant).', $v),
                            default => __('Les cours de la :classe ont lieu maintenant en :salle.', $v),
                        });
                }
            });

            return $classe->load('niveau', 'serie', 'professeurPrincipal.compte');
        } catch (UniqueConstraintViolationException $erreur) {
            // Le message contient aussi la requête SQL : on cherche le NOM de l'index.
            if ($principal !== null && str_contains($erreur->getMessage(), 'uq_classes_annee_pp_actif')) {
                $autre = Classe::where('annee_scolaire_id', $annee->id)->where('professeur_principal_id', $principal->id)->value('nom');
                throw ValidationException::withMessages(['professeur_principal_id' => __(':nom_affiche est déjà professeur principal de la :autre en :libelle.', ['nom_affiche' => $principal->nomAffiche(), 'autre' => $autre, 'libelle' => $annee->libelle])]);
            }

            throw ValidationException::withMessages(['nom' => __('La classe :nom existe déjà en :libelle.', ['nom' => $donnees['nom'], 'libelle' => $annee->libelle])]);
        }
    }

    /** La capacité ne descend pas sous le nombre d'élèves déjà inscrits. */
    private function verifierCapacite(Classe $classe, ?int $capacite): void
    {
        if ($capacite === null || $capacite >= $classe->capacite) {
            return;
        }

        $effectif = $classe->effectif();

        if ($capacite < $effectif) {
            throw new ConflictHttpException(__('La :nom a déjà :effectif élèves : sa capacité ne peut pas descendre à :capacite.', ['nom' => $classe->nom, 'effectif' => $effectif, 'capacite' => $capacite]));
        }
    }

    /**
     * Le professeur principal est un enseignant actif de l'école (un enseignant
     * désactivé depuis peut rester sur sa classe, mais pas être choisi).
     *
     * @param  array<string, mixed>  $donnees
     */
    private function professeurPrincipal(array $donnees, ?Classe $classe): ?Professeur
    {
        $id = array_key_exists('professeur_principal_id', $donnees) ? $donnees['professeur_principal_id'] : $classe?->professeur_principal_id;

        if ($id === null) {
            return null;
        }

        if ($classe !== null && $id === $classe->professeur_principal_id) {
            return $classe->professeurPrincipal;
        }

        $professeur = Professeur::with('compte')->find($id)
            ?? throw ValidationException::withMessages(['professeur_principal_id' => __('Cet enseignant n\'existe pas dans votre école.')]);

        if (! $professeur->estActif()) {
            throw ValidationException::withMessages(['professeur_principal_id' => __(':nom_affiche : enseignant désactivé. Choisissez un enseignant actif.', ['nom_affiche' => $professeur->nomAffiche()])]);
        }

        return $professeur;
    }

    /** @param  array<string, mixed>  $donnees */
    private function niveau(array $donnees, ?Classe $classe): Niveau
    {
        $id = $donnees['niveau_id'] ?? $classe?->niveau_id;

        // Une classe garde son niveau même s'il a été désactivé depuis.
        if ($classe !== null && $id === $classe->niveau_id) {
            return $classe->niveau;
        }

        $niveau = Niveau::pourLEcole($this->ecoleCourante())->where('actif', true)->find($id);

        return $niveau ?? throw ValidationException::withMessages(['niveau_id' => __('Ce niveau n\'est pas proposé à votre école.')]);
    }

    /** @param  array<string, mixed>  $donnees */
    private function verifierSerie(array $donnees, ?Classe $classe, Niveau $niveau): void
    {
        $id = array_key_exists('serie_id', $donnees) ? $donnees['serie_id'] : $classe?->serie_id;

        if ($id === null) {
            return;
        }

        $serie = ($classe !== null && $id === $classe->serie_id)
            ? $classe->serie
            : Serie::pourLEcole($this->ecoleCourante())->where('actif', true)->find($id);

        if ($serie === null) {
            throw ValidationException::withMessages(['serie_id' => __('Cette série n\'est pas proposée à votre école.')]);
        }

        if ($serie->sous_systeme !== $niveau->sous_systeme || $serie->enseignement !== $niveau->enseignement) {
            throw ValidationException::withMessages(['serie_id' => __('La série :libelle ne va pas avec le niveau :libelle2.', ['libelle' => $serie->libelle, 'libelle2' => $niveau->libelle])]);
        }
    }

    private function ecoleCourante(): Etablissement
    {
        return Etablissement::whereKey($this->ecole->id())->firstOrFail();
    }
}
