<?php

namespace App\Domaines\Eleves\Actions;

use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Domaines\Structure\Modeles\Classe;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

/**
 * La classe choisie, verrouillée, avec encore une place (décisions 071 et
 * 072). Sert à l'inscription, au changement de classe et au retour d'un
 * élève : deux secrétaires ne peuvent pas prendre la dernière place en
 * même temps. À appeler dans une transaction.
 */
class PlacesDansLaClasse
{
    public function reserver(int $classeId, AnneeScolaire $annee, string $champ = 'classe_id'): Classe
    {
        $classe = Classe::where('annee_scolaire_id', $annee->id)->lockForUpdate()->find($classeId)
            ?? throw ValidationException::withMessages([$champ => __('Cette classe n\'existe pas en :libelle.', ['libelle' => $annee->libelle])]);

        $effectif = $classe->effectif();

        if ($effectif >= $classe->capacite) {
            throw new ConflictHttpException(__('La :nom est pleine : :effectif élèves pour :capacite places. Choisissez une autre classe ou augmentez sa capacité.', ['nom' => $classe->nom, 'effectif' => $effectif, 'capacite' => $classe->capacite]));
        }

        return $classe;
    }
}
