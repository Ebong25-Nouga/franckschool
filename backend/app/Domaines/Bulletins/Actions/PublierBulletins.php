<?php

namespace App\Domaines\Bulletins\Actions;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Bulletins\Calcul\CalculerMoyennes;
use App\Domaines\Bulletins\Modeles\Bulletin;
use App\Domaines\Structure\Modeles\Classe;
use App\Domaines\Structure\Modeles\PeriodeScolaire;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

/**
 * Publier les bulletins préparés d'une classe (lot 4c, étape 2).
 *
 * Exemple : la direction publie « 4e A, 1er trimestre ». Les chiffres sont
 * figés et les parents voient le bulletin. Si une note a changé depuis la
 * préparation, la publication est refusée : il faut préparer à nouveau.
 * Une nouvelle publication crée la version 2 ; la version 1 passe à « remplacé »
 * et reste consultable.
 */
final class PublierBulletins
{
    public function __construct(private readonly CalculerMoyennes $calcul) {}

    /** @return int nombre de bulletins publiés */
    public function executer(Classe $classe, PeriodeScolaire $trimestre, Utilisateur $auteur): int
    {
        PreparerBulletins::verifierTrimestre($classe, $trimestre);

        return DB::transaction(function () use ($classe, $trimestre, $auteur) {
            Classe::whereKey($classe->id)->lockForUpdate()->firstOrFail();
            $brouillons = Bulletin::where('classe_id', $classe->id)->where('periode_id', $trimestre->id)
                ->where('statut', Bulletin::BROUILLON)->lockForUpdate()->get();

            if ($brouillons->isEmpty()) {
                throw new ConflictHttpException(__('Préparez d\'abord les bulletins de cette classe pour ce trimestre.'));
            }

            $resultat = $this->calcul->pour($classe, $trimestre);
            $aJour = $resultat['manquants'] === []
                && count($resultat['eleves']) === $brouillons->count()
                && $brouillons->every(fn (Bulletin $b) => hash_equals($resultat['empreinte'], $b->empreinte_calcul));

            if (! $aJour) {
                throw new ConflictHttpException(__('Des notes ou des élèves ont changé depuis la préparation : préparez à nouveau les bulletins.'));
            }

            foreach ($brouillons as $brouillon) {
                $this->publier($brouillon, $auteur);
            }

            return $brouillons->count();
        });
    }

    private function publier(Bulletin $brouillon, Utilisateur $auteur): void
    {
        // L'ancienne version publiée d'abord : un seul bulletin publié à la fois.
        Bulletin::where('inscription_id', $brouillon->inscription_id)->where('periode_id', $brouillon->periode_id)
            ->where('statut', Bulletin::PUBLIE)
            ->update(['statut' => Bulletin::REMPLACE, 'remplace_par_id' => $brouillon->id]);

        $brouillon->forceFill(['statut' => Bulletin::PUBLIE, 'publie_par' => $auteur->id, 'publie_at' => now()])->save();
    }
}
