<?php

use App\Domaines\Acces\Modeles\Role;
use App\Socle\Ecole\EcoleCourante;
use App\Socle\Ecole\EcoleDesTachesDeFond;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Foundation\Bus\Dispatchable;
use Illuminate\Support\Facades\DB;

/*
 * Trois trous fermés dans la séparation des écoles :
 * D — les écritures « en masse » ne peuvent pas déplacer une ligne vers une autre école ;
 * E — l'école d'une demande ne peut être fixée qu'une fois ;
 * F — une tâche de fond retrouve l'école dans laquelle elle a été lancée.
 */

/** Tâche de test : note l'école qu'elle voit et le nombre de rôles visibles. */
final class TacheTemoinEcole implements ShouldQueue
{
    use Dispatchable, Queueable;

    /** @var list<array{0: int|null, 1: int}> */
    public static array $vus = [];

    public function handle(EcoleCourante $ecole): void
    {
        self::$vus[] = [$ecole->id(), Role::count()];
    }
}

beforeEach(function () {
    preparerCatalogue();
    $this->a = creerEcole(['nom' => 'École A']);
    $this->b = creerEcole(['nom' => 'École B']);
    TacheTemoinEcole::$vus = [];
});

function nombreDeRolesDe(int $etablissementId): int
{
    return DB::table('roles')->where('etablissement_id', $etablissementId)->count();
}

// ─── D : écritures en masse ────────────────────────────────────────────────

it('refuse un changement d\'école fait en masse avec update()', function () {
    expect(fn () => ecole()->dans($this->a->id, fn () => Role::where('code', 'parent')->update(['etablissement_id' => $this->b->id])))
        ->toThrow(LogicException::class, 'Changement d\'école interdit');

    expect(DB::table('roles')->where('etablissement_id', $this->a->id)->where('code', 'parent')->exists())->toBeTrue();
});

it('refuse aussi le nom de colonne complet « roles.etablissement_id »', function () {
    expect(fn () => ecole()->dans($this->a->id, fn () => Role::query()->update(['roles.etablissement_id' => $this->b->id])))
        ->toThrow(LogicException::class, 'Changement d\'école interdit');
});

it('laisse modifier en masse les autres colonnes, seulement dans l\'école courante', function () {
    $modifies = ecole()->dans($this->a->id, fn () => Role::where('code', 'parent')->update(['nom' => 'Parents d\'élèves']));

    expect($modifies)->toBe(1)
        ->and(DB::table('roles')->where('etablissement_id', $this->b->id)->where('code', 'parent')->value('nom'))->not->toBe('Parents d\'élèves');
});

it('refuse de déplacer une ligne avec increment() ou decrement()', function () {
    ecole()->dans($this->a->id, function () {
        expect(fn () => Role::query()->increment('etablissement_id'))->toThrow(LogicException::class)
            ->and(fn () => Role::query()->decrement('etablissement_id'))->toThrow(LogicException::class)
            ->and(fn () => Role::query()->incrementEach(['etablissement_id' => 1]))->toThrow(LogicException::class);
    });

    expect(nombreDeRolesDe($this->a->id))->toBe(nombreDeRolesDe($this->b->id));
});

it('remplit etablissement_id avec l\'école courante dans une insertion en masse', function () {
    $avant = nombreDeRolesDe($this->a->id);

    ecole()->dans($this->a->id, fn () => Role::insert(['code' => 'econome', 'nom' => 'Économe']));

    expect(nombreDeRolesDe($this->a->id))->toBe($avant + 1)
        ->and(DB::table('roles')->where('code', 'econome')->value('etablissement_id'))->toBe($this->a->id);
});

it('refuse une insertion en masse dans une autre école', function () {
    $avant = nombreDeRolesDe($this->b->id);

    ecole()->dans($this->a->id, function () {
        expect(fn () => Role::insert(['code' => 'intrus', 'nom' => 'Intrus', 'etablissement_id' => $this->b->id]))
            ->toThrow(LogicException::class, 'appartient à une autre école')
            ->and(fn () => Role::insertOrIgnore([['code' => 'intrus', 'nom' => 'Intrus', 'etablissement_id' => $this->b->id]]))
            ->toThrow(LogicException::class)
            ->and(fn () => Role::query()->insertGetId(['code' => 'intrus', 'nom' => 'Intrus', 'etablissement_id' => $this->b->id]))
            ->toThrow(LogicException::class);
    });

    expect(nombreDeRolesDe($this->b->id))->toBe($avant)
        ->and(DB::table('roles')->where('code', 'intrus')->exists())->toBeFalse();
});

it('refuse une insertion en masse sans école courante', function () {
    expect(fn () => Role::insert(['code' => 'orphelin', 'nom' => 'Orphelin']))
        ->toThrow(LogicException::class, 'Aucune école courante');
});

it('laisse la plateforme (sansFiltre) choisir l\'école d\'une insertion', function () {
    ecole()->sansFiltre(fn () => Role::insert(['code' => 'plateforme', 'nom' => 'Ajout plateforme', 'etablissement_id' => $this->b->id]));

    expect(DB::table('roles')->where('code', 'plateforme')->value('etablissement_id'))->toBe($this->b->id);
});

it('n\'utilise jamais upsert() pour déplacer une ligne vers une autre école', function () {
    ecole()->dans($this->a->id, function () {
        // Sans liste de colonnes : la ligne existante est mise à jour, l'école ne bouge pas.
        Role::upsert([['code' => 'parent', 'nom' => 'Parent (modifié)']], ['etablissement_cle', 'code']);

        expect(fn () => Role::upsert([['code' => 'parent', 'nom' => 'X']], ['etablissement_cle', 'code'], ['etablissement_id']))
            ->toThrow(LogicException::class, 'Changement d\'école interdit')
            ->and(fn () => Role::upsert([['code' => 'parent', 'nom' => 'X', 'etablissement_id' => $this->b->id]], ['etablissement_cle', 'code']))
            ->toThrow(LogicException::class, 'appartient à une autre école');
    });

    expect(DB::table('roles')->where('etablissement_id', $this->a->id)->where('code', 'parent')->value('nom'))->toBe('Parent (modifié)')
        ->and(DB::table('roles')->where('etablissement_id', $this->b->id)->where('code', 'parent')->value('nom'))->not->toBe('Parent (modifié)');
});

// ─── E : l'école d'une demande est fixée une seule fois ────────────────────

it('refuse de changer l\'école une fois qu\'elle est fixée', function () {
    ecole()->fixer($this->a->id);

    expect(fn () => ecole()->fixer($this->b->id))->toThrow(LogicException::class, 'École déjà fixée');
    expect(ecole()->id())->toBe($this->a->id);
});

it('accepte de fixer deux fois la même école', function () {
    ecole()->fixer($this->a->id);
    ecole()->fixer($this->a->id);

    expect(ecole()->id())->toBe($this->a->id);
});

it('laisse la plateforme travailler un moment dans une autre école avec dans()', function () {
    ecole()->fixer($this->a->id);

    $vue = ecole()->dans($this->b->id, fn () => ecole()->id());

    expect($vue)->toBe($this->b->id)
        ->and(ecole()->id())->toBe($this->a->id);
});

// ─── F : les tâches de fond gardent leur école ─────────────────────────────

it('fait retrouver à chaque tâche de fond l\'école où elle a été lancée', function () {
    ecole()->dans($this->a->id, function () {
        TacheTemoinEcole::dispatch()->onConnection('database');
    });
    ecole()->dans($this->b->id, function () {
        TacheTemoinEcole::dispatch()->onConnection('database');
    });

    // Le travailleur part d'une mémoire vide, comme un vrai processus séparé.
    app()->forgetScopedInstances();
    $this->artisan('queue:work', ['connection' => 'database', '--stop-when-empty' => true, '--memory' => 1024])->assertSuccessful();

    expect(TacheTemoinEcole::$vus)->toBe([
        [$this->a->id, nombreDeRolesDe($this->a->id)],
        [$this->b->id, nombreDeRolesDe($this->b->id)],
    ]);
});

it('écrit l\'école dans la tâche au moment où elle est mise en file', function () {
    ecole()->dans($this->a->id, function () {
        TacheTemoinEcole::dispatch()->onConnection('database');
    });

    $charge = json_decode(DB::table('jobs')->value('payload'), true);

    expect($charge[EcoleDesTachesDeFond::CLE])->toBe($this->a->id);
});

it('ne montre aucune donnée d\'école à une tâche lancée hors de toute école', function () {
    TacheTemoinEcole::dispatch()->onConnection('database');

    app()->forgetScopedInstances();
    $this->artisan('queue:work', ['connection' => 'database', '--stop-when-empty' => true, '--memory' => 1024])->assertSuccessful();

    expect(TacheTemoinEcole::$vus)->toBe([[null, 0]]);
});

it('fonctionne aussi avec la file « sync » (tâche exécutée tout de suite)', function () {
    ecole()->dans($this->a->id, function () {
        TacheTemoinEcole::dispatch()->onConnection('sync');
    });

    expect(TacheTemoinEcole::$vus)->toBe([[$this->a->id, nombreDeRolesDe($this->a->id)]])
        ->and(ecole()->id())->toBeNull();
});
