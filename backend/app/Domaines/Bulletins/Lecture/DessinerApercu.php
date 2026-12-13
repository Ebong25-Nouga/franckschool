<?php

namespace App\Domaines\Bulletins\Lecture;

use GdImage;

/**
 * Case 2 « Rendu du serveur » : le bulletin importé, rempli avec un élève
 * d'EXEMPLE (inventé) aux places trouvées par TrouverZones. Le Super Admin
 * voit ainsi, avant de valider, où chaque donnée sera écrite.
 */
final class DessinerApercu
{
    /** Élève inventé : aucune vraie donnée d'élève sur l'aperçu. */
    public const EXEMPLE = [
        'nom' => 'ABENA Marie',
        'matricule' => 'EX-2026-0042',
        'classe' => '4e A',
        'annee' => '2026-2027',
        'effectif' => '42',
        'moyenne' => '12,45 / 20',
        'rang' => '5e / 42',
        'appreciation' => 'Assez bien',
    ];

    public const MATIERES_EXEMPLE = [
        ['matiere' => 'Mathématiques', 'note' => '14,00', 'coef' => '4'],
        ['matiere' => 'Français', 'note' => '11,50', 'coef' => '4'],
        ['matiere' => 'Anglais', 'note' => '13,00', 'coef' => '3'],
        ['matiere' => 'Histoire-Géographie', 'note' => '10,75', 'coef' => '2'],
        ['matiere' => 'SVT', 'note' => '12,00', 'coef' => '2'],
        ['matiere' => 'Physique-Chimie', 'note' => '9,50', 'coef' => '2'],
        ['matiere' => 'EPS', 'note' => '15,00', 'coef' => '1'],
    ];

    /** Bleu de la charte (#1E3A8A), pour bien voir ce que le serveur a écrit. */
    private const BLEU = [30, 58, 138];

    private const TAILLE_MIN_PX = 8;

    /** Hauteur du texte, en part de la hauteur de la zone (étiquette ou ligne du tableau). */
    private const TAILLE_CHAMP = 0.75;

    private const TAILLE_TABLEAU = 0.5;

    /** @param array{champs: array<string, array{x: int, y: int, l: int, h: int}>, tableau: array<string, mixed>|null} $zones */
    public function dessiner(GdImage $fond, array $zones): GdImage
    {
        $image = imagecreatetruecolor(imagesx($fond), imagesy($fond));
        imagecopy($image, $fond, 0, 0, 0, 0, imagesx($fond), imagesy($fond));
        $bleu = (int) imagecolorallocate($image, ...self::BLEU);

        foreach ($zones['champs'] as $champ => $zone) {
            if (isset(self::EXEMPLE[$champ])) {
                $this->ecrire($image, self::EXEMPLE[$champ], $zone, $bleu, self::TAILLE_CHAMP);
            }
        }

        $tableau = $zones['tableau'];
        if ($tableau !== null) {
            foreach (array_slice($tableau['lignes'], 0, count(self::MATIERES_EXEMPLE)) as $i => $ligne) {
                foreach ($tableau['colonnes'] as $colonne => $place) {
                    $zone = ['x' => $place['x'], 'y' => $ligne['y'], 'l' => $place['l'], 'h' => $ligne['h']];
                    $this->ecrire($image, self::MATIERES_EXEMPLE[$i][$colonne] ?? '', $zone, $bleu, self::TAILLE_TABLEAU);
                }
            }
        }

        return $image;
    }

    /** @param array{x: int, y: int, l: int, h: int} $zone */
    private function ecrire(GdImage $image, string $texte, array $zone, int $couleur, float $part): void
    {
        if ($texte === '') {
            return;
        }

        $police = self::police();
        if ($police === null) {
            imagestring($image, 5, $zone['x'], $zone['y'], $texte, $couleur);

            return;
        }

        // On réduit la taille jusqu'à ce que le texte tienne dans la zone.
        $taille = max(self::TAILLE_MIN_PX, (int) round(min($zone['h'] * $part, 48)));
        while ($taille > self::TAILLE_MIN_PX) {
            $boite = imagettfbbox($taille * 0.75, 0, $police, $texte);
            if ($boite !== false && $zone['l'] >= $boite[2] - $boite[0]) {
                break;
            }
            $taille--;
        }

        $ligneDeBase = $zone['y'] + intdiv($zone['h'] + (int) round($taille * 0.72), 2);
        imagettftext($image, $taille * 0.75, 0, $zone['x'], $ligneDeBase, $couleur, $police, $texte);
    }

    /** Police libre DejaVu Sans, rangée dans le projet (voir resources/polices). */
    public static function police(): ?string
    {
        $chemin = resource_path('polices/DejaVuSans.ttf');

        return is_file($chemin) ? $chemin : null;
    }
}
