<?php

use Illuminate\Http\Request;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Validator;

/*
 * Les messages renvoyés à l'application doivent être en français, jamais des clés
 * brutes comme « validation.required » (audit technique, constat R1).
 */

/** Fichiers de traduction fournis par Laravel (en anglais), qui servent de référence. */
function fichiersLaravel(): array
{
    // Chemin écrit sans base_path() : la liste est lue avant le démarrage de Laravel.
    return glob(dirname(__DIR__, 3).'/vendor/laravel/framework/src/Illuminate/Translation/lang/en/*.php');
}

/** Clés « à plat » d'un fichier de traduction, sans les exemples custom et attributes. */
function clesDe(array $traductions): array
{
    return collect(Arr::dot($traductions))
        ->keys()
        ->reject(fn (string $cle) => in_array(strtok($cle, '.'), ['custom', 'attributes'], true))
        ->sort()
        ->values()
        ->all();
}

/** Les :paramètres d'un message (:attribute, :min…), pour vérifier qu'aucun n'est perdu. */
function parametresDe(string $message): array
{
    preg_match_all('/:([a-z_]+)/', $message, $m);

    return collect($m[1])->unique()->sort()->values()->all();
}

it('travaille en français, langue de secours comprise', function () {
    expect(config('app.locale'))->toBe('fr')
        ->and(config('app.fallback_locale'))->toBe('fr')
        ->and(app()->getLocale())->toBe('fr');
});

it('traduit chaque message de Laravel, avec les mêmes paramètres', function (string $fichier) {
    $groupe = basename($fichier, '.php');
    $anglais = require $fichier;
    $cheminFr = lang_path("fr/{$groupe}.php");

    expect(file_exists($cheminFr))->toBeTrue("Fichier manquant : lang/fr/{$groupe}.php");

    $francais = require $cheminFr;

    // Une règle ajoutée par une mise à jour de Laravel fera échouer ce test.
    expect(clesDe($francais))->toBe(clesDe($anglais));

    foreach (Arr::only(Arr::dot($anglais), clesDe($anglais)) as $cle => $message) {
        expect(Arr::get($francais, $cle))->toBeString()->not->toBeEmpty()
            ->and(parametresDe(Arr::get($francais, $cle)))->toBe(parametresDe($message), "Paramètres différents pour {$groupe}.{$cle}");
    }
})->with(fn () => collect(fichiersLaravel())->mapWithKeys(fn ($f) => [basename($f, '.php') => $f])->all());

it('ne renvoie jamais une clé brute pour une règle de validation', function (array $donnees, array $regles) {
    $erreurs = Validator::make($donnees, $regles)->errors()->all();

    expect($erreurs)->not->toBeEmpty();

    foreach ($erreurs as $erreur) {
        expect($erreur)->not->toStartWith('validation.')
            ->and($erreur)->not->toContain('The ')
            ->and($erreur)->not->toContain(':attribute');
    }
})->with([
    'required' => [[], ['nom' => 'required']],
    'email' => [['email' => 'pas-un-email'], ['email' => 'email']],
    'max (texte)' => [['nom' => str_repeat('a', 101)], ['nom' => 'max:100']],
    'min (nombre)' => [['montant' => 0], ['montant' => 'numeric|min:1']],
    'between' => [['note' => 25], ['note' => 'numeric|between:0,20']],
    'in' => [['statut' => 'supprime'], ['statut' => 'in:actif,desactive']],
    'date' => [['date_debut' => 'hier'], ['date_debut' => 'date']],
    'after' => [['date_fin' => '2026-01-01'], ['date_fin' => 'date|after:2026-06-01']],
    'integer' => [['quantite' => '1,5'], ['quantite' => 'integer']],
    'boolean' => [['actif' => 'peut-être'], ['actif' => 'boolean']],
    'confirmed' => [['password' => 'a', 'password_confirmation' => 'b'], ['password' => 'confirmed']],
    'required_without' => [[], ['email' => 'required_without:telephone']],
    'size (liste)' => [['codes' => [1]], ['codes' => 'array|size:2']],
    'regex' => [['code' => 'abc!'], ['code' => 'regex:/^[A-Z]+$/']],
]);

it('écrit les messages courants en bon français, avec le nom lisible du champ', function () {
    $erreurs = Validator::make(
        ['email' => 'pas-un-email', 'nom' => str_repeat('a', 101), 'note' => 25],
        ['telephone' => 'required', 'email' => 'email', 'nom' => 'max:100', 'note' => 'numeric|between:0,20'],
    )->errors();

    expect($erreurs->first('telephone'))->toBe('Le champ téléphone est obligatoire.')
        ->and($erreurs->first('email'))->toBe('Le champ adresse e-mail doit être une adresse e-mail valide.')
        ->and($erreurs->first('nom'))->toBe('Le champ nom ne doit pas dépasser 100 caractères.')
        ->and($erreurs->first('note'))->toBe('Le champ note doit être compris entre 0 et 20.');
});

it('renvoie des erreurs d\'API compréhensibles en français', function () {
    // Route d'essai, créée seulement pendant ce test.
    Route::middleware('api')->post('api/essai-validation', fn (Request $requete) => $requete->validate([
        'email' => 'required|email',
        'telephone' => 'required',
        'prenom' => 'required|max:100',
    ]));

    $reponse = $this->postJson('api/essai-validation', ['email' => 'pas-un-email']);

    $reponse->assertStatus(422)
        ->assertExactJson([
            'message' => 'Le champ adresse e-mail doit être une adresse e-mail valide. (et 2 autres erreurs)',
            'errors' => [
                'email' => ['Le champ adresse e-mail doit être une adresse e-mail valide.'],
                'telephone' => ['Le champ téléphone est obligatoire.'],
                'prenom' => ['Le champ prénom est obligatoire.'],
            ],
        ]);

    expect($reponse->getContent())->not->toContain('validation.');
});

it('traduit le résumé de l\'erreur au singulier comme au pluriel', function () {
    expect(trans_choice('(and :count more error)', 1, ['count' => 1]))->toBe('(et 1 autre erreur)')
        ->and(trans_choice('(and :count more errors)', 3, ['count' => 3]))->toBe('(et 3 autres erreurs)')
        ->and(__('The given data was invalid.'))->toBe('Les données envoyées ne sont pas valides.');
});

it('a une traduction anglaise pour chaque message du serveur, avec les mêmes :repères', function () {
    $en = json_decode(file_get_contents(lang_path('en.json')), true);
    $fichiers = iterator_to_array(new RegexIterator(new RecursiveIteratorIterator(new RecursiveDirectoryIterator(app_path())), '/\.php$/'));
    $manquants = [];
    foreach ($fichiers as $fichier) {
        preg_match_all("/__\('((?:[^'\\\\]|\\\\.)*)'/u", file_get_contents((string) $fichier), $m);
        foreach ($m[1] as $cle) {
            $cle = str_replace(["\\'", '\\\\'], ["'", '\\'], $cle);
            if (! isset($en[$cle])) {
                $manquants[] = $cle;
            } elseif (parametresDe($en[$cle]) !== parametresDe($cle)) {
                $manquants[] = "repères différents : {$cle}";
            }
        }
    }

    expect($manquants)->toBe([]);
});
