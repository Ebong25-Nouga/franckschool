<?php

/*
 * Qui a le droit d'appeler l'API depuis un navigateur : seulement le site React
 * (FRONTEND_URL, ex. https://franckschool.cm), avec son cookie de connexion.
 * Un autre site qui essaierait d'appeler l'API est bloqué par le navigateur.
 */
return [

    'paths' => ['api/*', 'sanctum/csrf-cookie'],

    'allowed_methods' => ['*'],

    'allowed_origins' => array_values(array_filter(array_map(
        fn (string $adresse) => rtrim(trim($adresse), '/'),
        explode(',', (string) env('FRONTEND_URL', 'http://localhost:5173')),
    ))),

    'allowed_origins_patterns' => [],

    'allowed_headers' => ['*'],

    'exposed_headers' => [],

    'max_age' => 0,

    // Le cookie Sanctum doit accompagner chaque appel du site React.
    'supports_credentials' => true,

];
