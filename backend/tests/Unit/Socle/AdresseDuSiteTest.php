<?php

use App\Providers\AppServiceProvider;

/*
 * En ligne, FRONTEND_URL doit être l'adresse publique du site (ex. https://franckschool.cm).
 * Oubliée, elle vaut « localhost » : les liens d'activation et les e-mails seraient faux.
 */

it('refuse de démarrer en ligne sans la vraie adresse du site', function (?string $adresse) {
    expect(fn () => AppServiceProvider::exigerAdresseDuSite(true, $adresse))
        ->toThrow(RuntimeException::class, 'FRONTEND_URL');
})->with([null, '', 'http://localhost:5173', 'http://127.0.0.1:5173', 'http://LOCALHOST', 'http://[::1]:5173', 'http://site.localhost']);

it('démarre avec une vraie adresse en ligne, et avec localhost sur le poste de travail', function () {
    AppServiceProvider::exigerAdresseDuSite(true, 'https://franckschool.cm');
    AppServiceProvider::exigerAdresseDuSite(false, 'http://localhost:5173');
    expect(true)->toBeTrue();
});

it('laisse passer les commandes sans .env : « composer install » sur une installation neuve', function () {
    $commande = 'APP_ENV=production FRONTEND_URL= '.escapeshellarg(PHP_BINARY).' '.escapeshellarg(dirname(__DIR__, 3).'/artisan').' --version 2>&1';
    exec($commande, $sortie, $code);

    expect($code)->toBe(0, implode("\n", $sortie));
});
