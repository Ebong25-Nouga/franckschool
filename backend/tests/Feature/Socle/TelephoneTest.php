<?php

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Socle\Contacts\Telephone;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;

/*
 * B — Un numéro camerounais est toujours enregistré sous la forme +237XXXXXXXXX,
 * quelle que soit la façon dont il a été tapé. Numéros inventés pour les tests.
 */

it('ramène toutes les écritures courantes à la même forme', function (string $saisie) {
    expect(Telephone::normaliser($saisie))->toBe('+237677123456');
})->with([
    '9 chiffres collés' => '677123456',
    'avec des espaces' => '6 77 12 34 56',
    'par groupes de trois' => '677 123 456',
    'avec des points' => '677.12.34.56',
    'avec des tirets' => '677-12-34-56',
    'indicatif +237' => '+237 677123456',
    'indicatif +237 et espaces' => '+237 6 77 12 34 56',
    'indicatif 00237' => '00237677123456',
    'indicatif 237 sans +' => '237677123456',
    'espace insécable' => "677\u{00A0}12\u{00A0}34\u{00A0}56",
    'avec parenthèses' => '(+237) 677 12 34 56',
]);

it('accepte un numéro fixe (commençant par 2)', function () {
    expect(Telephone::normaliser('222 23 45 67'))->toBe('+237222234567');
});

it('renvoie null quand rien n\'est saisi', function (?string $saisie) {
    expect(Telephone::normaliser($saisie))->toBeNull();
})->with([null, '', '   ']);

it('refuse un numéro qui n\'est pas camerounais ou mal formé', function (string $saisie) {
    expect(fn () => Telephone::normaliser($saisie))->toThrow(InvalidArgumentException::class, 'Numéro de téléphone invalide');
    expect(Telephone::estValide($saisie))->toBeFalse();
})->with([
    'trop court' => '67712345',
    'trop long' => '6771234567',
    'commence par 7' => '777123456',
    'commence par 0' => '077123456',
    'numéro français' => '+33 6 12 34 56 78',
    'lettres' => '6771234ab',
    'texte' => 'pas de numéro',
]);

it('enregistre le téléphone d\'un utilisateur sous la forme normale', function () {
    $u = Utilisateur::factory()->create(['telephone' => '6 77 12 34 56', 'telephone_secours' => '00237 699 00 00 01']);

    expect(DB::table('utilisateurs')->where('id', $u->id)->value('telephone'))->toBe('+237677123456')
        ->and(DB::table('utilisateurs')->where('id', $u->id)->value('telephone_secours'))->toBe('+237699000001')
        ->and($u->fresh()->telephone)->toBe('+237677123456');
});

it('reconnaît le même numéro tapé de deux façons différentes comme un doublon', function () {
    $premier = Utilisateur::factory()->create(['telephone' => '677123456']);

    Utilisateur::factory()->deLEcole($premier->etablissement_id)->create(['telephone' => '+237 6 77 12 34 56']);
})->throws(QueryException::class, 'uq_utilisateurs_ecole_telephone_actif');

it('n\'enregistre pas un utilisateur avec un numéro invalide', function () {
    $avant = Utilisateur::count();

    expect(fn () => Utilisateur::factory()->create(['telephone' => '12345']))->toThrow(InvalidArgumentException::class);
    expect(Utilisateur::count())->toBe($avant);
});

it('laisse un utilisateur sans téléphone (connexion par e-mail)', function () {
    $u = Utilisateur::factory()->create(['telephone' => null]);

    expect($u->fresh()->telephone)->toBeNull();
});

it('enregistre aussi le téléphone d\'une école sous la forme normale', function () {
    $e = Etablissement::factory()->create(['telephone' => '222 23 45 67']);

    expect(DB::table('etablissements')->where('id', $e->id)->value('telephone'))->toBe('+237222234567');
});
