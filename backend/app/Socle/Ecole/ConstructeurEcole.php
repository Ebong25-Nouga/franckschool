<?php

namespace App\Socle\Ecole;

use Illuminate\Database\Eloquent\Builder;
use LogicException;

/**
 * Constructeur de requêtes des modèles qui appartiennent à une école.
 *
 * Les gardes du trait AppartientAUneEcole (creating, updating) ne voient que les
 * modèles chargés un par un. Les écritures « en masse » (Role::where(...)->update(),
 * Role::insert(), upsert, increment...) passent à côté des événements : ce
 * constructeur les vérifie à leur place.
 *
 * - Une écriture en masse ne peut jamais changer etablissement_id.
 * - Une insertion en masse ne peut écrire que dans l'école courante ; si
 *   etablissement_id manque, il est rempli avec l'école courante.
 * - Le code de la plateforme (sansFiltre) choisit lui-même l'école.
 *
 * Les requêtes directes DB::table(...) ne passent pas par ici : elles doivent
 * filtrer l'école à la main.
 *
 * @template TModel of \Illuminate\Database\Eloquent\Model
 *
 * @extends Builder<TModel>
 */
class ConstructeurEcole extends Builder
{
    private const COLONNE = 'etablissement_id';

    public function update(array $values)
    {
        $this->refuserChangementEcole(array_keys($values));

        return parent::update($values);
    }

    public function increment($column, $amount = 1, array $extra = [])
    {
        $this->refuserChangementEcole([$column, ...array_keys($extra)]);

        return parent::increment($column, $amount, $extra);
    }

    public function decrement($column, $amount = 1, array $extra = [])
    {
        $this->refuserChangementEcole([$column, ...array_keys($extra)]);

        return parent::decrement($column, $amount, $extra);
    }

    public function incrementEach(array $columns, array $extra = [])
    {
        $this->refuserChangementEcole([...array_keys($columns), ...array_keys($extra)]);

        return parent::incrementEach($columns, $extra);
    }

    public function decrementEach(array $columns, array $extra = [])
    {
        $this->refuserChangementEcole([...array_keys($columns), ...array_keys($extra)]);

        return parent::decrementEach($columns, $extra);
    }

    public function upsert(array $values, $uniqueBy, $update = null)
    {
        if ($update !== null) {
            $colonnes = array_map(
                fn ($cle, $valeur) => is_int($cle) ? $valeur : $cle,
                array_keys((array) $update),
                (array) $update,
            );
            $this->refuserChangementEcole($colonnes);
        }

        $lignes = $this->lignesDeLEcole($values);

        // Sans liste de colonnes, Laravel met à jour toutes les colonnes insérées,
        // etablissement_id compris : on retire cette colonne de la mise à jour.
        $update ??= array_values(array_diff(array_keys($lignes[0] ?? []), [self::COLONNE]));

        return parent::upsert($lignes, $uniqueBy, $update);
    }

    public function insert(array $values): bool
    {
        return $this->toBase()->insert($this->lignesDeLEcole($values));
    }

    public function insertOrIgnore(array $values): int
    {
        return $this->toBase()->insertOrIgnore($this->lignesDeLEcole($values));
    }

    public function insertGetId(array $values, $sequence = null): int|string
    {
        return $this->toBase()->insertGetId($this->lignesDeLEcole($values)[0], $sequence);
    }

    /** @param  array<int, mixed>  $colonnes */
    private function refuserChangementEcole(array $colonnes): void
    {
        foreach ($colonnes as $colonne) {
            if (is_string($colonne) && $this->nomSimple($colonne) === self::COLONNE) {
                throw new LogicException('Changement d\'école interdit pour '.class_basename($this->model).'.');
            }
        }
    }

    /**
     * Vérifie que chaque ligne appartient à l'école courante et complète
     * etablissement_id s'il manque. Renvoie de nouvelles lignes.
     *
     * @return list<array<string, mixed>>
     */
    private function lignesDeLEcole(array $values): array
    {
        if ($values === []) {
            return [];
        }

        $lignes = is_array(reset($values)) ? array_values($values) : [$values];
        $ecole = app(EcoleCourante::class);

        if ($ecole->filtreLeve()) {
            return $lignes;
        }

        if (! $ecole->estFixee()) {
            throw new LogicException('Aucune école courante : impossible d\'insérer dans '.class_basename($this->model).'.');
        }

        return array_map(function (array $ligne) use ($ecole) {
            $propre = [];

            foreach ($ligne as $colonne => $valeur) {
                if ($this->nomSimple((string) $colonne) !== self::COLONNE) {
                    $propre[$colonne] = $valeur;

                    continue;
                }

                if ($valeur === null || (int) $valeur !== $ecole->id()) {
                    throw new LogicException('Insertion refusée : '.class_basename($this->model).' appartient à une autre école.');
                }
            }

            return [...$propre, self::COLONNE => $ecole->id()];
        }, $lignes);
    }

    /** « roles.etablissement_id » → « etablissement_id ». */
    private function nomSimple(string $colonne): string
    {
        $morceaux = explode('.', $colonne);

        return strtolower(trim(end($morceaux), '`" '));
    }
}
