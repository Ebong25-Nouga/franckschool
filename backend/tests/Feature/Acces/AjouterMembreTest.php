<?php

use App\Domaines\Acces\Actions\AjouterMembre;
use App\Domaines\Acces\Modeles\Role;
use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Etablissement\Modeles\Etablissement;
use Illuminate\Database\Eloquent\ModelNotFoundException;
use Illuminate\Database\QueryException;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/*
 * AjouterMembre : idempotent pour les doublons, mais toute vraie erreur remonte
 * et la transaction annule tout (audit technique, constat R3).
 */

beforeEach(function () {
    preparerCatalogue();
    $this->a = creerEcole();
    $this->b = creerEcole();
    $this->auteur = Utilisateur::factory()->deLEcole($this->a)->create();
});

function ajouter(int $ecoleId, Utilisateur $u, string $type, ?Utilisateur $auteur = null): void
{
    ecole()->dans($ecoleId, fn () => app(AjouterMembre::class)->executer($u, $type, $auteur));
}

function comptesDe(Utilisateur $u): Collection
{
    return DB::table('etablissement_utilisateurs')->where('utilisateur_id', $u->id)->get();
}

function rolesDe(Utilisateur $u): Collection
{
    return DB::table('utilisateur_roles')->where('utilisateur_id', $u->id)->get();
}

it('crée le compte et le rôle de l\'école courante', function () {
    $u = Utilisateur::factory()->deLEcole($this->a)->create();

    ajouter($this->a->id, $u, 'secretaire', $this->auteur);

    $compte = comptesDe($u)->sole();
    $role = rolesDe($u)->sole();
    $roleSecretaireA = ecole()->dans($this->a->id, fn () => Role::where('code', 'secretaire')->value('id'));

    expect($compte->etablissement_id)->toBe($this->a->id)
        ->and($compte->type_compte)->toBe('secretaire')
        ->and($compte->statut)->toBe('actif')
        ->and($compte->cree_par)->toBe($this->auteur->id)
        ->and($role->etablissement_id)->toBe($this->a->id)
        ->and($role->role_id)->toBe($roleSecretaireA)
        ->and($role->attribue_par)->toBe($this->auteur->id);
});

it('peut être appelée deux fois sans doublon ni erreur', function () {
    $u = Utilisateur::factory()->deLEcole($this->a)->create();

    ajouter($this->a->id, $u, 'professeur');
    $avant = comptesDe($u)->sole();

    ajouter($this->a->id, $u, 'professeur', $this->auteur);

    expect(comptesDe($u))->toHaveCount(1)
        ->and(rolesDe($u))->toHaveCount(1)
        ->and(comptesDe($u)->sole()->cree_par)->toBe($avant->cree_par);
});

it('ne réactive pas en silence un compte désactivé', function () {
    $u = Utilisateur::factory()->deLEcole($this->a)->create();
    ajouter($this->a->id, $u, 'secretaire');
    DB::table('etablissement_utilisateurs')->where('utilisateur_id', $u->id)->update(['statut' => 'desactive']);

    ajouter($this->a->id, $u, 'secretaire');

    expect(comptesDe($u)->sole()->statut)->toBe('desactive');
});

it('accepte la même personne comme professeur et parent dans son école', function () {
    $u = Utilisateur::factory()->deLEcole($this->a)->create();

    ajouter($this->a->id, $u, 'professeur');
    ajouter($this->a->id, $u, 'parent');

    expect(comptesDe($u))->toHaveCount(2)
        ->and(rolesDe($u))->toHaveCount(2)
        ->and(rolesDe($u)->pluck('etablissement_id')->unique()->all())->toBe([$this->a->id]);
});

it('refuse de donner un accès dans une autre école que celle du compte (décision 066)', function () {
    $u = Utilisateur::factory()->deLEcole($this->a)->create();

    expect(fn () => ajouter($this->b->id, $u, 'professeur'))
        ->toThrow(LogicException::class, 'appartient à une autre école');

    expect(comptesDe($u))->toHaveCount(0);
});

it('fait refuser par MySQL un accès, un rôle ou un droit hors de l\'école du compte', function () {
    $u = Utilisateur::factory()->deLEcole($this->a)->create();
    $roleB = ecole()->dans($this->b->id, fn () => Role::where('code', 'professeur')->value('id'));
    $permission = DB::table('permissions')->where('portee', 'etablissement')->value('id');
    $lignes = [
        'etablissement_utilisateurs' => ['type_compte' => 'professeur', 'statut' => 'actif'],
        'utilisateur_roles' => ['role_id' => $roleB],
        'utilisateur_permissions' => ['permission_id' => $permission],
    ];

    foreach ($lignes as $table => $ligne) {
        expect(fn () => DB::table($table)->insert(['etablissement_id' => $this->b->id, 'utilisateur_id' => $u->id] + $ligne))
            ->toThrow(QueryException::class, "fk_{$table}_compte_meme_ecole");
    }
});

it('fait remonter un utilisateur inconnu et n\'écrit rien', function () {
    $fantome = Utilisateur::factory()->deLEcole($this->a)->make();
    $fantome->id = 999999;

    expect(fn () => ajouter($this->a->id, $fantome, 'parent'))
        ->toThrow(QueryException::class, 'foreign key constraint fails');

    expect(DB::table('etablissement_utilisateurs')->count())->toBe(0)
        ->and(DB::table('utilisateur_roles')->count())->toBe(0);
});

it('fait remonter un auteur inconnu et n\'écrit rien', function () {
    $u = Utilisateur::factory()->deLEcole($this->a)->create();
    $fantome = Utilisateur::factory()->deLEcole($this->a)->make();
    $fantome->id = 999999;

    expect(fn () => ajouter($this->a->id, $u, 'parent', $fantome))
        ->toThrow(QueryException::class, 'etablissement_utilisateurs_cree_par_foreign');

    expect(comptesDe($u))->toHaveCount(0);
});

it('annule le compte déjà écrit si le rôle manque dans l\'école', function () {
    // École créée sans ses rôles modèles : le compte s'insère, puis le rôle est introuvable.
    $sansRoles = Etablissement::factory()->create();
    $u = Utilisateur::factory()->deLEcole($sansRoles)->create();

    expect(fn () => ajouter($sansRoles->id, $u, 'secretaire'))->toThrow(ModelNotFoundException::class);

    expect(comptesDe($u))->toHaveCount(0)
        ->and(rolesDe($u))->toHaveCount(0);
});

it('refuse un type de compte inconnu avant toute écriture', function () {
    $u = Utilisateur::factory()->deLEcole($this->a)->create();

    expect(fn () => ajouter($this->a->id, $u, 'directeur'))->toThrow(LogicException::class, 'Type de compte inconnu');

    expect(comptesDe($u))->toHaveCount(0);
});
