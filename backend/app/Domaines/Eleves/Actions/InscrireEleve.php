<?php

namespace App\Domaines\Eleves\Actions;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Eleves\Modeles\Eleve;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Socle\Temps\HeureLocale;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

/**
 * Inscrit un élève dans une classe pour une année (audit § 4.3, décision 071).
 *
 * - Un nouvel élève est créé avec ses parents (EnregistrerEleve) ; un élève
 *   déjà connu (réinscription) est donné par son identifiant.
 * - Une seule inscription par élève et par année (vérifiée ici, garantie
 *   par la base).
 * - La classe est de l'année choisie et elle a encore de la place : les
 *   inscriptions d'une même classe passent l'une après l'autre (verrou).
 * - Nouveau, ancien ou redoublant se déduit de l'historique de l'élève.
 * - Une année archivée ne reçoit plus d'inscriptions ; un élève exclu non plus.
 */
class InscrireEleve
{
    public function __construct(private EnregistrerEleve $enregistrerEleve, private PlacesDansLaClasse $places) {}

    /**
     * @param  array<string, mixed>  $donnees  annee_scolaire_id, classe_id, eleve_id ou eleve{…}, statut_eleve?, date_inscription?
     * @return array{0: Inscription, 1: list<int>} l'inscription et les parents repris
     */
    public function executer(array $donnees, ?Utilisateur $auteur): array
    {
        $annee = AnneeScolaire::find($donnees['annee_scolaire_id'])
            ?? throw ValidationException::withMessages(['annee_scolaire_id' => __('Année scolaire introuvable.')]);

        if (! $annee->estModifiable()) {
            throw new ConflictHttpException(__('L\'année :libelle est archivée : on n\'y inscrit plus d\'élèves.', ['libelle' => $annee->libelle]));
        }

        try {
            return DB::transaction(function () use ($donnees, $annee, $auteur) {
                $classe = $this->places->reserver($donnees['classe_id'], $annee);
                [$eleve, $repris] = $this->eleve($donnees);

                $this->verifierQuIlNEstPasDejaInscrit($eleve, $annee);

                $inscription = new Inscription([
                    'eleve_id' => $eleve->id,
                    'annee_scolaire_id' => $annee->id,
                    'classe_id' => $classe->id,
                    'statut_eleve' => $this->statutEleve($eleve, $annee, $donnees['statut_eleve'] ?? null),
                    'statut' => 'active',
                    'date_inscription' => $donnees['date_inscription'] ?? HeureLocale::aujourdhui(),
                ]);
                $inscription->inscrit_par = $auteur?->id;
                $inscription->save();

                // Un ancien élève ou un élève transféré qui revient redevient actif.
                if ($eleve->statut !== 'actif') {
                    $eleve->statut = 'actif';
                    $eleve->save();
                }

                return [$inscription->load('eleve', 'classe', 'annee', 'auteur'), $repris];
            });
        } catch (UniqueConstraintViolationException $erreur) {
            // Deux inscriptions envoyées en même temps : la base n'en garde qu'une.
            if (str_contains($erreur->getMessage(), 'uq_inscriptions_eleve_annee')) {
                throw new ConflictHttpException(__('Cet élève est déjà inscrit pour :libelle. Une seule inscription par année.', ['libelle' => $annee->libelle]));
            }

            throw $erreur;
        }
    }

    /**
     * @param  array<string, mixed>  $donnees
     * @return array{0: Eleve, 1: list<int>}
     */
    private function eleve(array $donnees): array
    {
        if (isset($donnees['eleve_id'])) {
            $eleve = Eleve::lockForUpdate()->find($donnees['eleve_id'])
                ?? throw ValidationException::withMessages(['eleve_id' => __('Cet élève n\'existe pas dans votre école.')]);

            if (! $eleve->peutEtreInscrit()) {
                throw new ConflictHttpException(__(':nom_complet a été exclu(e) de l\'école : il ne peut pas être réinscrit.', ['nom_complet' => $eleve->nomComplet()]));
            }

            return [$eleve, []];
        }

        try {
            return $this->enregistrerEleve->creer($donnees['eleve']);
        } catch (ValidationException $erreur) {
            // Les erreurs de la fiche s'affichent sous les champs « eleve.… » du formulaire.
            throw ValidationException::withMessages(collect($erreur->errors())->mapWithKeys(fn ($messages, $champ) => ["eleve.{$champ}" => $messages])->all());
        }
    }

    private function verifierQuIlNEstPasDejaInscrit(Eleve $eleve, AnneeScolaire $annee): void
    {
        $existante = Inscription::with('classe')->where('eleve_id', $eleve->id)->where('annee_scolaire_id', $annee->id)->first();

        if ($existante !== null) {
            throw new ConflictHttpException(
                __(':nom_complet est déjà inscrit(e) pour :libelle en :nom. Une seule inscription par année : pour changer de classe, passez par sa fiche.', ['nom_complet' => $eleve->nomComplet(), 'libelle' => $annee->libelle, 'nom' => $existante->classe->nom])
            );
        }
    }

    /**
     * Nouveau s'il n'a jamais été inscrit avant cette année ; sinon ancien,
     * ou redoublant si l'année précédente s'est terminée par « redouble ».
     * La secrétaire peut corriger ancien ↔ redoublant, pas inventer un passé.
     */
    private function statutEleve(Eleve $eleve, AnneeScolaire $annee, ?string $demande): string
    {
        $precedente = Inscription::where('eleve_id', $eleve->id)
            ->join('annees_scolaires', 'annees_scolaires.id', '=', 'inscriptions.annee_scolaire_id')
            ->where('annees_scolaires.date_debut', '<', $annee->date_debut->format('Y-m-d'))
            ->orderByDesc('annees_scolaires.date_debut')
            ->select('inscriptions.*', 'annees_scolaires.libelle as libelle_annee')
            ->first();

        if ($precedente === null) {
            if ($demande !== null && $demande !== 'nouveau') {
                throw ValidationException::withMessages(['statut_eleve' => __(':nom_complet n\'a jamais été inscrit(e) dans l\'école avant :libelle : c\'est un nouvel élève.', ['nom_complet' => $eleve->nomComplet(), 'libelle' => $annee->libelle])]);
            }

            return 'nouveau';
        }

        // Exclu à la fin de l'année précédente : on ne le reprend pas (décision 072).
        if ($precedente->decision_fin_annee === 'exclu') {
            throw new ConflictHttpException(__(':nom_complet a été exclu(e) à la fin de :get_attribute : il ne peut pas être réinscrit.', ['nom_complet' => $eleve->nomComplet(), 'get_attribute' => $precedente->getAttribute('libelle_annee')]));
        }

        if ($demande === 'nouveau') {
            throw ValidationException::withMessages(['statut_eleve' => __(':nom_complet était déjà inscrit(e) en :get_attribute : ancien élève ou redoublant.', ['nom_complet' => $eleve->nomComplet(), 'get_attribute' => $precedente->getAttribute('libelle_annee')])]);
        }

        return $demande ?? ($precedente->decision_fin_annee === 'redouble' ? 'redoublant' : 'ancien');
    }
}
