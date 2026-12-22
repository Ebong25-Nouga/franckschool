<?php

namespace App\Domaines\IA;

final readonly class ReponseGemini
{
    /** @param  array<string, mixed>  $donnees */
    public function __construct(public array $donnees, public int $jetonsEntree, public int $jetonsSortie) {}
}
