<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Domaines\Structure\Modeles\Niveau;
use App\Domaines\Structure\Modeles\Serie;
use App\Http\Controllers\Controller;
use App\Socle\Ecole\EcoleCourante;
use Illuminate\Http\JsonResponse;

/**
 * Listes « Niveau » et « Série » du formulaire de classe : seulement ce qui
 * est actif et correspond à la section et à l'enseignement de l'école.
 */
class NiveauxController extends Controller
{
    public function lister(EcoleCourante $ecoleCourante): JsonResponse
    {
        $ecole = Etablissement::whereKey($ecoleCourante->id())->firstOrFail();
        $colonnes = ['id', 'sous_systeme', 'enseignement', 'libelle'];

        return response()->json(['data' => [
            'niveaux' => Niveau::pourLEcole($ecole)->where('actif', true)
                ->orderBy('sous_systeme')->orderBy('enseignement')->orderBy('ordre')
                ->get([...$colonnes, 'cycle', 'ordre']),
            'series' => Serie::pourLEcole($ecole)->where('actif', true)
                ->orderBy('sous_systeme')->orderBy('enseignement')->orderBy('libelle')
                ->get($colonnes),
        ]]);
    }
}
