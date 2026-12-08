<?php

use App\Domaines\Acces\Actions\AjouterMembre;
use App\Domaines\Acces\Modeles\Role;
use App\Domaines\Acces\Modeles\Utilisateur;
use Database\Seeders\PermissionsSeeder;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;

beforeEach(fn () => preparerCatalogue());

function donnerPermission(Utilisateur $u, int $etablissementId, string $code): void
{
    DB::table('utilisateur_permissions')->insert([
        'etablissement_id' => $etablissementId,
        'utilisateur_id' => $u->id,
        'permission_id' => DB::table('permissions')->where('code', $code)->value('id'),
    ]);
}

it('installe le même catalogue que l\'écran « Utilisateurs et droits »', function () {
    $secretaire = collect(PermissionsSeeder::SECRETAIRE)->flatMap(fn ($d) => array_keys($d))->sort()->values()->all();

    // Les cases à cocher de React et les permissions du serveur doivent rester identiques.
    preg_match_all("/\\{ code: '([a-z_]+)'/", file_get_contents(base_path('../frontend/src/lib/permissions.ts')), $m);
    $react = collect($m[1])->sort()->values()->all();

    expect($secretaire)->toBe($react)->toHaveCount(20)
        ->and(DB::table('permissions')->count())->toBe(20 + count(PermissionsSeeder::ADMINISTRATEUR));
});

it('copie les 4 rôles modèles dans chaque nouvelle école', function () {
    $a = creerEcole();
    $b = creerEcole();

    foreach ([$a, $b] as $e) {
        $codes = ecole()->dans($e->id, fn () => Role::orderBy('code')->pluck('code')->all());
        expect($codes)->toBe(['admin_etablissement', 'parent', 'professeur', 'secretaire']);
    }

    expect(Role::modeles()->count())->toBe(4);
});

it('refuse deux rôles modèles avec le même code', function () {
    DB::table('roles')->insert(['etablissement_id' => null, 'code' => 'secretaire', 'nom' => 'Doublon']);
})->throws(QueryException::class, 'uq_roles_etab_code');

it('donne tous les droits de l\'école à l\'administrateur, et seulement dans son école', function () {
    $a = creerEcole();
    $b = creerEcole();
    $admin = Utilisateur::factory()->deLEcole($a)->create();

    ecole()->dans($a->id, fn () => app(AjouterMembre::class)->executer($admin, 'administrateur'));

    expect($admin->aLaPermission('notes.valider', $a->id))->toBeTrue()
        ->and($admin->aLaPermission('caisse', $a->id))->toBeTrue()
        ->and($admin->aLaPermission('notes.valider', $b->id))->toBeFalse()
        ->and($admin->aLaPermission('notes.valider'))->toBeFalse();
});

it('ne donne à la secrétaire que les droits cochés pour elle, dans son école', function () {
    $a = creerEcole();
    $b = creerEcole();
    $nadine = Utilisateur::factory()->deLEcole($a)->create();

    ecole()->dans($a->id, fn () => app(AjouterMembre::class)->executer($nadine, 'secretaire'));
    expect($nadine->aLaPermission('caisse', $a->id))->toBeFalse();

    donnerPermission($nadine, $a->id, 'caisse');

    expect($nadine->aLaPermission('caisse', $a->id))->toBeTrue()
        ->and($nadine->aLaPermission('eleves', $a->id))->toBeFalse()
        ->and($nadine->aLaPermission('remboursements.approuver', $a->id))->toBeFalse()
        ->and($nadine->aLaPermission('caisse', $b->id))->toBeFalse();
});

it('retire tous les droits quand le compte ou le rattachement à l\'école est désactivé', function () {
    $a = creerEcole();
    $admin = Utilisateur::factory()->deLEcole($a)->create();
    ecole()->dans($a->id, fn () => app(AjouterMembre::class)->executer($admin, 'administrateur'));

    DB::table('etablissement_utilisateurs')->where('utilisateur_id', $admin->id)->update(['statut' => 'desactive']);
    expect($admin->aLaPermission('caisse', $a->id))->toBeFalse();

    DB::table('etablissement_utilisateurs')->where('utilisateur_id', $admin->id)->update(['statut' => 'actif']);
    $admin->forceFill(['statut' => 'desactive'])->save();
    expect($admin->aLaPermission('caisse', $a->id))->toBeFalse();
});

it('ne donne au Super Admin aucun droit d\'école sans compte dans cette école', function () {
    $a = creerEcole();
    $super = Utilisateur::factory()->superAdmin()->create();

    expect($super->aLaPermission('caisse', $a->id))->toBeFalse();
});

it('refuse une permission inconnue', function () {
    $a = creerEcole();
    $admin = Utilisateur::factory()->deLEcole($a)->create();
    ecole()->dans($a->id, fn () => app(AjouterMembre::class)->executer($admin, 'administrateur'));

    expect($admin->aLaPermission('tout.faire', $a->id))->toBeFalse();
});
