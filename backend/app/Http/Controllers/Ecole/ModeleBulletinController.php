<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Bulletins\Fichiers\FondBulletin;
use App\Domaines\Bulletins\Modeles\ModeleBulletin;
use App\Http\Controllers\Controller;
use App\Socle\Fichiers\TelechargementControle;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Côté école (secrétaire, droit « bulletins ») : le bulletin validé par le
 * Super Admin pour CETTE école (décision 081). Rien de validé : data = null,
 * l'école garde le bulletin FRANCK SCHOOL.
 */
class ModeleBulletinController extends Controller
{
    public function afficher(): JsonResponse
    {
        $modele = $this->modeleValide();

        return response()->json(['data' => $modele === null ? null : [
            'version' => $modele->version,
            'largeur' => $modele->largeur,
            'hauteur' => $modele->hauteur,
            'champs' => $modele->zones['champs'] ?? [],
            'tableau' => $modele->zones['tableau'] ?? null,
            'valide_at' => $modele->valide_at?->toIso8601String(),
        ]]);
    }

    public function fond(Request $request, TelechargementControle $controle): StreamedResponse
    {
        $modele = $this->modeleValide() ?? throw new NotFoundHttpException;
        $utilisateur = $request->user();

        return $controle->telecharger(new FondBulletin($modele), $utilisateur instanceof Utilisateur ? $utilisateur : null);
    }

    private function modeleValide(): ?ModeleBulletin
    {
        return ModeleBulletin::query()->where('statut', ModeleBulletin::VALIDE)->first();
    }
}
