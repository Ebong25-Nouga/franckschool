<?php

namespace App\Socle\Fichiers;

use App\Domaines\Acces\Modeles\Utilisateur;

/**
 * Un document privé d'une école : bulletin, reçu, justificatif, photo…
 * (audit BD § 3.7, audit technique R7).
 *
 * Chaque futur modèle de document remplit ce contrat ; il n'est téléchargé
 * que par TelechargementControle, jamais par une adresse directe.
 */
interface DocumentPrive
{
    /** École propriétaire du document. */
    public function etablissementId(): int;

    /** Chemin du fichier sur le disque privé, rangé par RangementFichiers. */
    public function cheminFichier(): string;

    /** Nom proposé au téléchargement, par exemple « Bulletin T1 - Abena.pdf ». */
    public function nomTelechargement(): string;

    /**
     * Règle propre au document : qui a le droit de le voir. Exemple pour un
     * bulletin : la permission « bulletins », ou être parent de cet élève.
     * Le compte, l'école et le chemin sont déjà vérifiés avant cet appel.
     */
    public function peutEtreTelechargePar(Utilisateur $utilisateur): bool;
}
