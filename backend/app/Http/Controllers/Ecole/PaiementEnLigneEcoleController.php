<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Domaines\Journal\Journaliser;
use App\Domaines\Structure\Modeles\ParametresEtablissement;
use App\Http\Controllers\Controller;
use App\Socle\Ecole\EcoleCourante;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;

/**
 * Paramètres > Paiement en ligne (lot 8a) : l'administration colle la clé
 * secrète et le secret du webhook de SON compte Nelsius. Droit
 * « parametres.gerer » (jamais donné à une secrétaire : changer la clé
 * changerait le compte qui reçoit l'argent).
 * Les secrets sont chiffrés et ne sont JAMAIS renvoyés : on montre seulement
 * « clé de test / clé réelle » et ses 4 derniers caractères.
 */
class PaiementEnLigneEcoleController extends Controller
{
    public function __construct(private EcoleCourante $ecole, private Journaliser $journal) {}

    public function voir(): JsonResponse
    {
        return $this->reponse(ParametresEtablissement::firstOrFail());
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

        $parametres = ParametresEtablissement::firstOrFail();
        $parametres->forceFill(['nelsius_cle_secrete' => $d['cle_secrete'], 'nelsius_secret_webhook' => $d['secret_webhook']])->save();
        $this->journal->ecrire($this->auteur($request), 'modification', 'Paramètres', 'parametres', $parametres->id,
            'Paiement en ligne activé ('.(str_starts_with($d['cle_secrete'], 'sk_live_') ? 'clé réelle' : 'clé de test').')');

        return $this->reponse($parametres);
    }

    public function retirer(Request $request): JsonResponse
    {
        $parametres = ParametresEtablissement::firstOrFail();
        $parametres->forceFill(['nelsius_cle_secrete' => null, 'nelsius_secret_webhook' => null])->save();
        $this->journal->ecrire($this->auteur($request), 'modification', 'Paramètres', 'parametres', $parametres->id,
            'Paiement en ligne désactivé');

        return $this->reponse($parametres);
    }

    private function reponse(ParametresEtablissement $parametres): JsonResponse
    {
        $slug = Etablissement::whereKey($this->ecole->id())->value('slug');
        $resume = $parametres->resumeNelsius();

        return response()->json(['data' => [
            // « actif » = clés enregistrées ; « bloque » = pause mise par Franck School (décision 099).
            'actif' => $resume['configure'],
            'bloque' => $resume['bloque'],
            'mode' => $resume['mode'],
            'fin_cle' => $resume['fin_cle'],
            'adresse_webhook' => rtrim((string) config('app.url'), '/').'/api/v1/webhooks/nelsius/'.$slug,
        ]]);
    }

    private function auteur(Request $request): Utilisateur
    {
        $utilisateur = $request->user();

        return $utilisateur instanceof Utilisateur ? $utilisateur : throw new AccessDeniedHttpException;
    }
}
