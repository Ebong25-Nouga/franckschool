<?php

use App\Domaines\Acces\Actions\AjouterMembre;
use App\Domaines\Acces\DroitsEffectifs;
use App\Domaines\Acces\Modeles\Role;
use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Etablissement\Modeles\Etablissement;
use Carbon\CarbonImmutable;
use Illuminate\Database\Query\Builder;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;

/*
 * Audit technique, constat R6 : règles d'accès (école pas à jour, compte bloqué,
 * deux comptes dans la même école), permissions directes et héritées, Super Admin,
 * séparation des écoles, nombre de requêtes SQL et absence de droits périmés.
 */

beforeEach(function () {
    preparerCatalogue();
    $this->a = creerEcole();
    $this->b = creerEcole();
});

function membre(Etablissement $ecole, string $type, ?Utilisateur $u = null): Utilisateur
{
    $u ??= Utilisateur::factory()->deLEcole($ecole)->create();
    ecole()->dans($ecole->id, fn () => app(AjouterMembre::class)->executer($u, $type));

    return $u;
}

function cocher(Utilisateur $u, Etablissement $ecole, string $code): void
{
    DB::table('utilisateur_permissions')->insert([
        'etablissement_id' => $ecole->id,
        'utilisateur_id' => $u->id,
        'permission_id' => DB::table('permissions')->where('code', $code)->value('id'),
    ]);
}

function compte(Utilisateur $u, Etablissement $ecole, string $type): Builder
{
    return DB::table('etablissement_utilisateurs')
        ->where('utilisateur_id', $u->id)->where('etablissement_id', $ecole->id)->where('type_compte', $type);
}

function superAdmin(): Utilisateur
{
    return Utilisateur::factory()->superAdmin()->create();
}

/** Permission de plateforme créée pour le test (le catalogue n'en contient pas encore). */
function permissionPlateforme(): string
{
    DB::table('permissions')->insert(['code' => 'plateforme.ecoles', 'module' => 'plateforme', 'libelle' => 'Gérer les écoles', 'portee' => 'plateforme']);

    return 'plateforme.ecoles';
}

/** Nombre de requêtes SQL exécutées par $action. */
function requetes(Closure $action): int
{
    DB::flushQueryLog();
    DB::enableQueryLog();
    $action();
    $nombre = count(DB::getQueryLog());
    DB::disableQueryLog();

    return $nombre;
}

// ── École pas à jour : tous ses comptes sont bloqués ───────────────────────

it('bloque tous les comptes d’une école qui n’est pas active', function (string $statut) {
    $admin = membre($this->a, 'administrateur');
    $secretaire = membre($this->a, 'secretaire');
    cocher($secretaire, $this->a, 'caisse');
    $professeur = membre($this->a, 'professeur');
    $parent = membre($this->a, 'parent');

    expect($admin->aLaPermission('caisse', $this->a->id))->toBeTrue()
        ->and($secretaire->aLaPermission('caisse', $this->a->id))->toBeTrue();

    $this->a->forceFill(['statut' => $statut])->save();

    expect($admin->aLaPermission('caisse', $this->a->id))->toBeFalse()
        ->and($secretaire->aLaPermission('caisse', $this->a->id))->toBeFalse();

    foreach ([$admin, $secretaire, $professeur, $parent] as $u) {
        expect($u->estMembreDe($this->a->id))->toBeFalse();
    }
})->with(['suspendu', 'archive']);

it('bloque une école supprimée et rouvre l’accès quand elle redevient active', function () {
    $admin = membre($this->a, 'administrateur');

    $this->a->delete();
    expect($admin->aLaPermission('caisse', $this->a->id))->toBeFalse();

    $this->a->restore();
    $this->a->forceFill(['statut' => 'suspendu'])->save();
    expect($admin->aLaPermission('caisse', $this->a->id))->toBeFalse();

    $this->a->forceFill(['statut' => 'actif'])->save();
    expect($admin->aLaPermission('caisse', $this->a->id))->toBeTrue()
        ->and($admin->estMembreDe($this->a->id))->toBeTrue();
});

it('ne touche pas aux autres écoles quand une école est bloquée', function () {
    $admin = membre($this->a, 'administrateur');
    $adminB = membre($this->b, 'administrateur');

    $this->a->forceFill(['statut' => 'suspendu'])->save();

    expect($admin->aLaPermission('caisse', $this->a->id))->toBeFalse()
        ->and($adminB->aLaPermission('caisse', $this->b->id))->toBeTrue();
});

// ── Comptes : actif, désactivé, bloqué, supprimé ───────────────────────────

it('retire les droits d’un compte retiré de l’école par la secrétaire', function () {
    $professeur = membre($this->a, 'professeur');
    expect($professeur->estMembreDe($this->a->id))->toBeTrue();

    compte($professeur, $this->a, 'professeur')->update(['statut' => 'desactive']);

    expect($professeur->estMembreDe($this->a->id))->toBeFalse()
        ->and(compte($professeur, $this->a, 'professeur')->exists())->toBeTrue();
});

it('retire tous les droits pendant un blocage temporaire, puis les rend', function () {
    $admin = membre($this->a, 'administrateur');
    $this->travelTo(CarbonImmutable::parse('2026-12-07 10:00:00', 'UTC'));

    $admin->forceFill(['bloque_jusqu_au' => CarbonImmutable::parse('2026-12-07 10:15:00', 'UTC')])->save();
    expect($admin->aLaPermission('caisse', $this->a->id))->toBeFalse()
        ->and($admin->estMembreDe($this->a->id))->toBeFalse();

    $this->travelTo(CarbonImmutable::parse('2026-12-07 10:15:01', 'UTC'));
    expect($admin->aLaPermission('caisse', $this->a->id))->toBeTrue()
        ->and($admin->estMembreDe($this->a->id))->toBeTrue();
});

it('ne donne aucun droit à un utilisateur désactivé ou supprimé', function () {
    $admin = membre($this->a, 'administrateur');
    $autre = membre($this->a, 'administrateur');

    $admin->forceFill(['statut' => 'desactive'])->save();
    $autre->delete();

    expect($admin->aLaPermission('caisse', $this->a->id))->toBeFalse()
        ->and($autre->aLaPermission('caisse', $this->a->id))->toBeFalse()
        ->and($autre->estMembreDe($this->a->id))->toBeFalse();
});

// ── Permissions directes et héritées ───────────────────────────────────────

it('donne les droits hérités du rôle et les droits cochés un par un', function () {
    $admin = membre($this->a, 'administrateur');
    $secretaire = membre($this->a, 'secretaire');
    cocher($secretaire, $this->a, 'caisse');
    $professeur = membre($this->a, 'professeur');

    expect($admin->aLaPermission('notes.valider', $this->a->id))->toBeTrue()
        ->and($admin->aLaPermission('caisse', $this->a->id))->toBeTrue()
        ->and($secretaire->aLaPermission('caisse', $this->a->id))->toBeTrue()
        ->and($secretaire->aLaPermission('eleves', $this->a->id))->toBeFalse()
        ->and($secretaire->aLaPermission('notes.valider', $this->a->id))->toBeFalse()
        ->and($professeur->aLaPermission('caisse', $this->a->id))->toBeFalse()
        ->and($admin->aLaPermission('code.inconnu', $this->a->id))->toBeFalse();
});

it('ne donne pas les droits de secrétaire par le compte parent', function () {
    $mme = membre($this->a, 'secretaire');
    membre($this->a, 'parent', $mme);
    cocher($mme, $this->a, 'caisse');
    expect($mme->aLaPermission('caisse', $this->a->id))->toBeTrue();

    compte($mme, $this->a, 'secretaire')->update(['statut' => 'desactive']);

    expect($mme->aLaPermission('caisse', $this->a->id))->toBeFalse()
        ->and($mme->estMembreDe($this->a->id))->toBeTrue(); // reste parent
});

it('ne donne pas les droits d’administrateur par un compte professeur', function () {
    $u = membre($this->a, 'administrateur');
    membre($this->a, 'professeur', $u);

    compte($u, $this->a, 'administrateur')->update(['statut' => 'desactive']);

    expect($u->aLaPermission('notes.valider', $this->a->id))->toBeFalse()
        ->and($u->estMembreDe($this->a->id))->toBeTrue();
});

it('n’accorde un rôle personnalisé qu’avec un compte de travail valide', function () {
    $roleId = DB::table('roles')->insertGetId(['etablissement_id' => $this->a->id, 'code' => 'econome', 'nom' => 'Économe']);
    DB::table('role_permissions')->insert(['role_id' => $roleId, 'permission_id' => DB::table('permissions')->where('code', 'depenses')->value('id')]);
    $secretaire = membre($this->a, 'secretaire');
    $parent = membre($this->a, 'parent');
    foreach ([$secretaire, $parent] as $u) {
        DB::table('utilisateur_roles')->insert(['etablissement_id' => $this->a->id, 'utilisateur_id' => $u->id, 'role_id' => $roleId]);
    }

    expect($secretaire->aLaPermission('depenses', $this->a->id))->toBeTrue()
        ->and($parent->aLaPermission('depenses', $this->a->id))->toBeFalse();
});

// ── Super Administrateur ───────────────────────────────────────────────────

it('donne au Super Admin les droits de plateforme, même si une école est bloquée', function () {
    $code = permissionPlateforme();
    $super = superAdmin();
    $admin = membre($this->a, 'administrateur');
    $this->a->forceFill(['statut' => 'suspendu'])->save();

    expect($super->aLaPermission($code))->toBeTrue()
        ->and($super->aLaPermission($code, $this->a->id))->toBeTrue()
        ->and($super->aLaPermission('caisse', $this->a->id))->toBeFalse()
        ->and($admin->aLaPermission($code, $this->a->id))->toBeFalse();
});

it('ne donne jamais au Super Admin les droits d’une école : il n’y a pas de compte (décision 066)', function () {
    $super = superAdmin();

    expect(fn () => membre($this->a, 'administrateur', $super))
        ->toThrow(LogicException::class, 'appartient à une autre école');

    expect($super->aLaPermission('caisse', $this->a->id))->toBeFalse()
        ->and($super->estMembreDe($this->a->id))->toBeFalse();
});

it('retire tout au Super Admin bloqué ou désactivé', function () {
    $code = permissionPlateforme();
    $super = superAdmin();

    $super->forceFill(['bloque_jusqu_au' => now()->addMinutes(15)])->save();
    expect($super->aLaPermission($code))->toBeFalse();

    $super->forceFill(['bloque_jusqu_au' => null, 'statut' => 'desactive'])->save();
    expect($super->aLaPermission($code))->toBeFalse();
});

// ── Séparation des écoles ──────────────────────────────────────────────────

it('ne laisse passer aucun droit d’une école à l’autre', function () {
    $admin = membre($this->a, 'administrateur');
    $secretaire = membre($this->a, 'secretaire');
    cocher($secretaire, $this->a, 'caisse');
    // Même personne inscrite aussi dans l'école B : un autre compte (décision 066).
    $memePersonneB = membre($this->b, 'parent', Utilisateur::factory()->deLEcole($this->b)
        ->create(['email' => $secretaire->email, 'telephone' => $secretaire->telephone]));

    // Les deux écoles sont calculées dans la même requête : mémoire séparée.
    expect($admin->aLaPermission('caisse', $this->a->id))->toBeTrue()
        ->and($admin->aLaPermission('caisse', $this->b->id))->toBeFalse()
        ->and($secretaire->aLaPermission('caisse', $this->a->id))->toBeTrue()
        ->and($secretaire->aLaPermission('caisse', $this->b->id))->toBeFalse()
        ->and($admin->aLaPermission('caisse'))->toBeFalse()
        ->and($admin->estMembreDe($this->b->id))->toBeFalse()
        ->and($memePersonneB->aLaPermission('caisse', $this->b->id))->toBeFalse()
        ->and($memePersonneB->aLaPermission('caisse', $this->a->id))->toBeFalse()
        ->and($secretaire->estMembreDe($this->b->id))->toBeFalse();
});

it('ignore un rôle d’une autre école même inscrit à tort', function () {
    $roleAdminB = ecole()->dans($this->b->id, fn () => DB::table('roles')->where('etablissement_id', $this->b->id)->where('code', 'admin_etablissement')->value('id'));
    $u = membre($this->a, 'administrateur');
    compte($u, $this->a, 'administrateur')->update(['statut' => 'desactive']);
    membre($this->a, 'secretaire', $u);

    // La clé étrangère composite refuse déjà ce rôle d'une autre école.
    expect(fn () => DB::table('utilisateur_roles')->insert(['etablissement_id' => $this->a->id, 'utilisateur_id' => $u->id, 'role_id' => $roleAdminB]))
        ->toThrow(QueryException::class);
    expect($u->aLaPermission('notes.valider', $this->a->id))->toBeFalse();
});

// ── Performances ───────────────────────────────────────────────────────────

it('calcule les droits d’une école en 2 requêtes, puis 0', function () {
    $secretaire = membre($this->a, 'secretaire');
    cocher($secretaire, $this->a, 'caisse');
    app(DroitsEffectifs::class)->oublier();

    $premiere = requetes(fn () => $secretaire->aLaPermission('caisse', $this->a->id));
    $suivantes = requetes(function () use ($secretaire) {
        foreach (['caisse', 'eleves', 'notes.valider', 'depenses', 'caisse'] as $code) {
            $secretaire->aLaPermission($code, $this->a->id);
        }
        $secretaire->estMembreDe($this->a->id) || throw new LogicException;
    });

    expect($premiere)->toBe(2)->and($suivantes)->toBe(0);
});

it('ne fait aucune requête pour un compte inutilisable ou sans école', function () {
    $admin = membre($this->a, 'administrateur');
    app(DroitsEffectifs::class)->oublier();

    expect(requetes(fn () => $admin->aLaPermission('caisse')))->toBe(0);

    $admin->forceFill(['statut' => 'desactive']);
    expect(requetes(fn () => $admin->aLaPermission('caisse', $this->a->id)))->toBe(0);
});

it('fait 1 requête pour un compte sans accès à l’école', function () {
    $etranger = membre($this->b, 'administrateur');
    app(DroitsEffectifs::class)->oublier();

    expect(requetes(fn () => $etranger->aLaPermission('caisse', $this->a->id)))->toBe(1)
        ->and(requetes(fn () => $etranger->aLaPermission('eleves', $this->a->id)))->toBe(0);
});

// ── Jamais de droit périmé ─────────────────────────────────────────────────

it('prend en compte tout de suite un droit coché ou retiré', function () {
    $secretaire = membre($this->a, 'secretaire');
    expect($secretaire->aLaPermission('caisse', $this->a->id))->toBeFalse();

    cocher($secretaire, $this->a, 'caisse');
    expect($secretaire->aLaPermission('caisse', $this->a->id))->toBeTrue();

    DB::table('utilisateur_permissions')->where('utilisateur_id', $secretaire->id)->delete();
    expect($secretaire->aLaPermission('caisse', $this->a->id))->toBeFalse();
});

it('prend en compte tout de suite un rôle modifié ou retiré', function () {
    $admin = membre($this->a, 'administrateur');
    $role = ecole()->dans($this->a->id, fn () => Role::where('code', 'admin_etablissement')->firstOrFail());
    expect($admin->aLaPermission('caisse', $this->a->id))->toBeTrue();

    $role->permissions()->detach(DB::table('permissions')->where('code', 'caisse')->value('id'));
    expect($admin->aLaPermission('caisse', $this->a->id))->toBeFalse()
        ->and($admin->aLaPermission('eleves', $this->a->id))->toBeTrue();

    DB::table('utilisateur_roles')->where('utilisateur_id', $admin->id)->delete();
    expect($admin->aLaPermission('eleves', $this->a->id))->toBeFalse();
});

it('oublie les droits calculés dans une transaction annulée', function () {
    $secretaire = membre($this->a, 'secretaire');

    try {
        DB::transaction(function () use ($secretaire) {
            cocher($secretaire, $this->a, 'caisse');
            expect($secretaire->aLaPermission('caisse', $this->a->id))->toBeTrue();

            throw new RuntimeException('annulation');
        });
    } catch (RuntimeException) {
    }

    expect($secretaire->aLaPermission('caisse', $this->a->id))->toBeFalse();
});

it('reconnaît les écritures qui touchent une table de droits', function (string $sql, bool $attendu) {
    expect(DroitsEffectifs::requeteModifieLesDroits($sql))->toBe($attendu);
})->with([
    ['insert into `utilisateur_permissions` (`x`) values (?)', true],
    ['update `etablissements` set `statut` = ?', true],
    ['delete from `utilisateur_roles` where `id` = ?', true],
    ['delete `role_permissions` from `role_permissions`', true],
    ['select * from `utilisateur_permissions`', false],
    ['insert into `cache` (`key`) values (?)', false],
    ['update `sessions` set `payload` = ?', false],
]);
