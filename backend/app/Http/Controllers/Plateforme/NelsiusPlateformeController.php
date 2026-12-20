<?php

namespace App\Http\Controllers\Plateforme;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Journal\Journaliser;
use App\Domaines\Plateforme\ClesNelsiusProprietaire;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;

/**
 * Plateforme > Paramètres > Paiement en ligne (lot 8b, décision 100) : le propriétaire colle
 * la clé secrète et le secret du webhook de SON compte Nelsius. Les écoles y paient leur abonnement.
 * Comme pour une école (lot 8a) : chiffrées, jamais renvoyées, seulement « …5678 ».
 */
class NelsiusPlateformeController extends Controller
{
    public function __construct(private Journaliser $journal) {}

    public function voir(): JsonResponse
    {
        return $this->reponse();
    }

    public function enregistrer(Request $request): JsonResponse
    {
        $d = $request->validate([
            'cle_secrete' => ['required', 'string', 'max:200', 'regex:/^sk_(test|live)_[A-Za-z0-9_]{8,}$/'],
            'secret_webhook' => ['required', 'string', 'min:8', 'max:200', 'regex:/^\S+$/'],
        ], [
            'cle_secrete.regex' => 'La clé secrète commence par sk_test_ (essais) ou sk_live_ (vrai argent). Copiez-la depuis votre tableau de bord Nelsius.',
            'secret_webhook.regex' => 'Le secret du webhook ne contient pas d\'espace.',
        ]);
        $auteur = $this->auteur($request);

        ClesNelsiusProprietaire::enregistrer($d['cle_secrete'], $d['secret_webhook'], $auteur->id);
        $this->journal->ecrire($auteur, 'modification', 'Paramètres', 'configuration_plateforme', null,
            'Paiement en ligne des abonnements activé ('.(str_starts_with($d['cle_secrete'], 'sk_live_') ? 'clé réelle' : 'clé de test').')');

        return $this->reponse();
    }

    public function retirer(Request $request): JsonResponse
    {
        ClesNelsiusProprietaire::retirer();
        $this->journal->ecrire($this->auteur($request), 'modification', 'Paramètres', 'configuration_plateforme', null,
            'Paiement en ligne des abonnements désactivé');

        return $this->reponse();
    }

    private function reponse(): JsonResponse
    {
        return response()->json(['data' => ClesNelsiusProprietaire::resume() + [
            'adresse_webhook' => rtrim((string) config('app.url'), '/').'/api/v1/webhooks/nelsius',
        ]]);
    }

    private function auteur(Request $request): Utilisateur
    {
        $utilisateur = $request->user();

        return $utilisateur instanceof Utilisateur ? $utilisateur : throw new AccessDeniedHttpException;
    }
}
