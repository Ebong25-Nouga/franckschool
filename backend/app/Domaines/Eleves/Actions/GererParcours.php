<?php

namespace App\Domaines\Eleves\Actions;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Eleves\Modeles\ChangementClasse;
use App\Domaines\Eleves\Modeles\Eleve;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Domaines\Structure\Modeles\Classe;
use App\Socle\Temps\HeureLocale;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

/**
 * Ce qui arrive à un élève pendant l'année (audit § 3.4, décision 072) :
 * changement de classe, départ (transfert, abandon, exclusion), retour
 * après un départ saisi par erreur, décisions de fin d'année, et
 * suppression d'une fiche créée par erreur.
 *
 * Règles communes : l'année est modifiable ; une fois l'élève réinscrit
 * pour l'année suivante, on ne touche plus à l'année d'avant ; chaque
 * opération verrouille l'inscription (deux clics en même temps ne font
 * qu'une opération).
 */
class GererParcours
{
    public function __construct(private PlacesDansLaClasse $places) {}

    /** @param  array{classe_id: int, date_effet?: string|null, motif: string}  $donnees */
    public function changerDeClasse(Inscription $inscription, array $donnees, ?Utilisateur $auteur): Inscription
    {
        return DB::transaction(function () use ($inscription, $donnees, $auteur) {
            $inscription = $this->verrouiller($inscription);
            $nom = $inscription->eleve->nomComplet();

            $this->verifierEnCours($inscription, 'changer de classe');

            if ($inscription->decision_fin_annee !== null) {
                throw new ConflictHttpException(__('La décision de fin d\'année de :nom est déjà prise : on ne change plus sa classe.', ['nom' => $nom]));
            }

            if ((int) $donnees['classe_id'] === $inscription->classe_id) {
                throw ValidationException::withMessages(['classe_id' => __(':nom est déjà en :nom2.', ['nom' => $nom, 'nom2' => $inscription->classe->nom])]);
            }

            $date = $donnees['date_effet'] ?? HeureLocale::aujourdhui();
            $this->verifierDate($inscription, $date, 'date_effet');
            $nouvelle = $this->places->reserver((int) $donnees['classe_id'], $inscription->annee);

            $changement = new ChangementClasse([
                'annee_scolaire_id' => $inscription->annee_scolaire_id,
                'inscription_id' => $inscription->id,
                'ancienne_classe_id' => $inscription->classe_id,
                'nouvelle_classe_id' => $nouvelle->id,
                'date_effet' => $date,
                'motif' => $donnees['motif'],
            ]);
            $changement->effectue_par = $auteur?->id;
            $changement->save();

            $inscription->classe_id = $nouvelle->id;
            $inscription->save();

            return $this->recharger($inscription);
        });
    }

    /** @param  array{type: string, date_sortie?: string|null, motif_sortie: string}  $donnees */
    public function enregistrerDepart(Inscription $inscription, array $donnees, ?Utilisateur $auteur): Inscription
    {
        return DB::transaction(function () use ($inscription, $donnees, $auteur) {
            $inscription = $this->verrouiller($inscription);

            $this->verifierEnCours($inscription, 'enregistrer son départ');

            if ($inscription->decision_fin_annee !== null) {
                throw new ConflictHttpException(__('La décision de fin d\'année de :nom_complet est déjà prise : pour un départ pendant les vacances, ne le réinscrivez simplement pas.', ['nom_complet' => $inscription->eleve->nomComplet()]));
            }

            $date = $donnees['date_sortie'] ?? HeureLocale::aujourdhui();
            $this->verifierDate($inscription, $date, 'date_sortie');

            $inscription->statut = $donnees['type'];
            $inscription->date_sortie = Carbon::parse($date);
            $inscription->motif_sortie = $donnees['motif_sortie'];
            $inscription->sortie_par = $auteur?->id;
            $inscription->save();

            $inscription->eleve->statut = Inscription::DEPARTS[$donnees['type']];
            $inscription->eleve->save();

            return $this->recharger($inscription);
        });
    }

    /** Départ saisi par erreur : l'élève reprend sa place, s'il en reste une. */
    public function annulerDepart(Inscription $inscription): Inscription
    {
        return DB::transaction(function () use ($inscription) {
            $inscription = $this->verrouiller($inscription);

            if (! array_key_exists($inscription->statut, Inscription::DEPARTS)) {
                throw new ConflictHttpException(__(':nom_complet n\'a pas de départ enregistré pour :libelle.', ['nom_complet' => $inscription->eleve->nomComplet(), 'libelle' => $inscription->annee->libelle]));
            }

            $this->verifierAnneeModifiable($inscription->annee);
            $this->verifierPasEncoreReinscrit($inscription);
            $this->places->reserver($inscription->classe_id, $inscription->annee);

            $inscription->statut = 'active';
            $inscription->date_sortie = null;
            $inscription->motif_sortie = null;
            $inscription->sortie_par = null;
            $inscription->save();

            $inscription->eleve->statut = 'actif';
            $inscription->eleve->save();

            return $this->recharger($inscription);
        });
    }

    /**
     * Décisions du conseil de classe pour les élèves encore dans la classe.
     * Une décision vide (null) efface celle qui avait été saisie.
     *
     * @param  list<array{inscription_id: int, decision: string|null}>  $decisions
     * @return list<Inscription>
     */
    public function deciderFinAnnee(Classe $classe, array $decisions): array
    {
        $annee = $classe->annee;

        if ($annee->statut !== 'active') {
            throw new ConflictHttpException(__('Les décisions de fin d\'année se prennent pendant l\'année en cours : :libelle n\'est pas l\'année en cours.', ['libelle' => $annee->libelle]));
        }

        return DB::transaction(function () use ($classe, $decisions) {
            $inscriptions = Inscription::where('classe_id', $classe->id)
                ->whereIn('id', array_column($decisions, 'inscription_id'))
                ->with('eleve', 'annee')
                ->lockForUpdate()
                ->get()
                ->keyBy('id');

            $erreurs = [];

            foreach ($decisions as $rang => $ligne) {
                $inscription = $inscriptions->get($ligne['inscription_id']);
                $champ = "decisions.{$rang}.inscription_id";

                if ($inscription === null) {
                    $erreurs[$champ] = "Cet élève n'est pas inscrit dans la {$classe->nom}.";
                } elseif ($inscription->statut !== 'active') {
                    $erreurs[$champ] = "{$inscription->eleve->nomComplet()} n'est plus dans la classe (".Inscription::LIBELLES_STATUT[$inscription->statut].') : pas de décision.';
                } elseif ($inscription->decision_fin_annee !== $ligne['decision'] && ($suivante = $this->inscriptionSuivante($inscription)) !== null) {
                    $erreurs[$champ] = "{$inscription->eleve->nomComplet()} est déjà réinscrit(e) pour {$suivante->getAttribute('libelle_annee')} : on ne change plus sa décision.";
                }
            }

            if ($erreurs !== []) {
                throw ValidationException::withMessages($erreurs);
            }

            return collect($decisions)->map(function (array $ligne) use ($inscriptions) {
                $inscription = $inscriptions->get($ligne['inscription_id']);
                $inscription->decision_fin_annee = $ligne['decision'];
                $inscription->save();

                return $this->recharger($inscription);
            })->all();
        });
    }

    /**
     * Fiche créée par erreur (doublon, mauvais élève) : elle part à la
     * corbeille avec son motif. Un élève encore inscrit doit d'abord avoir
     * son départ enregistré.
     */
    public function supprimerFiche(Eleve $eleve, string $motif, ?Utilisateur $auteur): void
    {
        DB::transaction(function () use ($eleve, $motif, $auteur) {
            $eleve = Eleve::lockForUpdate()->findOrFail($eleve->id);
            $enCours = Inscription::where('eleve_id', $eleve->id)->enCours()->with('classe', 'annee')->first();

            if ($enCours !== null) {
                throw new ConflictHttpException(
                    __(':nom_complet est inscrit(e) en :nom pour :libelle : enregistrez d\'abord son départ, puis supprimez la fiche.', ['nom_complet' => $eleve->nomComplet(), 'nom' => $enCours->classe->nom, 'libelle' => $enCours->annee->libelle])
                );
            }

            $eleve->motif_suppression = $motif;
            $eleve->supprime_par = $auteur?->id;
            $eleve->save();
            $eleve->delete();
        });
    }

    private function verrouiller(Inscription $inscription): Inscription
    {
        return Inscription::lockForUpdate()->with('eleve', 'classe', 'annee')->findOrFail($inscription->id);
    }

    private function recharger(Inscription $inscription): Inscription
    {
        return $inscription->fresh(['eleve', 'classe', 'annee', 'auteur', 'changements.ancienneClasse', 'changements.nouvelleClasse']);
    }

    private function verifierEnCours(Inscription $inscription, string $action): void
    {
        $this->verifierAnneeModifiable($inscription->annee);

        if (! $inscription->estEnCours()) {
            $etat = Inscription::LIBELLES_STATUT[$inscription->statut];
            $depuis = $inscription->date_sortie === null ? '' : ' depuis le '.$inscription->date_sortie->format('d/m/Y');

            throw new ConflictHttpException(__(':nom_complet n\'est plus en classe pour :libelle (:etat:depuis) : on ne peut plus :action.', ['nom_complet' => $inscription->eleve->nomComplet(), 'libelle' => $inscription->annee->libelle, 'etat' => $etat, 'depuis' => $depuis, 'action' => $action]));
        }

        $this->verifierPasEncoreReinscrit($inscription);
    }

    private function verifierAnneeModifiable(AnneeScolaire $annee): void
    {
        if (! $annee->estModifiable()) {
            throw new ConflictHttpException(__('L\'année :libelle est archivée : on n\'y change plus rien.', ['libelle' => $annee->libelle]));
        }
    }

    private function verifierPasEncoreReinscrit(Inscription $inscription): void
    {
        $suivante = $this->inscriptionSuivante($inscription);

        if ($suivante !== null) {
            throw new ConflictHttpException(__(':nom_complet est déjà réinscrit(e) pour :get_attribute : on ne change plus :libelle.', ['nom_complet' => $inscription->eleve->nomComplet(), 'get_attribute' => $suivante->getAttribute('libelle_annee'), 'libelle' => $inscription->annee->libelle]));
        }
    }

    /** L'inscription de l'élève pour une année plus récente, s'il y en a une. */
    private function inscriptionSuivante(Inscription $inscription): ?Inscription
    {
        return Inscription::where('eleve_id', $inscription->eleve_id)
            ->join('annees_scolaires', 'annees_scolaires.id', '=', 'inscriptions.annee_scolaire_id')
            ->where('annees_scolaires.date_debut', '>', $inscription->annee->date_debut->format('Y-m-d'))
            ->select('inscriptions.*', 'annees_scolaires.libelle as libelle_annee')
            ->first();
    }

    /** Ni avant l'inscription, ni avant le dernier changement de classe. */
    private function verifierDate(Inscription $inscription, string $date, string $champ): void
    {
        if ($date < $inscription->date_inscription->format('Y-m-d')) {
            throw ValidationException::withMessages([$champ => __('Cette date est avant son inscription (:valeur).', ['valeur' => $inscription->date_inscription->format('d/m/Y')])]);
        }

        $dernier = $inscription->changements()->reorder()->orderByDesc('date_effet')->first();

        if ($dernier !== null && $date < $dernier->date_effet->format('Y-m-d')) {
            throw ValidationException::withMessages([$champ => __('Cette date est avant son dernier changement de classe (:valeur).', ['valeur' => $dernier->date_effet->format('d/m/Y')])]);
        }
    }
}
