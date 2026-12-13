<?php

namespace App\Domaines\Bulletins\Lecture;

/**
 * Lit les mots imprimés sur l'image d'un bulletin (sans intelligence
 * artificielle : un lecteur de caractères, Tesseract, décision 081).
 */
interface LecteurBulletin
{
    /**
     * @param  string  $cheminImage  chemin d'une image PNG sur le disque
     * @return list<MotLu>
     *
     * @throws LectureImpossible
     */
    public function lire(string $cheminImage): array;
}
