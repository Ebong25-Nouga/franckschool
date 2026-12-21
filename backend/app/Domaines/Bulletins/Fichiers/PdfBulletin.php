<?php

namespace App\Domaines\Bulletins\Fichiers;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Bulletins\Modeles\Bulletin;
use App\Socle\Fichiers\DocumentPrive;

/**
 * PDF gardé d'un bulletin publié (lot 4c, étape 3), vu comme un document privé.
 * Qui peut le télécharger :
 *  - le personnel qui a le droit « bulletins » (aussi les anciennes versions) ;
 *  - le parent de l'élève, avec l'accès à l'espace parent, pour la version publiée.
 * Le compte et l'école sont vérifiés par TelechargementControle (sinon 404).
 */
final class PdfBulletin implements DocumentPrive
{
    /** @param  string  $langue  'fr' ou 'en' : quelle version figée on sert. */
    public function __construct(private readonly Bulletin $bulletin, private readonly string $langue = 'fr') {}

    public function etablissementId(): int
    {
        return $this->bulletin->etablissement_id;
    }

    public function cheminFichier(): string
    {
        $colonne = $this->langue === 'en' ? 'fichier_chemin_en' : 'fichier_chemin';

        return (string) $this->bulletin->{$colonne};
    }

    public function nomTelechargement(): string
    {
        return self::nom($this->bulletin);
    }

    public function peutEtreTelechargePar(Utilisateur $utilisateur): bool
    {
        if ($this->bulletin->statut === Bulletin::BROUILLON) {
            return false;
        }

        return $utilisateur->aLaPermission('bulletins', $this->etablissementId())
            || $this->bulletin->estVisibleParLeParent($utilisateur);
    }

    /** « Bulletin 1er trimestre - NGONO Marie.pdf » */
    public static function nom(Bulletin $bulletin): string
    {
        $bulletin->loadMissing(['periode', 'inscription.eleve']);

        return __('Bulletin')." {$bulletin->periode->libelle} - {$bulletin->inscription->eleve->nomComplet()}.pdf";
    }
}
