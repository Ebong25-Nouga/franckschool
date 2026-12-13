<?php

namespace App\Domaines\Bulletins\Lecture;

use GdImage;

/**
 * À partir des mots lus, trouve OÙ écrire les données d'un élève
 * (décision 081). Règles fixes, les mêmes pour tous les bulletins :
 *
 *  - une étiquette connue (« Nom », « Classe », « Moyenne », « Rang »…) :
 *    la donnée s'écrit juste à sa droite, sur la même ligne ;
 *  - la ligne qui contient « Matières » (ou « Disciplines », « Subjects ») est
 *    l'en-tête du tableau ; ses mots « Note » et « Coef » donnent les colonnes ;
 *  - les lignes du tableau sont les traits horizontaux dessinés sous l'en-tête
 *    (sinon, des lignes régulières jusqu'à la première étiquette du bas).
 *
 * Exemple : « Classe : ______ » lu en x=120..260, y=300 → zone de la classe
 * de x=276 à la prochaine étiquette de la ligne.
 */
final class TrouverZones
{
    /** Étiquettes reconnues, sans accent ni majuscule (bulletins français et anglais). */
    public const ETIQUETTES = [
        'nom' => ['nom', 'noms', 'name', 'names', 'eleve', 'student'],
        'matricule' => ['matricule'],
        'classe' => ['classe', 'class'],
        'annee' => ['annee', 'year'],
        'effectif' => ['effectif', 'enrolment'],
        'moyenne' => ['moyenne', 'average'],
        'rang' => ['rang', 'rank', 'position'],
        'appreciation' => ['appreciation', 'remarks', 'remark'],
    ];

    /** Mots de l'en-tête du tableau des matières. */
    public const COLONNES = [
        'matiere' => ['matiere', 'matieres', 'discipline', 'disciplines', 'subject', 'subjects'],
        'note' => ['note', 'notes', 'mark', 'marks'],
        'coef' => ['coef', 'coeff', 'coefficient', 'coefficients'],
    ];

    /** « Nom de l'école », « Name of school »… : ce n'est pas le nom de l'élève. */
    private const PAS_UN_ELEVE = ['ecole', 'etablissement', 'school', 'college', 'lycee', 'institut', 'chef', 'directeur', 'principal', 'parent', 'parents', 'professeur', 'teacher'];

    /** Sans ces éléments, le bulletin ne peut pas être validé. */
    public const INDISPENSABLES = ['nom', 'tableau'];

    /** Éléments signalés s'ils manquent (le bulletin reste validable). */
    public const ATTENDUS = ['nom', 'classe', 'moyenne', 'rang', 'tableau'];

    private const LIGNES_MAX = 30;

    /** Part de points foncés pour qu'une rangée de pixels soit un trait du tableau. */
    private const PART_TRAIT = 0.6;

    /**
     * @param  list<MotLu>  $mots
     * @return array{zones: array{champs: array<string, array{x: int, y: int, l: int, h: int}>, tableau: array<string, mixed>|null}, trouves: list<string>, manquants: list<string>}
     */
    public function trouver(array $mots, int $largeur, int $hauteur, ?GdImage $image = null): array
    {
        $lignes = $this->regrouperEnLignes($mots);
        $entete = $this->indiceEntete($lignes);
        $champs = $this->trouverChamps($lignes, $entete, $largeur);
        $tableau = $entete === null ? null : $this->trouverTableau($lignes[$entete], $champs, $largeur, $hauteur, $image);

        $trouves = array_keys($champs);
        if ($tableau !== null && $tableau['lignes'] !== []) {
            $trouves[] = 'tableau';
        }

        return [
            'zones' => ['champs' => $champs, 'tableau' => $tableau],
            'trouves' => $trouves,
            'manquants' => array_values(array_diff(self::ATTENDUS, $trouves)),
        ];
    }

    /**
     * Mots rangés en lignes : un mot rejoint une ligne si son milieu tombe
     * dans la hauteur de cette ligne. Chaque ligne est triée de gauche à droite.
     *
     * @param  list<MotLu>  $mots
     * @return list<list<MotLu>>
     */
    private function regrouperEnLignes(array $mots): array
    {
        usort($mots, fn (MotLu $a, MotLu $b) => [$a->y, $a->x] <=> [$b->y, $b->x]);

        // On compare au premier mot de la ligne : un mot très haut (tache, logo)
        // n'élargit pas la ligne et ne la fusionne pas avec la suivante.
        $lignes = [];
        foreach ($mots as $mot) {
            $place = null;
            foreach ($lignes as $i => $ligne) {
                if ($mot->centreVertical() >= $ligne[0]->y && $mot->centreVertical() <= $ligne[0]->bas()) {
                    $place = $i;
                    break;
                }
            }
            if ($place === null) {
                $lignes[] = [$mot];
            } else {
                $lignes[$place][] = $mot;
            }
        }

        return array_map(function (array $ligne) {
            usort($ligne, fn (MotLu $a, MotLu $b) => $a->x <=> $b->x);

            return $ligne;
        }, $lignes);
    }

    /**
     * L'en-tête du tableau : une ligne avec « Matières » ET « Note » ou « Coef ».
     * Un mot « Matières » seul (dans un titre, par exemple) ne suffit pas.
     *
     * @param  list<list<MotLu>>  $lignes
     */
    private function indiceEntete(array $lignes): ?int
    {
        foreach ($lignes as $i => $ligne) {
            $cles = array_map(fn (MotLu $m) => $m->cle(), $ligne);
            $aMatiere = array_intersect($cles, self::COLONNES['matiere']) !== [];
            $aNote = array_intersect($cles, [...self::COLONNES['note'], ...self::COLONNES['coef']]) !== [];
            if ($aMatiere && $aNote) {
                return $i;
            }
        }

        return null;
    }

    /**
     * @param  list<list<MotLu>>  $lignes
     * @return array<string, array{x: int, y: int, l: int, h: int}>
     */
    private function trouverChamps(array $lignes, ?int $entete, int $largeur): array
    {
        $candidats = [];
        foreach ($lignes as $i => $ligne) {
            if ($entete !== null && $this->dansLEntete($ligne, $lignes[$entete])) {
                continue;
            }
            foreach ($ligne as $j => $mot) {
                $champ = $this->champDe($mot->cle());
                if ($champ !== null && ! ($champ === 'nom' && $this->parleDeLEcole($ligne, $j))) {
                    $candidats[$champ][] = [$i, $j];
                }
            }
        }

        $champs = [];
        foreach ($candidats as $champ => $places) {
            [$i, $j] = $this->meilleurCandidat($champ, $places, $lignes);
            $zone = $this->zoneApres($lignes[$i], $j, $largeur);
            if ($zone !== null) {
                $champs[$champ] = $zone;
            }
        }

        return $champs;
    }

    /**
     * Le premier trouvé, de haut en bas. Pour la moyenne, on préfère
     * « Moyenne générale » à une simple colonne « Moyenne ».
     *
     * @param  list<array{0: int, 1: int}>  $places
     * @param  list<list<MotLu>>  $lignes
     * @return array{0: int, 1: int}
     */
    private function meilleurCandidat(string $champ, array $places, array $lignes): array
    {
        if ($champ === 'moyenne') {
            foreach ($places as [$i, $j]) {
                $suivant = $lignes[$i][$j + 1] ?? null;
                if ($suivant !== null && str_starts_with($suivant->cle(), 'gen')) {
                    return [$i, $j];
                }
            }
        }

        return $places[0];
    }

    /**
     * Ligne de l'en-tête du tableau, ou juste dessous (en-tête sur deux
     * lignes : « Moyenne », « Rang » de chaque matière) : pas une étiquette d'élève.
     *
     * @param  list<MotLu>  $ligne
     * @param  list<MotLu>  $entete
     */
    private function dansLEntete(array $ligne, array $entete): bool
    {
        $haut = $entete[0]->y;
        $bas = $entete[0]->bas() + 2 * $entete[0]->h;

        return $ligne[0]->centreVertical() >= $haut && $ligne[0]->centreVertical() <= $bas;
    }

    /** « Nom de l'établissement », « Name of school » : les 3 mots suivants parlent de l'école. */
    private function parleDeLEcole(array $ligne, int $j): bool
    {
        foreach (array_slice($ligne, $j + 1, 3) as $mot) {
            foreach (self::PAS_UN_ELEVE as $cle) {
                if (str_ends_with($mot->cle(), $cle)) {
                    return true;
                }
            }
        }

        return false;
    }

    private function champDe(string $cle): ?string
    {
        foreach (self::ETIQUETTES as $champ => $cles) {
            if (in_array($cle, $cles, true)) {
                return $champ;
            }
        }

        return null;
    }

    /**
     * Zone à droite de l'étiquette : on saute la suite de l'étiquette
     * (« et prénoms : », « scolaire : », « générale : ») puis on s'arrête
     * avant l'étiquette suivante de la ligne ou un trait « ........ ».
     *
     * Rien (null) s'il ne reste pas assez de place sur la ligne.
     *
     * @param  list<MotLu>  $ligne
     * @return array{x: int, y: int, l: int, h: int}|null
     */
    private function zoneApres(array $ligne, int $j, int $largeur): ?array
    {
        $etiquette = $ligne[$j];
        $h = max($etiquette->h, 8);
        $champ = $this->champDe($etiquette->cle());
        $fin = $etiquette->droite();

        $k = $j + 1;
        while ($k < count($ligne)) {
            $mot = $ligne[$k];
            $autreEtiquette = $this->champDe($mot->cle());
            $estTrait = $mot->cle() === '' && ! str_contains($mot->texte, ':');

            if ($mot->x - $fin > 2 * $h || $estTrait || ($autreEtiquette !== null && $autreEtiquette !== $champ)) {
                break;
            }
            $fin = $mot->droite();
            $k++;
        }

        $x = $fin + intdiv($h, 2);
        $limite = min($largeur - intdiv($largeur, 50), $x + intdiv($largeur * 2, 5));
        foreach (array_slice($ligne, $k) as $mot) {
            if ($mot->cle() !== '') {
                $limite = min($limite, $mot->x - intdiv($h, 2));
                break;
            }
        }

        if ($limite - $x < 2 * $h) {
            return null;
        }

        return ['x' => $x, 'y' => max(0, $etiquette->y - intdiv($h, 4)), 'l' => $limite - $x, 'h' => $h + intdiv($h, 2)];
    }

    /**
     * @param  list<MotLu>  $entete
     * @param  array<string, array{x: int, y: int, l: int, h: int}>  $champs
     * @return array{colonnes: array<string, array{x: int, l: int}>, lignes: list<array{y: int, h: int}>}
     */
    private function trouverTableau(array $entete, array $champs, int $largeur, int $hauteur, ?GdImage $image): array
    {
        $h = max(max(array_map(fn (MotLu $m) => $m->h, $entete)), 8);
        $gauche = max(0, min(array_map(fn (MotLu $m) => $m->x, $entete)) - $h);
        $droite = min($largeur - 1, max(array_map(fn (MotLu $m) => $m->droite(), $entete)) + 2 * $h);

        $colonnes = [];
        foreach ($entete as $i => $mot) {
            foreach (self::COLONNES as $colonne => $cles) {
                if (isset($colonnes[$colonne]) || ! in_array($mot->cle(), $cles, true)) {
                    continue;
                }
                $fin = $droite;
                foreach (array_slice($entete, $i + 1) as $suivant) {
                    if ($suivant->x > $mot->droite() + $h) {
                        $fin = $suivant->x - intdiv($h, 2);
                        break;
                    }
                }
                $x = max(0, $mot->x - intdiv($h, 4));
                $colonnes[$colonne] = ['x' => $x, 'l' => max($fin - $x, $h)];
            }
        }

        $haut = max(array_map(fn (MotLu $m) => $m->bas(), $entete)) + 1;
        $basDesChamps = array_filter(array_map(fn (array $z) => $z['y'], $champs), fn (int $y) => $y > $haut);
        $bas = $basDesChamps === [] ? intdiv($hauteur * 92, 100) : min($basDesChamps);

        $lignes = $image === null ? [] : $this->lignesTracees($image, $gauche, $droite, $haut, $bas, $h);
        if (count($lignes) < 2) {
            $lignes = $this->lignesRegulieres($haut, $bas, $h);
        }

        return ['colonnes' => $colonnes, 'lignes' => array_slice($lignes, 0, self::LIGNES_MAX)];
    }

    /** @return list<array{y: int, h: int}> */
    private function lignesTracees(GdImage $image, int $gauche, int $droite, int $haut, int $bas, int $h): array
    {
        $traits = [];
        $debut = null;
        $bas = min($bas, imagesy($image) - 1);
        $droite = min($droite, imagesx($image) - 1);

        for ($y = $haut; $y <= $bas + 1; $y++) {
            $estTrait = $y <= $bas && $this->estUnTrait($image, $gauche, $droite, $y);
            if ($estTrait && $debut === null) {
                $debut = $y;
            } elseif (! $estTrait && $debut !== null) {
                $traits[] = intdiv($debut + $y - 1, 2);
                $debut = null;
            }
        }

        $lignes = [];
        for ($i = 0; $i + 1 < count($traits); $i++) {
            $ecart = $traits[$i + 1] - $traits[$i];
            if ($ecart > $h * 1.2) {
                $lignes[] = ['y' => $traits[$i] + 2, 'h' => $ecart - 4];
            }
        }

        return $lignes;
    }

    private function estUnTrait(GdImage $image, int $gauche, int $droite, int $y): bool
    {
        $fonces = 0;
        $total = 0;
        for ($x = $gauche; $x <= $droite; $x += 2) {
            $rgb = imagecolorat($image, $x, $y);
            $clarte = (($rgb >> 16) & 255) * 0.3 + (($rgb >> 8) & 255) * 0.59 + ($rgb & 255) * 0.11;
            $fonces += $clarte < 140 ? 1 : 0;
            $total++;
        }

        return $total > 0 && $fonces / $total > self::PART_TRAIT;
    }

    /** @return list<array{y: int, h: int}> */
    private function lignesRegulieres(int $haut, int $bas, int $h): array
    {
        $pas = 2 * $h;
        $nombre = min(self::LIGNES_MAX, intdiv(max(0, $bas - $haut - intdiv($h, 2)), $pas));
        $lignes = [];
        for ($i = 0; $i < $nombre; $i++) {
            $lignes[] = ['y' => $haut + intdiv($h, 2) + $i * $pas, 'h' => $pas];
        }

        return $lignes;
    }
}
