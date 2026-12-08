<?php

use App\Domaines\Acces\Modeles\Role;
use App\Domaines\Acces\Modeles\Utilisateur;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;

/*
 * Une école ne doit jamais voir ni toucher les données d'une autre (audit § 3.1).
 * Deux protections indépendantes sont testées : le filtre de Laravel et MySQL lui-même.
 */

beforeEach(function () {
    preparerCatalogue();
    $this->a = creerEcole(['nom' => 'École A']);
    $this->b = creerEcole(['nom' => 'École B']);
});

it('ne montre que les rôles de l\'école courante', function () {
    $idsA = ecole()->dans($this->a->id, fn () => Role::pluck('etablissement_id')->unique()->all());

    expect($idsA)->toBe([$this->a->id]);
});

it('ne montre rien quand aucune école n\'est fixée', function () {
    expect(Role::count())->toBe(0)
        ->and(Role::find(Role::modeles()->value('id')))->toBeNull();
});

it('ne trouve pas un rôle d\'une autre école, même par son numéro', function () {
    $roleB = ecole()->dans($this->b->id, fn () => Role::where('code', 'secretaire')->first());

    $trouve = ecole()->dans($this->a->id, fn () => Role::find($roleB->id));

    expect($trouve)->toBeNull();
});

it('remplit l\'école tout seul à la création', function () {
    $role = ecole()->dans($this->a->id, fn () => Role::create(['code' => 'econome', 'nom' => 'Économe']));

    expect($role->etablissement_id)->toBe($this->a->id);
});

it('refuse de créer un rôle pour une autre école', function () {
    ecole()->dans($this->a->id, function () {
        $role = new Role(['code' => 'econome', 'nom' => 'Économe']);
        $role->etablissement_id = $this->b->id;
        $role->save();
    });
})->throws(LogicException::class, 'appartient à une autre école');

it('refuse de créer quand aucune école n\'est fixée', function () {
    Role::create(['code' => 'econome', 'nom' => 'Économe']);
})->throws(LogicException::class, 'Aucune école courante');

it('refuse de déplacer un rôle vers une autre école', function () {
    ecole()->dans($this->a->id, function () {
        $role = Role::where('code', 'secretaire')->first();
        $role->etablissement_id = $this->b->id;
        $role->save();
    });
})->throws(LogicException::class, 'Changement d\'école interdit');

it('laisse MySQL refuser un rôle de l\'école B attribué dans l\'école A', function () {
    $u = Utilisateur::factory()->deLEcole($this->a)->create();
    $roleB = ecole()->dans($this->b->id, fn () => Role::where('code', 'admin_etablissement')->first());

    // Même si le code de Laravel se trompait, la clé composite bloque l'enregistrement.
    DB::table('utilisateur_roles')->insert([
        'etablissement_id' => $this->a->id,
        'utilisateur_id' => $u->id,
        'role_id' => $roleB->id,
    ]);
})->throws(QueryException::class, 'fk_util_roles_role_meme_ecole');

it('laisse MySQL refuser un rôle modèle attribué directement dans une école', function () {
    $u = Utilisateur::factory()->deLEcole($this->a)->create();

    DB::table('utilisateur_roles')->insert([
        'etablissement_id' => $this->a->id,
        'utilisateur_id' => $u->id,
        'role_id' => Role::modeles()->value('id'),
    ]);
})->throws(QueryException::class, 'fk_util_roles_role_meme_ecole');

it('remet l\'école précédente après un travail dans une autre école, même en cas d\'erreur', function () {
    ecole()->fixer($this->a->id);

    try {
        ecole()->dans($this->b->id, fn () => throw new RuntimeException('panne'));
    } catch (RuntimeException) {
    }

    expect(ecole()->id())->toBe($this->a->id);
});
