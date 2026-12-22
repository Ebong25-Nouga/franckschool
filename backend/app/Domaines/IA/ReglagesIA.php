<?php

namespace App\Domaines\IA;

use App\Domaines\Plateforme\Modeles\ConfigurationPlateforme;

/** Interrupteur général de l'assistant IA (Super Admin). Éteint au départ. */
final class ReglagesIA
{
    private const CLE = 'ia.active';

    public static function active(): bool
    {
        return ConfigurationPlateforme::where('cle', self::CLE)->first()?->valeur === true;
    }

    public static function changer(bool $active, int $auteurId): void
    {
        ConfigurationPlateforme::updateOrCreate(['cle' => self::CLE], [
            'valeur' => $active, 'rubrique' => 'ia', 'type' => 'booleen', 'sensible' => false,
            'description' => 'Assistant IA allumé pour les écoles choisies', 'modifie_par' => $auteurId,
        ]);
    }
}
