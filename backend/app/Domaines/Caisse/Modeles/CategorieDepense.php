<?php

namespace App\Domaines\Caisse\Modeles;

use App\Socle\Ecole\AppartientAUneEcole;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\DB;

/**
 * Une catégorie de dépense de l'école : « Entretien », « Fournitures »…
 *
 * @property int $id
 * @property int $etablissement_id
 * @property string $code
 * @property string $nom
 * @property bool $actif
 * @property int $ordre
 */
class CategorieDepense extends Model
{
    use AppartientAUneEcole;

    /** Liste de départ de chaque école (la même que l'écran de démonstration). */
    public const PAR_DEFAUT = [
        'fournitures' => 'Fournitures',
        'entretien' => 'Entretien',
        'electricite_eau' => 'Électricité et eau',
        'transport' => 'Transport',
        'salaires_primes' => 'Salaires et primes',
        'communication' => 'Communication',
        'autre' => 'Autre',
    ];

    protected $table = 'categories_depenses';

    protected $fillable = ['code', 'nom', 'actif', 'ordre'];

    protected function casts(): array
    {
        return ['actif' => 'boolean', 'ordre' => 'integer'];
    }

    /**
     * Les catégories actives de l'école courante ; la liste de départ est
     * ajoutée la première fois (sans doublon, même à deux en même temps).
     *
     * @return Collection<int, CategorieDepense>
     */
    public static function actives(int $etablissementId): Collection
    {
        if (! static::query()->exists()) {
            $codes = array_keys(self::PAR_DEFAUT);
            DB::table('categories_depenses')->insertOrIgnore(array_map(fn (int $i, string $code) => [
                'etablissement_id' => $etablissementId, 'code' => $code, 'nom' => self::PAR_DEFAUT[$code], 'actif' => true,
                'ordre' => $i + 1, 'created_at' => now(), 'updated_at' => now(),
            ], array_keys($codes), $codes));
        }

        return static::where('actif', true)->orderBy('ordre')->orderBy('nom')->get();
    }
}
