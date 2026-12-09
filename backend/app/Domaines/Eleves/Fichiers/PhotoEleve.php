<?php

namespace App\Domaines\Eleves\Fichiers;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Eleves\Modeles\Eleve;
use App\Socle\Fichiers\DocumentPrive;
use LogicException;

/**
 * Photo d'un élève vue comme un document privé (décision 074).
 *
 * Qui peut la voir : le personnel qui a le droit « eleves » dans l'école,
 * ou un parent de CET élève dont le lien ouvre l'accès à l'espace parent.
 * Le compte et l'école sont déjà vérifiés par TelechargementControle.
 */
final class PhotoEleve implements DocumentPrive
{
    public const CATEGORIE = 'photos_eleves';

    public function __construct(private readonly Eleve $eleve)
    {
        if ($eleve->photo_chemin === null) {
            throw new LogicException('Cet élève n\'a pas de photo.');
        }
    }

    public function etablissementId(): int
    {
        return $this->eleve->etablissement_id;
    }

    public function cheminFichier(): string
    {
        return (string) $this->eleve->photo_chemin;
    }

    public function nomTelechargement(): string
    {
        $extension = pathinfo($this->cheminFichier(), PATHINFO_EXTENSION);

        return "Photo - {$this->eleve->nomComplet()}.{$extension}";
    }

    public function peutEtreTelechargePar(Utilisateur $utilisateur): bool
    {
        if ($utilisateur->aLaPermission('eleves', $this->etablissementId())) {
            return true;
        }

        return $this->eleve->tuteurs()
            ->where('tuteurs.utilisateur_id', $utilisateur->id)
            ->wherePivot('acces_espace_parent', true)
            ->exists();
    }
}
