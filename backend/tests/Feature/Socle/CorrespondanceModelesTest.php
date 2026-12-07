<?php

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Providers\AppServiceProvider;
use Illuminate\Database\ClassMorphViolationException;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\Relation;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Laravel\Sanctum\PersonalAccessToken;

/*
 * Audit technique, constat R4 : les colonnes « *_type » des relations
 * polymorphiques contiennent un nom stable (« utilisateur »), pas le nom
 * complet de la classe PHP.
 */

it('active la correspondance obligatoire avec des noms stables', function () {
    expect(Relation::requiresMorphMap())->toBeTrue()
        ->and(Relation::morphMap())->toBe(AppServiceProvider::CORRESPONDANCE_MODELES)
        ->and((new Utilisateur)->getMorphClass())->toBe('utilisateur')
        ->and((new Etablissement)->getMorphClass())->toBe('etablissement');
});

it('n’utilise que des noms courts en minuscules, sans doublon de classe', function () {
    $correspondance = AppServiceProvider::CORRESPONDANCE_MODELES;

    foreach ($correspondance as $nom => $classe) {
        expect($nom)->toMatch('/^[a-z][a-z_]*$/')
            ->and(class_exists($classe))->toBeTrue()
            ->and(is_subclass_of($classe, Model::class))->toBeTrue();
    }

    expect(array_unique($correspondance))->toHaveCount(count($correspondance));
});

it('déclare chaque modèle du back-end dans la correspondance', function () {
    $modeles = collect(glob(app_path('Domaines/*/Modeles/*.php')))
        ->map(fn (string $fichier) => 'App\\'.str_replace(['/', '.php'], ['\\', ''], Str::after($fichier, app_path().'/')))
        ->filter(fn (string $classe) => is_subclass_of($classe, Model::class))
        ->sort()->values()->all();

    expect($modeles)->not->toBeEmpty()
        ->and($modeles)->toEqualCanonicalizing(array_values(AppServiceProvider::CORRESPONDANCE_MODELES));
});

it('refuse un modèle absent de la correspondance', function () {
    $modeleNonDeclare = new class extends Model
    {
        protected $table = 'utilisateurs';
    };

    $modeleNonDeclare->getMorphClass();
})->throws(ClassMorphViolationException::class);

it('enregistre les jetons Sanctum avec le nom stable et les relit', function () {
    $utilisateur = Utilisateur::factory()->create();

    $jeton = $utilisateur->createToken('essai');

    expect(DB::table('personal_access_tokens')->where('id', $jeton->accessToken->id)->value('tokenable_type'))
        ->toBe('utilisateur');

    $retrouve = PersonalAccessToken::findToken($jeton->plainTextToken);

    expect($retrouve->tokenable)->toBeInstanceOf(Utilisateur::class)
        ->and($retrouve->tokenable->id)->toBe($utilisateur->id)
        ->and($utilisateur->tokens()->count())->toBe(1);
});

/** Jeton créé puis ramené à l'ancien format (nom complet de la classe). */
function ancienJeton(Utilisateur $utilisateur): array
{
    $jeton = $utilisateur->createToken('ancien');
    DB::table('personal_access_tokens')->where('id', $jeton->accessToken->id)
        ->update(['tokenable_type' => Utilisateur::class]);

    return [$jeton->accessToken->id, $jeton->plainTextToken];
}

it('ne sait plus lire un ancien jeton tant qu’il n’est pas converti', function () {
    [, $texte] = ancienJeton(Utilisateur::factory()->create());

    PersonalAccessToken::findToken($texte)->tokenable;
})->throws(ClassMorphViolationException::class);

it('ne modifie rien en simulation', function () {
    [$id] = ancienJeton(Utilisateur::factory()->create());

    $this->artisan('modeles:convertir-types')
        ->expectsOutputToContain('personal_access_tokens.tokenable_type : 1 ligne(s)')
        ->expectsOutputToContain('Relancer avec --appliquer')
        ->assertSuccessful();

    expect(DB::table('personal_access_tokens')->where('id', $id)->value('tokenable_type'))
        ->toBe(Utilisateur::class);
});

it('convertit les anciens jetons sans perte et une seule fois', function () {
    $utilisateur = Utilisateur::factory()->create();
    [$id, $texte] = ancienJeton($utilisateur);
    $recent = $utilisateur->createToken('recent');
    $avant = DB::table('personal_access_tokens')->orderBy('id')->get();

    $this->artisan('modeles:convertir-types', ['--appliquer' => true])
        ->expectsOutputToContain('1 ligne(s) converties')
        ->assertSuccessful();

    $apres = DB::table('personal_access_tokens')->orderBy('id')->get();
    expect($apres)->toHaveCount($avant->count())
        ->and($apres->pluck('token'))->toEqual($avant->pluck('token'))
        ->and($apres->pluck('tokenable_id'))->toEqual($avant->pluck('tokenable_id'))
        ->and($apres->pluck('tokenable_type')->unique()->all())->toBe(['utilisateur'])
        ->and(PersonalAccessToken::findToken($texte)->tokenable->id)->toBe($utilisateur->id)
        ->and(PersonalAccessToken::findToken($recent->plainTextToken)->tokenable->id)->toBe($utilisateur->id)
        ->and($utilisateur->tokens()->count())->toBe(2);

    $this->artisan('modeles:convertir-types', ['--appliquer' => true])
        ->expectsOutputToContain('Aucune valeur à convertir')
        ->assertSuccessful();
});

it('signale une valeur inconnue sans la modifier ni la supprimer', function () {
    $jeton = Utilisateur::factory()->create()->createToken('inconnu');
    DB::table('personal_access_tokens')->where('id', $jeton->accessToken->id)
        ->update(['tokenable_type' => 'App\\Models\\User']);

    $this->artisan('modeles:convertir-types', ['--appliquer' => true])
        ->expectsOutputToContain('inconnu : laissé tel quel')
        ->assertFailed();

    expect(DB::table('personal_access_tokens')->where('id', $jeton->accessToken->id)->value('tokenable_type'))
        ->toBe('App\\Models\\User');
});

it('prépare les notifications en base avec le nom stable', function () {
    $relation = (new Utilisateur)->notifications();

    expect($relation->getMorphType())->toBe('notifiable_type')
        ->and($relation->getMorphClass())->toBe('utilisateur');
});
