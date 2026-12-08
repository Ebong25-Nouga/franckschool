<?php

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Socle\BaseDeDonnees\InsertionIdempotente;
use Illuminate\Database\QueryException;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;

/*
 * Remplaçant de insertOrIgnore : seul le doublon attendu est toléré, toute autre
 * erreur remonte (audit technique, constat R3).
 */

beforeEach(function () {
    preparerCatalogue();
    $this->ecole = creerEcole();
    $this->utilisateur = Utilisateur::factory()->deLEcole($this->ecole)->create();
    $this->cle = fn (string $type = 'professeur') => [
        'etablissement_id' => $this->ecole->id,
        'utilisateur_id' => $this->utilisateur->id,
        'type_compte' => $type,
    ];
});

it('insère une ligne valide et le signale', function () {
    expect(InsertionIdempotente::inserer('etablissement_utilisateurs', ($this->cle)(), ['statut' => 'actif']))->toBeTrue()
        ->and(DB::table('etablissement_utilisateurs')->where(($this->cle)())->count())->toBe(1);
});

it('laisse intacte une ligne déjà présente, sans erreur', function () {
    InsertionIdempotente::inserer('etablissement_utilisateurs', ($this->cle)(), ['statut' => 'desactive']);

    $deuxieme = InsertionIdempotente::inserer('etablissement_utilisateurs', ($this->cle)(), ['statut' => 'actif']);

    expect($deuxieme)->toBeFalse()
        ->and(DB::table('etablissement_utilisateurs')->where(($this->cle)())->count())->toBe(1)
        ->and(DB::table('etablissement_utilisateurs')->where(($this->cle)())->value('statut'))->toBe('desactive');
});

it('fait remonter une clé étrangère violée', function () {
    InsertionIdempotente::inserer('etablissement_utilisateurs', [
        'etablissement_id' => $this->ecole->id,
        'utilisateur_id' => 999999,
        'type_compte' => 'professeur',
    ]);
})->throws(QueryException::class, 'foreign key constraint fails');

it('fait remonter une contrainte CHECK violée', function () {
    InsertionIdempotente::inserer('etablissement_utilisateurs', ($this->cle)('directeur'));
})->throws(QueryException::class, 'chk_etab_util_type');

it('fait remonter un doublon sur un autre index unique que celui attendu', function () {
    Utilisateur::factory()->deLEcole($this->ecole)->create(['email' => 'deja@ecole.cm']);

    // La ligne cherchée (ce téléphone) n'existe pas, mais l'e-mail est déjà pris.
    InsertionIdempotente::inserer('utilisateurs', ['etablissement_id' => $this->ecole->id, 'telephone' => '+237699111222'], [
        'nom' => 'X', 'prenom' => 'Y', 'email' => 'deja@ecole.cm', 'password' => 'x',
    ]);
})->throws(UniqueConstraintViolationException::class, 'uq_utilisateurs_ecole_email_actif');

it('tolère une ligne créée au même moment par une autre demande', function () {
    // Une seconde connexion joue l'autre demande : elle enregistre la même ligne
    // juste après notre vérification et juste avant notre insertion.
    config(['database.connections.concurrente' => config('database.connections.mysql')]);
    $autreDemande = DB::connection('concurrente');
    $cle = ['key' => 'essai-concurrence'];
    $fait = false;

    DB::listen(function ($requete) use (&$fait, $autreDemande, $cle) {
        if (! $fait && str_contains($requete->sql, 'from `cache`')) {
            $fait = true;
            $autreDemande->table('cache')->insert($cle + ['value' => 'autre', 'expiration' => 0]);
        }
    });

    // La ligne de l'autre connexion est hors de la transaction du test : on la retire
    // une fois cette transaction annulée (sinon son verrou bloque la suppression).
    $this->beforeApplicationDestroyed(function () use ($autreDemande, $cle) {
        $autreDemande->table('cache')->where($cle)->delete();
        $autreDemande->disconnect();
    });

    $cree = InsertionIdempotente::inserer('cache', $cle, ['value' => 'nous', 'expiration' => 0]);

    expect($cree)->toBeFalse()
        ->and($fait)->toBeTrue()
        ->and(DB::table('cache')->where($cle)->sharedLock()->value('value'))->toBe('autre');
});
