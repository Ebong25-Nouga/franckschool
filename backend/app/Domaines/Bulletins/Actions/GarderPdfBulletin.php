<?php

namespace App\Domaines\Bulletins\Actions;

use App\Domaines\Bulletins\Modeles\Bulletin;
use App\Domaines\Bulletins\Pdf\FabriquerPdfBulletin;
use App\Socle\Fichiers\RangementFichiers;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Facades\App;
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

    /**
     * Garde (et renvoie) le bulletin officiel figé pour la langue demandée.
     * Un fichier par langue, chacun avec sa propre empreinte : le français et
     * l'anglais existent côte à côte, chacun figé et identique pour tous ceux
     * qui le téléchargent dans cette langue.
     *
     * @param  string  $langue  'fr' ou 'en' (toute autre valeur = français)
     */
    public function pour(Bulletin $bulletin, string $langue = 'fr'): Bulletin
    {
        if ($bulletin->statut === Bulletin::BROUILLON) {
            throw new LogicException('Un brouillon n\'est jamais gardé en PDF.');
        }

        $langue = $langue === 'en' ? 'en' : 'fr';

        if ($this->existe($bulletin, $langue)) {
            return $bulletin;
        }

        // Deux téléchargements en même temps : un seul fichier fabriqué par langue.
        return DB::transaction(function () use ($bulletin, $langue) {
            $verrouille = Bulletin::whereKey($bulletin->id)->lockForUpdate()->firstOrFail();

            if ($this->existe($verrouille, $langue)) {
                return $verrouille;
            }

            [$colChemin, $colEmpreinte] = self::colonnes($langue);
            $contenu = $this->fabriquerDans($verrouille, $langue);
            $chemin = RangementFichiers::nouveauChemin($verrouille->etablissement_id, self::CATEGORIE, 'pdf');
            Storage::disk(RangementFichiers::DISQUE_PRIVE)->put($chemin, $contenu);
            $verrouille->forceFill([$colChemin => $chemin, $colEmpreinte => hash('sha256', $contenu)])->save();

            return $verrouille;
        });
    }

    /** Les colonnes où est rangé le fichier figé de cette langue. */
    public static function colonnes(string $langue): array
    {
        return $langue === 'en'
            ? ['fichier_chemin_en', 'empreinte_sha256_en']
            : ['fichier_chemin', 'empreinte_sha256'];
    }

    /** Fabrique le PDF dans la langue voulue, puis remet la langue d'avant (celle de l'écran). */
    private function fabriquerDans(Bulletin $bulletin, string $langue): string
    {
        $avant = App::getLocale();
        App::setLocale($langue);

        try {
            return $this->pdf->fabriquer(new Collection([$bulletin]));
        } finally {
            App::setLocale($avant);
        }
    }

    private function existe(Bulletin $bulletin, string $langue): bool
    {
        [$colChemin] = self::colonnes($langue);

        return $bulletin->{$colChemin} !== null
            && Storage::disk(RangementFichiers::DISQUE_PRIVE)->exists($bulletin->{$colChemin});
    }
}
