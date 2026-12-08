<?php

/*
 * Espace d'une école : /api/v1/{ecole}/...  (ex. /api/v1/etoiles/eleves)
 * Déjà protégé par auth:sanctum + ecole (voir routes/api.php) : quand une
 * route d'ici s'exécute, l'école est fixée et la personne y a un compte valide.
 * Les routes arrivent avec les lots métier (lot 1 : structure de l'école).
 */
