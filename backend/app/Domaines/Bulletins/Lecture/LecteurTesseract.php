<?php

namespace App\Domaines\Bulletins\Lecture;

use Illuminate\Process\Exceptions\ProcessTimedOutException;
use Illuminate\Support\Facades\Process;

/**
 * Lecture par Tesseract, outil libre et gratuit installé sur le serveur
 * (paquets tesseract-ocr et tesseract-ocr-fra). Pas d'intelligence
 * artificielle externe : rien ne quitte le serveur.
 *
 * Sortie « tsv » : une ligne par mot, avec sa place en pixels.
 */
final class LecteurTesseract implements LecteurBulletin
{
    private const DELAI_SECONDES = 60;

    /** Un mot lu avec une confiance plus basse est ignoré (taches, traits). */
    private const CONFIANCE_MIN = 30;

    public function lire(string $cheminImage): array
    {
        try {
            // Un seul fil de calcul : une lecture ne prend pas tout le processeur du serveur.
            $resultat = Process::timeout(self::DELAI_SECONDES)->env(['OMP_THREAD_LIMIT' => '1'])
                ->run(['tesseract', $cheminImage, 'stdout', '-l', 'fra+eng', 'tsv']);
        } catch (ProcessTimedOutException) {
            throw new LectureImpossible('Tesseract a mis trop de temps à lire l\'image.');
        }

        if (! $resultat->successful()) {
            throw new LectureImpossible('Tesseract n\'a pas pu lire l\'image : '.mb_substr($resultat->errorOutput(), 0, 300));
        }

        return self::depuisTsv($resultat->output());
    }

    /** @return list<MotLu> */
    public static function depuisTsv(string $tsv): array
    {
        $mots = [];

        foreach (preg_split('/\R/', $tsv) ?: [] as $ligne) {
            $colonnes = explode("\t", $ligne);

            // level page block par line word left top width height conf text
            if (count($colonnes) < 12 || $colonnes[0] !== '5') {
                continue;
            }

            $texte = trim($colonnes[11]);

            if ($texte === '' || (float) $colonnes[10] < self::CONFIANCE_MIN) {
                continue;
            }

            $mots[] = new MotLu($texte, (int) $colonnes[6], (int) $colonnes[7], (int) $colonnes[8], (int) $colonnes[9]);
        }

        return $mots;
    }
}
