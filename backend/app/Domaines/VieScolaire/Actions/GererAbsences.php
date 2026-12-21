<?php

namespace App\Domaines\VieScolaire\Actions;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\Notifications\Actions\PrevenirEcole;
use App\Domaines\Structure\Modeles\Matiere;
use App\Domaines\VieScolaire\Modeles\AbsenceRetard;
use App\Socle\Temps\HeureLocale;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

/**
 * Côté secrétaire (droit « absences ») : saisir une absence ou un retard
 * oubliés par l'appel, et justifier une absence directement.
 *
 * Exemple : mardi, la maman de Luc vient au bureau avec un certificat
 * médical ; la secrétaire justifie l'absence de lundi (« Maladie »).
 */
class GererAbsences
{
    public function __construct(private PrevenirEcole $prevenir) {}

    /**
     * @param  array{inscription_id: int, type: string, date_absence: string, heure_debut?: string|null,
     *     heure_fin?: string|null, duree_minutes?: int|null, matiere_id?: int|null, motif?: string|null}  $donnees
     */
    public function saisir(array $donnees, Utilisateur $auteur): AbsenceRetard
    {
        $inscription = Inscription::with('classe.annee')->find($donnees['inscription_id']);

        if ($inscription === null || ! in_array($inscription->statut, Inscription::STATUTS_EN_COURS, true)) {
            throw ValidationException::withMessages(['inscription_id' => __('Cet élève n\'est pas inscrit cette année.')]);
        }

        $annee = $inscription->classe->annee;

        if (! $annee->estModifiable()) {
            throw new ConflictHttpException(__('L\'année :libelle est archivée : ses absences ne changent plus.', ['libelle' => $annee->libelle]));
        }

        $date = $donnees['date_absence'];

        if ($date > HeureLocale::aujourdhui()) {
            throw ValidationException::withMessages(['date_absence' => __('Une absence ne se note pas à l\'avance.')]);
        }

        if ($date < $annee->date_debut->toDateString()) {
            throw ValidationException::withMessages(['date_absence' => __('La date est avant le début de l\'année :libelle.', ['libelle' => $annee->libelle])]);
        }

        $matiereId = $donnees['matiere_id'] ?? null;

        if ($matiereId !== null && ! Matiere::where('id', $matiereId)->where('classe_id', $inscription->classe_id)->exists()) {
            throw ValidationException::withMessages(['matiere_id' => __('Cette matière n\'est pas celle de la classe de l\'élève.')]);
        }

        $doublon = AbsenceRetard::where('inscription_id', $inscription->id)->where('date_absence', $date)
            ->where('type', $donnees['type'])->where('matiere_id', $matiereId)
            ->when($matiereId === null, fn ($q) => $q->where('heure_debut', $donnees['heure_debut'] ?? null))
            ->exists();

        if ($doublon) {
            throw new ConflictHttpException(__('Cette absence est déjà notée pour cet élève, ce jour et cette matière.'));
        }

        $absence = new AbsenceRetard([
            'inscription_id' => $inscription->id, 'type' => $donnees['type'], 'date_absence' => $date,
            'heure_debut' => $donnees['heure_debut'] ?? null, 'heure_fin' => $donnees['heure_fin'] ?? null,
            'duree_minutes' => $donnees['duree_minutes'] ?? null, 'matiere_id' => $matiereId,
            'motif' => $donnees['motif'] ?? null, 'statut' => 'non_justifiee',
        ]);
        $absence->signale_par = $auteur->id;
        $absence->save();
        $this->prevenir->absence($absence);

        return $absence;
    }

    /**
     * La secrétaire justifie elle-même (le parent est venu, a appelé…).
     * Une justification envoyée par le parent et encore en attente se traite
     * plutôt par « accepter » ou « refuser » : on ne la court-circuite pas.
     */
    public function justifier(AbsenceRetard $absence, string $motif, Utilisateur $auteur): AbsenceRetard
    {
        return DB::transaction(function () use ($absence, $motif, $auteur) {
            $absence = AbsenceRetard::whereKey($absence->id)->lockForUpdate()->with('inscription.classe.annee')->firstOrFail();
            $annee = $absence->inscription->classe->annee;

            if (! $annee->estModifiable()) {
                throw new ConflictHttpException(__('L\'année :libelle est archivée : ses absences ne changent plus.', ['libelle' => $annee->libelle]));
            }

            if ($absence->statut === 'justifiee') {
                throw new ConflictHttpException(__('Cette absence est déjà justifiée.'));
            }

            if ($absence->statut === 'en_attente') {
                throw new ConflictHttpException(__('Un parent a envoyé une justification : acceptez-la ou refusez-la.'));
            }

            $absence->motif = $motif;
            $absence->statut = 'justifiee';
            $absence->traite_par = $auteur->id;
            $absence->save();

            return $absence;
        });
    }
}
