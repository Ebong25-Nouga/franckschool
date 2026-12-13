<?php

namespace App\Domaines\Bulletins\Actions;

use App\Domaines\Bulletins\Modeles\Bulletin;
use App\Domaines\Bulletins\Pdf\FabriquerPdfBulletin;
use App\Socle\Fichiers\RangementFichiers;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use LogicException;

/**
 * Le PDF d'un bulletin publié est fabriqué au premier téléchargement, puis
 * gardé tel quel sur le disque privé de l'école, avec son empreinte SHA-256.
 * Exemple : Mme NGONO et la secrétaire reçoivent exactement le même fichier.
 * La publication reste rapide : aucun PDF n'est fabriqué à ce moment-là.
 */
final class GarderPdfBulletin
{
    public const CATEGORIE = 'bulletins';

    public function __construct(private readonly FabriquerPdfBulletin $pdf) {}

    public function pour(Bulletin $bulletin): Bulletin
    {
        if ($bulletin->statut === Bulletin::BROUILLON) {
            throw new LogicException('Un brouillon n\'est jamais gardé en PDF.');
        }

        if ($this->existe($bulletin)) {
            return $bulletin;
        }

        // Deux téléchargements en même temps : un seul fichier fabriqué.
        return DB::transaction(function () use ($bulletin) {
            $verrouille = Bulletin::whereKey($bulletin->id)->lockForUpdate()->firstOrFail();

            if ($this->existe($verrouille)) {
                return $verrouille;
            }

            $contenu = $this->pdf->fabriquer(new Collection([$verrouille]));
            $chemin = RangementFichiers::nouveauChemin($verrouille->etablissement_id, self::CATEGORIE, 'pdf');
            Storage::disk(RangementFichiers::DISQUE_PRIVE)->put($chemin, $contenu);
            $verrouille->forceFill(['fichier_chemin' => $chemin, 'empreinte_sha256' => hash('sha256', $contenu)])->save();

            return $verrouille;
        });
    }

    private function existe(Bulletin $bulletin): bool
    {
        return $bulletin->fichier_chemin !== null
            && Storage::disk(RangementFichiers::DISQUE_PRIVE)->exists($bulletin->fichier_chemin);
    }
}
