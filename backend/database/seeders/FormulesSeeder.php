<?php

namespace Database\Seeders;

use App\Domaines\Plateforme\Tarifs;
use App\Socle\BaseDeDonnees\InsertionIdempotente;
use Illuminate\Database\Seeder;

/**
 * Formules et réglages de départ (décisions 040, 042 et 090). Ajoute seulement
 * ce qui manque : un prix changé par le Super Admin n'est jamais écrasé.
 */
class FormulesSeeder extends Seeder
{
    /** code => [nom, prix mensuel (null = devis), base devis, min, max, modules] */
    public const FORMULES = [
        'essentiel' => ['Essentiel', 25000, null, 1, 500, ['base', 'caisse']],
        'etablissement' => ['Établissement', 40000, null, 501, 1000, ['base', 'caisse', 'secretaires', 'parents', 'paiement', 'presences', 'edt']],
        'premium' => ['Premium', null, 100000, 1001, null, ['base', 'caisse', 'secretaires', 'parents', 'paiement', 'presences', 'edt', 'ia']],
    ];

    public function run(): void
    {
        $maintenant = now();
        $ordre = 0;
        foreach (self::FORMULES as $code => [$nom, $prix, $base, $min, $max, $modules]) {
            InsertionIdempotente::inserer('plans_abonnements', ['code' => $code], [
                'nom' => $nom, 'prix_mensuel' => $prix, 'base_interne_devis' => $base,
                'personnes_min' => $min, 'personnes_max' => $max, 'modules' => json_encode($modules),
                'actif' => true, 'ordre' => ++$ordre, 'created_at' => $maintenant, 'updated_at' => $maintenant,
            ]);
        }

        foreach (Tarifs::PAR_DEFAUT as $nom => [$valeur, $type, $description]) {
            InsertionIdempotente::inserer('configurations_plateforme', ['cle' => Tarifs::cle($nom)], [
                'valeur' => json_encode($valeur), 'rubrique' => Tarifs::RUBRIQUE, 'type' => $type,
                'sensible' => false, 'description' => $description, 'created_at' => $maintenant, 'updated_at' => $maintenant,
            ]);
        }
    }
}
