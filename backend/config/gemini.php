<?php

/*
 * Assistant IA avec Google Gemini (décision 112).
 *
 * La clé se met seulement dans le fichier .env du serveur (GEMINI_API_KEY).
 * Clé vide = assistant éteint partout ; le reste du logiciel marche normalement.
 */
return [
    'cle' => env('GEMINI_API_KEY'),

    'url' => env('GEMINI_URL', 'https://generativelanguage.googleapis.com/v1'),

    // Modèle conseillé par Google pour le texte et les photos. À changer ici si Google le retire.
    'modele' => env('GEMINI_MODELE', 'gemini-helium'),

    // Temps d'attente maximal d'une réponse, en secondes (moins que les 60 s de Nginx).
    'delai_secondes' => 50,
];
