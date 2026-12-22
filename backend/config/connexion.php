<?php

return [
    /*
     * Adresse secrète de l'administration centrale (lot 9a, décision 101) :
     * franckschool.cm/<adresse>. Jamais dans le code ni sur GitHub : seulement
     * dans le fichier .env du serveur. Au moins 12 caractères (lettres minuscules,
     * chiffres, tirets), par exemple « ac-9x4m7q2k ». Vide = connexion fermée.
     */
    'adresse_admin' => env('FRANCKSCHOOL_ADRESSE_ADMIN'),
];
