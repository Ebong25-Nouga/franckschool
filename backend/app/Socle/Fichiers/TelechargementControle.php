<?php

namespace App\Socle\Fichiers;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Socle\Ecole\EcoleCourante;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Seul chemin de sortie d'un fichier privé (audit technique R7).
 *
 * Vérifications, dans l'ordre :
 *  1. une personne est identifiée ;
 *  2. le document appartient à l'école courante ;
 *  3. la personne a un compte valide dans cette école (règles de R6 :
 *     compte actif, non bloqué, non supprimé ; école active) ;
 *  4. la règle propre au document l'autorise ;
 *  5. le chemin est rangé dans le dossier de cette école (double garde) ;
 *  6. le fichier existe.
 *
 * Tout refus répond « introuvable » (404) : on ne révèle jamais qu'un
 * document existe. Le fichier part en téléchargement, sans cache ni exécution.
 */
final class TelechargementControle
{
    public const EN_TETES = [
        'Cache-Control' => 'private, no-store, max-age=0',
        'X-Content-Type-Options' => 'nosniff',
        'Content-Security-Policy' => "default-src 'none'; sandbox",
    ];

    public function __construct(private EcoleCourante $ecole) {}

    public function telecharger(DocumentPrive $document, ?Utilisateur $utilisateur): StreamedResponse
    {
        if (! $this->autorise($document, $utilisateur)) {
            throw new NotFoundHttpException;
        }

        return Storage::disk(RangementFichiers::DISQUE_PRIVE)
            ->download($document->cheminFichier(), $document->nomTelechargement(), self::EN_TETES);
    }

    /** Les 6 vérifications, sans rien envoyer. */
    public function autorise(DocumentPrive $document, ?Utilisateur $utilisateur): bool
    {
        $etablissementId = $document->etablissementId();

        return $utilisateur !== null
            && $this->ecole->id() === $etablissementId
            && $utilisateur->estMembreDe($etablissementId)
            && $document->peutEtreTelechargePar($utilisateur)
            && RangementFichiers::estDansLeDossierDe($document->cheminFichier(), $etablissementId)
            && Storage::disk(RangementFichiers::DISQUE_PRIVE)->exists($document->cheminFichier());
    }
}
