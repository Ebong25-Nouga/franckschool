<?php

namespace App\Socle\Http;

use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * Panne ou limite dont le message est écrit par nous, pour la personne à
 * l'écran. ErreursApi le montre tel quel, même pour un code 429, 502 ou 503 :
 * ne jamais y mettre de détail technique.
 */
final class ErreurExpliquee extends HttpException {}
