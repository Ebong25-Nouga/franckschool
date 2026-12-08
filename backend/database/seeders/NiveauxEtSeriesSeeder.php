<?php

namespace Database\Seeders;

use App\Socle\BaseDeDonnees\InsertionIdempotente;
use Illuminate\Database\Seeder;

/**
 * Niveaux et séries camerounais habituels (décision 067). Ajoute seulement ce
 * qui manque : une modification faite par le Super Admin n'est jamais écrasée.
 */
class NiveauxEtSeriesSeeder extends Seeder
{
    /** sous_systeme => enseignement => [libellé, cycle] dans l'ordre */
    public const NIVEAUX = [
        'francophone' => [
            'maternelle' => [['Petite section', null], ['Moyenne section', null], ['Grande section', null]],
            'primaire' => [['SIL', null], ['CP', null], ['CE1', null], ['CE2', null], ['CM1', null], ['CM2', null]],
            'secondaire_general' => [
                ['6e', 'premier'], ['5e', 'premier'], ['4e', 'premier'], ['3e', 'premier'],
                ['2nde', 'second'], ['1ère', 'second'], ['Tle', 'second'],
            ],
            'secondaire_technique' => [
                ['1re année', 'premier'], ['2e année', 'premier'], ['3e année', 'premier'], ['4e année', 'premier'],
                ['2nde', 'second'], ['1ère', 'second'], ['Tle', 'second'],
            ],
        ],
        'anglophone' => [
            'maternelle' => [['Nursery 1', null], ['Nursery 2', null]],
            'primaire' => [['Class 1', null], ['Class 2', null], ['Class 3', null], ['Class 4', null], ['Class 5', null], ['Class 6', null]],
            'secondaire_general' => [
                ['Form 1', 'premier'], ['Form 2', 'premier'], ['Form 3', 'premier'], ['Form 4', 'premier'], ['Form 5', 'premier'],
                ['Lower Sixth', 'second'], ['Upper Sixth', 'second'],
            ],
            'secondaire_technique' => [
                ['Form 1', 'premier'], ['Form 2', 'premier'], ['Form 3', 'premier'], ['Form 4', 'premier'], ['Form 5', 'premier'],
                ['Lower Sixth', 'second'], ['Upper Sixth', 'second'],
            ],
        ],
    ];

    /** sous_systeme => enseignement => libellés. Les séries du technique sont ajoutées par le Super Admin. */
    public const SERIES = [
        'francophone' => ['secondaire_general' => ['A', 'C', 'D', 'E', 'TI']],
        'anglophone' => ['secondaire_general' => ['Arts', 'Commercial', 'Science']],
    ];

    public function run(): void
    {
        $maintenant = ['created_at' => now(), 'updated_at' => now()];

        foreach (self::NIVEAUX as $sousSysteme => $parEnseignement) {
            foreach ($parEnseignement as $enseignement => $liste) {
                foreach ($liste as $i => [$libelle, $cycle]) {
                    InsertionIdempotente::inserer(
                        'niveaux',
                        ['sous_systeme' => $sousSysteme, 'enseignement' => $enseignement, 'libelle' => $libelle],
                        ['cycle' => $cycle, 'ordre' => $i + 1, 'actif' => true, ...$maintenant],
                    );
                }
            }
        }

        foreach (self::SERIES as $sousSysteme => $parEnseignement) {
            foreach ($parEnseignement as $enseignement => $liste) {
                foreach ($liste as $libelle) {
                    InsertionIdempotente::inserer(
                        'series',
                        ['sous_systeme' => $sousSysteme, 'enseignement' => $enseignement, 'libelle' => $libelle],
                        ['actif' => true, ...$maintenant],
                    );
                }
            }
        }
    }
}
