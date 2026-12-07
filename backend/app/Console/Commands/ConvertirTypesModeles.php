<?php

namespace App\Console\Commands;

use App\Providers\AppServiceProvider;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Transition vers les noms stables des modèles (audit technique, constat R4).
 *
 * Depuis que la correspondance est obligatoire, Laravel refuse de lire une
 * colonne « *_type » qui contient encore le nom complet d'une classe PHP
 * (par exemple un jeton Sanctum créé avant la correction). Cette commande
 * remplace ces noms complets par le nom stable correspondant.
 *
 * Sûreté :
 *  - simulation par défaut ; rien n'est écrit sans --appliquer ;
 *  - seules les valeurs strictement égales à une classe déclarée sont
 *    remplacées ; une valeur inconnue est signalée et laissée telle quelle ;
 *  - aucune ligne n'est supprimée ; tout se fait dans une seule transaction ;
 *  - relancer la commande ne change plus rien.
 */
class ConvertirTypesModeles extends Command
{
    protected $signature = 'modeles:convertir-types {--appliquer : Écrire les changements (sinon simple simulation)}';

    protected $description = 'Remplace les noms complets de classes par les noms stables dans les colonnes polymorphiques';

    public function handle(): int
    {
        $correspondance = array_flip(AppServiceProvider::CORRESPONDANCE_MODELES);
        $appliquer = (bool) $this->option('appliquer');
        $aConvertir = 0;
        $inconnues = 0;

        DB::transaction(function () use ($correspondance, $appliquer, &$aConvertir, &$inconnues) {
            foreach ($this->colonnesPolymorphiques() as [$table, $colonne]) {
                $valeurs = DB::table($table)
                    ->select($colonne, DB::raw('count(*) as total'))
                    ->whereNotNull($colonne)
                    ->whereNotIn($colonne, array_values($correspondance))
                    ->groupBy($colonne)
                    ->pluck('total', $colonne);

                foreach ($valeurs as $valeur => $total) {
                    if (! isset($correspondance[$valeur])) {
                        $inconnues += $total;
                        $this->warn("{$table}.{$colonne} : {$total} ligne(s) avec « {$valeur} », inconnu : laissé tel quel.");

                        continue;
                    }

                    $aConvertir += $total;
                    $this->line("{$table}.{$colonne} : {$total} ligne(s) « {$valeur} » → « {$correspondance[$valeur]} »");

                    if ($appliquer) {
                        DB::table($table)->where($colonne, $valeur)->update([$colonne => $correspondance[$valeur]]);
                    }
                }
            }
        });

        if ($aConvertir === 0) {
            $this->info('Aucune valeur à convertir.');
        } elseif ($appliquer) {
            $this->info("{$aConvertir} ligne(s) converties.");
        } else {
            $this->info("{$aConvertir} ligne(s) à convertir. Relancer avec --appliquer pour écrire.");
        }

        return $inconnues === 0 ? self::SUCCESS : self::FAILURE;
    }

    /**
     * Colonnes « xxx_type » accompagnées d'une colonne « xxx_id » : la forme
     * créée par $table->morphs('xxx'), dans toutes les tables existantes.
     *
     * @return list<array{0: string, 1: string}>
     */
    private function colonnesPolymorphiques(): array
    {
        $trouvees = [];

        foreach (Schema::getTableListing(schema: DB::getDatabaseName(), schemaQualified: false) as $table) {
            $colonnes = Schema::getColumnListing($table);

            foreach ($colonnes as $colonne) {
                if (str_ends_with($colonne, '_type')
                    && in_array(substr($colonne, 0, -5).'_id', $colonnes, true)) {
                    $trouvees[] = [$table, $colonne];
                }
            }
        }

        return $trouvees;
    }
}
