<?php

use App\Domaines\Acces\Actions\AjouterMembre;
use App\Domaines\Acces\Modeles\Utilisateur;
use App\Socle\Temps\HeureLocale;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/*
 * Audit technique, constat R5 : instants en UTC, temps métier à Douala
 * (UTC+1), dates civiles (colonnes DATE) jamais converties.
 */

function utc(string $instant): CarbonImmutable
{
    return CarbonImmutable::parse($instant, 'UTC');
}

it('garde l’application et la session MySQL en UTC', function () {
    expect(config('app.timezone'))->toBe('UTC')
        ->and(DB::selectOne('select @@session.time_zone as fuseau')->fuseau)->toBe('+00:00')
        ->and(DB::selectOne('select timestampdiff(second, utc_timestamp(), current_timestamp()) as ecart')->ecart)->toBe(0);
});

it('convertit un instant UTC en heure de Douala', function () {
    $local = HeureLocale::versLocal(utc('2026-12-07 23:30:00'));

    expect($local->format('Y-m-d H:i:s P'))->toBe('2026-12-08 00:30:00 +01:00')
        ->and($local->getTimezone()->getName())->toBe('Africa/Douala')
        ->and($local->equalTo(utc('2026-12-07 23:30:00')))->toBeTrue();
});

it('change de jour à minuit heure de Douala, soit 23h00 UTC', function (string $instantUtc, string $jourLocal) {
    $this->travelTo(utc($instantUtc));

    expect(HeureLocale::aujourdhui())->toBe($jourLocal)
        ->and(HeureLocale::dateLocale(utc($instantUtc)))->toBe($jourLocal)
        ->and(HeureLocale::maintenant()->getTimezone()->getName())->toBe('Africa/Douala');
})->with([
    '22h59:59 UTC = 23h59:59 à Douala' => ['2026-12-07 22:59:59', '2026-12-07'],
    '23h00 UTC = minuit à Douala' => ['2026-12-07 23:00:00', '2026-12-08'],
    '23h30 UTC = 00h30 à Douala' => ['2026-12-07 23:30:00', '2026-12-08'],
    'minuit UTC = 01h00 à Douala' => ['2026-12-08 00:00:00', '2026-12-08'],
    'Saint-Sylvestre : 23h00 UTC le 31' => ['2026-12-31 23:00:00', '2027-01-01'],
]);

it('donne les limites UTC d’une journée de Douala', function () {
    [$debut, $fin] = HeureLocale::bornesJournee('2026-12-08');

    expect($debut->format('Y-m-d H:i:s e'))->toBe('2026-12-07 23:00:00 UTC')
        ->and($fin->format('Y-m-d H:i:s e'))->toBe('2026-12-08 23:00:00 UTC');
});

it('retrouve en base les instants d’une journée locale, minuit compris', function () {
    $instants = [
        '2026-12-07 22:59:59' => false, // 23h59:59 le 7 à Douala
        '2026-12-07 23:00:00' => true,  // minuit le 8
        '2026-12-08 12:00:00' => true,
        '2026-12-08 22:59:59' => true,  // 23h59:59 le 8
        '2026-12-08 23:00:00' => false, // minuit le 9
    ];
    foreach (array_keys($instants) as $instant) {
        Utilisateur::factory()->create(['derniere_connexion_at' => utc($instant)]);
    }

    [$debut, $fin] = HeureLocale::bornesJournee('2026-12-08');
    $trouves = Utilisateur::where('derniere_connexion_at', '>=', $debut)
        ->where('derniere_connexion_at', '<', $fin)
        ->orderBy('derniere_connexion_at')
        ->pluck('derniere_connexion_at')
        ->map(fn ($instant) => $instant->format('Y-m-d H:i:s'))
        ->all();

    expect($trouves)->toBe(array_keys(array_filter($instants)));
});

it('refuse une date civile mal formée ou inexistante', function (string $date) {
    HeureLocale::bornesJournee($date);
})->throws(InvalidArgumentException::class)->with(['2026-02-30', '08/12/2026', '2026-12-8', '']);

it('laisse une échéance valable toute la journée locale', function (string $instantUtc, bool $depassee) {
    expect(HeureLocale::echeanceDepassee('2026-12-08', utc($instantUtc)))->toBe($depassee);

    $this->travelTo(utc($instantUtc));
    expect(HeureLocale::echeanceDepassee('2026-12-08'))->toBe($depassee);
})->with([
    'la veille au soir' => ['2026-12-07 20:00:00', false],
    'le jour même à 00h00 locale' => ['2026-12-07 23:00:00', false],
    'le jour même à 23h59:59 locale' => ['2026-12-08 22:59:59', false],
    'le lendemain à 00h00 locale' => ['2026-12-08 23:00:00', true],
    'le lendemain à 00h30 locale' => ['2026-12-08 23:30:00', true],
]);

it('enregistre une colonne DATE telle quelle et un TIMESTAMP en UTC', function () {
    preparerCatalogue();
    $etablissement = creerEcole();
    $utilisateur = Utilisateur::factory()->deLEcole($etablissement)->create();
    $instant = utc('2026-12-07 23:30:00'); // 00h30 le 8 à Douala

    DB::table('etablissement_utilisateurs')->insert([
        'etablissement_id' => $etablissement->id,
        'utilisateur_id' => $utilisateur->id,
        'type_compte' => 'professeur',
        'statut' => 'actif',
        'date_debut' => '2026-12-08',
        'created_at' => $instant,
        'updated_at' => $instant,
    ]);

    $brut = DB::table('etablissement_utilisateurs')->where('utilisateur_id', $utilisateur->id)->first();
    $pivot = $utilisateur->etablissements()->first()->pivot;

    expect($brut->date_debut)->toBe('2026-12-08')
        ->and($pivot->date_debut)->toBe('2026-12-08')
        ->and($brut->created_at)->toBe('2026-12-07 23:30:00')
        ->and(HeureLocale::dateLocale(utc($brut->created_at)))->toBe($brut->date_debut);
});

it('relit un TIMESTAMP comme un instant UTC, affiché ensuite à Douala', function () {
    $utilisateur = Utilisateur::factory()->create(['bloque_jusqu_au' => utc('2026-12-07 23:30:00')]);

    $relu = $utilisateur->fresh()->bloque_jusqu_au;

    expect(DB::table('utilisateurs')->where('id', $utilisateur->id)->value('bloque_jusqu_au'))->toBe('2026-12-07 23:30:00')
        ->and($relu->getTimezone()->getName())->toBe('UTC')
        ->and(HeureLocale::versLocal($relu)->format('d/m/Y H:i'))->toBe('08/12/2026 00:30');
});

it('rappelle qu’un instant de Douala doit repasser en UTC avant d’être enregistré', function () {
    $local = HeureLocale::versLocal(utc('2026-12-07 23:30:00'));

    // Eloquent écrit l'heure affichée sans conversion : d'où la règle « ->utc() ».
    expect((new Utilisateur)->fromDateTime($local))->toBe('2026-12-08 00:30:00')
        ->and((new Utilisateur)->fromDateTime($local->utc()))->toBe('2026-12-07 23:30:00');
});

it('date une adhésion au jour de Douala, même entre 00h00 et 01h00', function () {
    $this->travelTo(utc('2026-12-07 23:30:00')); // 00h30 le 8 à Douala
    preparerCatalogue();
    $etablissement = creerEcole();
    $utilisateur = Utilisateur::factory()->deLEcole($etablissement)->create();

    ecole()->dans($etablissement->id, fn () => app(AjouterMembre::class)->executer($utilisateur, 'professeur', null));

    $ligne = DB::table('etablissement_utilisateurs')->where('utilisateur_id', $utilisateur->id)->first();

    expect($ligne->date_debut)->toBe('2026-12-08')
        ->and($ligne->created_at)->toBe('2026-12-07 23:30:00');
});
