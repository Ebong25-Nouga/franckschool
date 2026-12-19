<?php

/*
 * Paiement en ligne avec Nelsius (lot 8a, décision 098).
 *
 * Aucune clé ici : chaque école colle SA clé dans Paramètres (chiffrée en base).
 * La même adresse sert pour les essais (clé sk_test_…) et le vrai argent (sk_live_…).
 */
return [
    'url' => env('NELSIUS_URL', 'https://api.nelsiuspay.com/api/v1'),

    // Le montant d'un paiement commencé reste réservé ce temps-là (ex. 15 minutes).
    'reservation_minutes' => (int) env('NELSIUS_RESERVATION_MINUTES', 15),

    // Plus petit paiement en ligne accepté, en FCFA.
    'montant_minimum' => (int) env('NELSIUS_MONTANT_MINIMUM', 1000),

    // Temps d'attente maximal d'une réponse de Nelsius, en secondes.
    'delai_secondes' => 15,
];
