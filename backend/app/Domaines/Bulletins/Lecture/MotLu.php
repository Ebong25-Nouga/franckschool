<?php

namespace App\Domaines\Bulletins\Lecture;

use Illuminate\Support\Str;

/**
 * Un mot lu sur l'image du bulletin, avec sa place en pixels.
 * Exemple : « Classe » en x=120, y=300, largeur 140, hauteur 32.
 */
final readonly class MotLu
{
    public function __construct(
        public string $texte,
        public int $x,
        public int $y,
        public int $l,
        public int $h,
    ) {}

    /** « Matières : » → « matieres » (minuscules, sans accent ni ponctuation). */
    public function cle(): string
    {
        return preg_replace('/[^a-z0-9]/', '', strtolower(Str::ascii($this->texte))) ?? '';
    }

    public function droite(): int
    {
        return $this->x + $this->l;
    }

    public function bas(): int
    {
        return $this->y + $this->h;
    }

    public function centreVertical(): int
    {
        return intdiv($this->y + $this->bas(), 2);
    }
}
