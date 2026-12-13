<?php

namespace App\Domaines\Bulletins\Fichiers;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Bulletins\Modeles\ModeleBulletin;
use App\Socle\Fichiers\DocumentPrive;

/**
 * Image de fond du bulletin validé, vue comme un document privé de l'école.
 * Qui peut la voir : le personnel qui a le droit « bulletins » dans l'école
 * (la secrétaire). Le compte et l'école sont vérifiés par TelechargementControle.
 */
final class FondBulletin implements DocumentPrive
{
    public function __construct(private readonly ModeleBulletin $modele) {}

    public function etablissementId(): int
    {
        return $this->modele->etablissement_id;
    }

    public function cheminFichier(): string
    {
        return $this->modele->fond_chemin;
    }

    public function nomTelechargement(): string
    {
        return "Bulletin - version {$this->modele->version}.png";
    }

    public function peutEtreTelechargePar(Utilisateur $utilisateur): bool
    {
        return $utilisateur->aLaPermission('bulletins', $this->etablissementId());
    }
}
