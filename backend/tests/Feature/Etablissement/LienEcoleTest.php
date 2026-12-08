<?php

use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Domaines\Etablissement\NomCourt;
use Database\Seeders\DemoSeeder;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;

/*
 * Lien de chaque école (décisions 022 et 065) : franckschool.cm/etoiles.
 * Proposé automatiquement, modifiable avant la création, unique, puis fixe.
 */

beforeEach(fn () => preparerCatalogue());

it('propose le lien à partir du sigle : « Les Étoiles » → etoiles', function () {
    expect(creerEcole(['sigle' => 'Les Étoiles'])->slug)->toBe('etoiles');
});

it('propose le lien à partir du nom quand il n\'y a pas de sigle', function () {
    expect(creerEcole(['nom' => 'Collège Bilingue Les Étoiles', 'sigle' => null])->slug)->toBe('college-bilingue-etoiles');
});

it('retire accents, apostrophes et petits mots', function () {
    expect(NomCourt::nettoyer('L\'Excellence de Bafoussam'))->toBe('excellence-bafoussam')
        ->and(NomCourt::nettoyer('École Saint-Jean d\'Ébolowa'))->toBe('ecole-saint-jean-ebolowa');
});

it('ajoute la ville, puis un numéro, quand le lien est déjà pris', function () {
    $premiere = creerEcole(['sigle' => 'Les Étoiles', 'ville' => 'Yaoundé']);
    $deuxieme = creerEcole(['sigle' => 'Les Étoiles', 'ville' => 'Douala']);
    $troisieme = creerEcole(['sigle' => 'Les Étoiles', 'ville' => 'Douala']);

    expect([$premiere->slug, $deuxieme->slug, $troisieme->slug])->toBe(['etoiles', 'etoiles-douala', 'etoiles-2']);
});

it('ne redonne jamais le lien d\'une école supprimée', function () {
    $ancienne = creerEcole(['sigle' => 'Les Étoiles', 'ville' => 'Douala']);
    $ancienne->delete();

    expect(creerEcole(['sigle' => 'Les Étoiles', 'ville' => 'Douala'])->slug)->toBe('etoiles-douala');
});

it('ne propose jamais un mot réservé par le site', function () {
    expect(creerEcole(['sigle' => 'Plateforme', 'ville' => 'Yaoundé'])->slug)->toBe('plateforme-yaounde');
});

it('coupe un nom trop long à 40 caractères, sans tiret au bout', function () {
    $lien = creerEcole(['nom' => 'Complexe Scolaire Bilingue International Les Grands Esprits Réunis', 'sigle' => null])->slug;

    expect(strlen($lien))->toBeLessThanOrEqual(NomCourt::LONGUEUR_MAX)
        ->and($lien)->toMatch(NomCourt::MOTIF);
});

it('garde le lien saisi par le Super Admin (modifiable avant la création)', function () {
    expect(creerEcole(['sigle' => 'Les Étoiles', 'slug' => 'cbe'])->slug)->toBe('cbe');
});

it('refuse un lien saisi mal formé ou réservé, sans rien créer', function (string $lien) {
    $avant = Etablissement::withTrashed()->count();

    expect(fn () => creerEcole(['slug' => $lien]))->toThrow(InvalidArgumentException::class, 'Lien d\'école invalide');
    expect(Etablissement::withTrashed()->count())->toBe($avant)
        ->and(DB::table('roles')->whereNotNull('etablissement_id')->count())->toBe($avant * 4);
})->with([
    'majuscules et accents' => 'Les-Étoiles',
    'espace' => 'les etoiles',
    'une seule lettre' => 'e',
    'double tiret' => 'etoiles--yde',
    'tiret au bout' => 'etoiles-',
    'trop long' => str_repeat('a', 41),
    'mot réservé' => 'plateforme',
    'mot réservé 2' => 'connexion',
]);

it('refuse un lien saisi déjà pris par une autre école', function () {
    creerEcole(['slug' => 'etoiles']);

    creerEcole(['slug' => 'etoiles']);
})->throws(QueryException::class, 'uq_etablissements_slug');

it('ne laisse jamais changer le lien d\'une école après sa création', function () {
    $ecole = creerEcole(['slug' => 'etoiles']);

    expect(fn () => $ecole->update(['slug' => 'nouveau']))->toThrow(LogicException::class, 'ne change plus');
    expect(DB::table('etablissements')->where('id', $ecole->id)->value('slug'))->toBe('etoiles');
});

it('laisse MySQL refuser un lien mal formé écrit directement en base', function () {
    $ecole = creerEcole(['slug' => 'etoiles']);

    DB::table('etablissements')->where('id', $ecole->id)->update(['slug' => 'Les Étoiles']);
})->throws(QueryException::class, 'chk_etablissements_slug');

it('donne à l\'école de démonstration le même lien que la démo React', function () {
    $this->seed(DemoSeeder::class);

    expect(Etablissement::where('code', 'CBE-YDE')->value('slug'))->toBe('etoiles');
});
