<?php

namespace App\Domaines\Eleves\Actions;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Eleves\Modeles\Eleve;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Domaines\Structure\Modeles\Classe;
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
    public function __construct(private EnregistrerEleve $enregistrerEleve) {}

    /**
     * @param  array<string, mixed>  $donnees  annee_scolaire_id, classe_id, eleve_id ou eleve{…}, statut_eleve?, date_inscription?
     * @return array{0: Inscription, 1: list<int>} l'inscription et les parents repris
     */
    public function executer(array $donnees, ?Utilisateur $auteur): array
    {
        $annee = AnneeScolaire::find($donnees['annee_scolaire_id'])
            ?? throw ValidationException::withMessages(['annee_scolaire_id' => 'Année scolaire introuvable.']);

        if (! $annee->estModifiable()) {
            throw new ConflictHttpException("L'année {$annee->libelle} est archivée : on n'y inscrit plus d'élèves.");
        }

        try {
            return DB::transaction(function () use ($donnees, $annee, $auteur) {
                $classe = $this->classeAvecDeLaPlace($donnees['classe_id'], $annee);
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
                throw new ConflictHttpException("Cet élève est déjà inscrit pour {$annee->libelle}. Une seule inscription par année.");
            }

            throw $erreur;
        }
    }

    private function classeAvecDeLaPlace(int $classeId, AnneeScolaire $annee): Classe
    {
        $classe = Classe::where('annee_scolaire_id', $annee->id)->lockForUpdate()->find($classeId)
            ?? throw ValidationException::withMessages(['classe_id' => "Cette classe n'existe pas en {$annee->libelle}."]);

        $effectif = $classe->effectif();

        if ($effectif >= $classe->capacite) {
            throw new ConflictHttpException("La {$classe->nom} est pleine : {$effectif} élèves pour {$classe->capacite} places. Choisissez une autre classe ou augmentez sa capacité.");
        }

        return $classe;
    }

    /**
     * @param  array<string, mixed>  $donnees
     * @return array{0: Eleve, 1: list<int>}
     */
    private function eleve(array $donnees): array
    {
        if (isset($donnees['eleve_id'])) {
            $eleve = Eleve::lockForUpdate()->find($donnees['eleve_id'])
                ?? throw ValidationException::withMessages(['eleve_id' => 'Cet élève n\'existe pas dans votre école.']);

            if (! $eleve->peutEtreInscrit()) {
                throw new ConflictHttpException("{$eleve->nomComplet()} a été exclu(e) de l'école : il ne peut pas être réinscrit.");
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
                "{$eleve->nomComplet()} est déjà inscrit(e) pour {$annee->libelle} en {$existante->classe->nom}. Une seule inscription par année : pour changer de classe, passez par sa fiche."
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
                throw ValidationException::withMessages(['statut_eleve' => "{$eleve->nomComplet()} n'a jamais été inscrit(e) dans l'école avant {$annee->libelle} : c'est un nouvel élève."]);
            }

            return 'nouveau';
        }

        if ($demande === 'nouveau') {
            throw ValidationException::withMessages(['statut_eleve' => "{$eleve->nomComplet()} était déjà inscrit(e) en {$precedente->getAttribute('libelle_annee')} : ancien élève ou redoublant."]);
        }

        return $demande ?? ($precedente->decision_fin_annee === 'redouble' ? 'redoublant' : 'ancien');
    }
}
