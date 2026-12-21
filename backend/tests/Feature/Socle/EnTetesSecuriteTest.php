<?php

it('ajoute les en-têtes de sécurité à toutes les réponses', function () {
    $reponse = $this->getJson('/api/v1/tarifs');

    $reponse->assertHeader('X-Content-Type-Options', 'nosniff')
        ->assertHeader('X-Frame-Options', 'DENY')
        ->assertHeader('Referrer-Policy', 'no-referrer');
    expect($reponse->headers->has('Strict-Transport-Security'))->toBeFalse();
});

it('ajoute HSTS seulement en HTTPS', function () {
    $this->get('https://localhost/api/v1/tarifs', ['Accept' => 'application/json'])
        ->assertHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
});
