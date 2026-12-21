<?php

namespace App\Domaines\VieScolaire\Actions;

use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Domaines\VieScolaire\Modeles\Cours;
use App\Domaines\VieScolaire\Modeles\Pause;
use App\Socle\Ecole\EcoleCourante;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

/**
 * Pauses de l'école (décision 073) : la secrétaire qui a le droit « emplois »
 * les ajoute, les déplace ou les retire. Une pause vaut pour toutes les
 * classes : elle ne peut pas tomber sur un cours déjà placé (années en
 * préparation ou en cours) ni sur une autre pause. Tout passe sous verrou de
 * l'école, comme le placement d'un cours.
 */
class GererPauses
{
    private const LIBELLE_PAR_DEFAUT = 'Pause';

    private const COURS_CITES_MAX = 3;

    public function __construct(private readonly EcoleCourante $ecole) {}

    /**
     * La même pause sur plusieurs jours d'un coup (« tous les jours ») : tout
     * ou rien.
     *
     * @param  list<int>  $jours
     * @return list<Pause>
     */
    public function creer(array $jours, string $debut, string $fin, ?string $libelle): array
    {
        return DB::transaction(function () use ($jours, $debut, $fin, $libelle) {
            $this->verrouillerEcole();

            return collect($jours)->sort()->values()->map(function (int $jour) use ($debut, $fin, $libelle) {
                $this->verifier($jour, $debut, $fin);

                return Pause::create([
                    'jour_semaine' => $jour, 'heure_debut' => $debut, 'heure_fin' => $fin,
                    'libelle' => $libelle ?: self::LIBELLE_PAR_DEFAUT,
                ]);
            })->all();
        });
    }

    public function modifier(Pause $pause, int $jour, string $debut, string $fin, ?string $libelle): Pause
    {
        return DB::transaction(function () use ($pause, $jour, $debut, $fin, $libelle) {
            $this->verrouillerEcole();
            $this->verifier($jour, $debut, $fin, $pause->id);

            $pause->update([
                'jour_semaine' => $jour, 'heure_debut' => $debut, 'heure_fin' => $fin,
                'libelle' => $libelle ?: $pause->libelle,
            ]);

            return $pause->fresh();
        });
    }

    public function supprimer(Pause $pause): void
    {
        $pause->delete();
    }

    /** Toutes les écritures d'emploi du temps d'une école passent l'une après l'autre. */
    public function verrouillerEcole(): void
    {
        Etablissement::whereKey($this->ecole->id())->lockForUpdate()->first();
    }

    private function verifier(int $jour, string $debut, string $fin, ?int $saufPause = null): void
    {
        $autre = Pause::quiCroisent($jour, $debut, $fin)
            ->when($saufPause !== null, fn (Builder $r) => $r->whereKeyNot($saufPause))
            ->first();

        if ($autre !== null) {
            throw new ConflictHttpException(__('Il y a déjà une pause à ce moment : :libelle, :creneau.', ['libelle' => $autre->libelle, 'creneau' => $autre->creneau()]));
        }

        $cours = Cours::query()
            ->whereHas('classe', fn (Builder $c) => $c->whereHas('annee', fn (Builder $a) => $a->whereIn('statut', AnneeScolaire::STATUTS_MODIFIABLES)))
            ->whereHas('matiere')
            ->quiCroisent($jour, $debut, $fin)
            ->with(['classe', 'matiere'])
            ->orderBy('heure_debut')
            ->get();

        if ($cours->isNotEmpty()) {
            $liste = $cours->take(self::COURS_CITES_MAX)
                ->map(fn (Cours $c) => "{$c->classe->nom} {$c->matiere->nom} {$c->heure_debut} – {$c->heure_fin}")
                ->implode(', ');
            $reste = $cours->count() > self::COURS_CITES_MAX ? ' et '.($cours->count() - self::COURS_CITES_MAX).' autre(s)' : '';

            throw new ConflictHttpException(__('Des cours tombent pendant cette pause (:valeur :debut – :fin) : :liste:reste. Déplacez-les d\'abord.', ['valeur' => __(Cours::JOURS[$jour]), 'debut' => $debut, 'fin' => $fin, 'liste' => $liste, 'reste' => $reste]));
        }
    }
}
