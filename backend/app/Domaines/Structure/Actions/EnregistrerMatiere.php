<?php

namespace App\Domaines\Structure\Actions;

use App\Domaines\Structure\Modeles\Classe;
use App\Domaines\Structure\Modeles\Matiere;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

/**
 * Crée ou modifie une matière d'une classe (décision 006). Le code est mis en
 * majuscules (« math » → « MATH ») et n'existe qu'une fois par classe.
 */
class EnregistrerMatiere
{
    /** @param  array{code?: string, nom?: string, coefficient?: int|float, groupe?: int|null, ordre_affichage?: int}  $donnees */
    public function executer(Classe $classe, array $donnees, ?Matiere $matiere = null): Matiere
    {
        if (! $classe->annee->estModifiable()) {
            throw new ConflictHttpException(__('L\'année :libelle est archivée : ses matières ne changent plus.', ['libelle' => $classe->annee->libelle]));
        }

        if (array_key_exists('code', $donnees)) {
            $donnees['code'] = mb_strtoupper(trim($donnees['code']));
        }

        if (array_key_exists('nom', $donnees)) {
            $donnees['nom'] = trim($donnees['nom']);
        }

        try {
            if ($matiere === null) {
                return Matiere::create([...$donnees, 'classe_id' => $classe->id]);
            }

            $matiere->update($donnees);

            return $matiere;
        } catch (UniqueConstraintViolationException) {
            throw ValidationException::withMessages(['code' => __('Le code :code existe déjà dans la :nom.', ['code' => $donnees['code'], 'nom' => $classe->nom])]);
        }
    }
}
