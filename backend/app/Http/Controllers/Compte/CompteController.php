<?php

namespace App\Http\Controllers\Compte;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Acces\ReglesMotDePasse;
use App\Socle\Http\ChoisirLangue;
use App\Socle\Http\MotDePasseConfirme;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;

/**
 * « Mon compte » (lot 9d, décision 104), pour tout le monde : Super Admin,
 * personnel des écoles et parents.
 *
 *  - voir ses dernières connexions (appareil, adresse IP, réussie ou non) ;
 *  - changer son mot de passe (ou son code de parent) : les autres appareils sont déconnectés ;
 *  - confirmer son mot de passe avant une action grave (10 minutes) ;
 *  - Super Admin : recréer ses 10 codes de secours (les anciens ne marchent plus) ;
 *  - choisir sa langue, français ou anglais (lot 10).
 */
class CompteController extends ConnexionController
{
    /** 5 mots de passe faux en 15 minutes sur « Mon compte » : la session est fermée. */
    private const ESSAIS_MAX = 5;

    private const CONNEXIONS_MONTREES = 10;

    public function voir(Request $request): JsonResponse
    {
        $compte = $this->compte($request);
        $profil = $this->profil($compte);

        $connexions = DB::table('journal_connexions')->where('utilisateur_id', $compte->id)
            ->orderByDesc('id')->limit(self::CONNEXIONS_MONTREES)
            ->get(['created_at', 'ip', 'appareil', 'resultat'])
            ->map(fn (object $c) => [
                'le' => now()->parse($c->created_at)->toIso8601String(),
                'ip' => $c->ip,
                'appareil' => $c->appareil,
                'resultat' => $c->resultat,
            ])->all();

        return response()->json(['data' => $profil + [
            'telephone' => $compte->telephone,
            'mot_de_passe_change_le' => $compte->mot_de_passe_change_le?->toIso8601String(),
            'autres_appareils' => DB::table('sessions')->where('user_id', $compte->id)
                ->where('id', '!=', $request->session()->getId())->count(),
            'codes_secours_restants' => $profil['espace'] === 'super' ? $compte->codesDeSecoursRestants() : null,
            'connexions' => $connexions,
        ]]);
    }

    public function changerMotDePasse(Request $request): JsonResponse
    {
        $compte = $this->compte($request);
        $espace = $this->espace($compte);
        // Décision 106 : le code d'un parent est donné par le secrétariat, le parent ne le change pas.
        if ($espace === 'parent') {
            throw new AccessDeniedHttpException(__('Votre code est donné par le secrétariat de l\'école. Pour en changer, demandez un nouveau code au secrétariat.'));
        }
        $donnees = $request->validate([
            'actuel' => ['required', 'string', 'max:200'],
            'mot_de_passe' => ['required', 'string', 'max:200', 'confirmed', 'different:actuel', ...ReglesMotDePasse::pourEspace($espace)],
        ], ReglesMotDePasse::MESSAGES + [
            'mot_de_passe.different' => 'Le nouveau mot de passe doit être différent de l\'ancien.',
            'mot_de_passe.regex' => 'Le code a exactement 6 chiffres.',
        ]);

        $this->verifierMotDePasse($request, $compte, $donnees['actuel'], 'actuel');

        $compte->forceFill([
            'password' => $donnees['mot_de_passe'],
            'mot_de_passe_change_le' => now(),
            'code_provisoire_expire_le' => null,
        ])->save();

        // Cet écran reste ouvert (nouvel identifiant) ; tous les autres appareils sont déconnectés.
        $request->session()->migrate(true);
        $compte->fermerSessions($request->session()->getId());

        return response()->json(['message' => __('Mot de passe changé. Vos autres appareils sont déconnectés.')]);
    }

    /** Avant une action grave : le mot de passe est redemandé, puis valable 10 minutes. */
    public function confirmer(Request $request): JsonResponse
    {
        $donnees = $request->validate(['mot_de_passe' => ['required', 'string', 'max:200']]);
        $compte = $this->compte($request);

        $this->verifierMotDePasse($request, $compte, $donnees['mot_de_passe'], 'mot_de_passe');
        $request->session()->put(MotDePasseConfirme::CLE, now()->getTimestamp());

        return response()->json(['message' => __('Mot de passe confirmé.')]);
    }

    /** Super Admin : 10 nouveaux codes de secours, montrés une seule fois. */
    public function codesDeSecours(Request $request): JsonResponse
    {
        $compte = $this->compte($request);
        if ($this->espace($compte) !== 'super') {
            throw new AccessDeniedHttpException(__('Seule l\'administration centrale a des codes de secours.'));
        }

        $codes = $compte->nouveauxCodesDeSecours();
        $compte->save();
        self::noter($request, 'codes_secours_recrees', $compte, $compte->email);

        return response()->json([
            'data' => ['codes' => $codes],
            'message' => __('Notez ces 10 codes sur papier, dans un endroit sûr. Les anciens ne marchent plus.'),
        ]);
    }

    /** Bouton « FR | EN » : la langue est gardée dans le compte, pour tous ses appareils. */
    public function changerLangue(Request $request): JsonResponse
    {
        $donnees = $request->validate(['langue' => ['required', 'string', Rule::in(ChoisirLangue::LANGUES)]]);

        $compte = $this->compte($request);
        $compte->forceFill(['langue' => $donnees['langue']])->save();

        return response()->json(['data' => ['langue' => $compte->langue]]);
    }

    private function compte(Request $request): Utilisateur
    {
        /** @var Utilisateur $compte */
        $compte = $request->user();

        return $compte;
    }

    /**
     * Le mot de passe actuel, avec une limite : 5 faux en 15 minutes ferment la session
     * (quelqu'un utilise peut-être un écran resté ouvert).
     */
    private function verifierMotDePasse(Request $request, Utilisateur $compte, string $motDePasse, string $champ): void
    {
        $cle = 'mon-compte:'.$compte->id;
        if (Hash::check($motDePasse, $compte->password)) {
            RateLimiter::clear($cle);

            return;
        }

        self::noter($request, 'confirmation_refusee', $compte, $compte->email);
        if (RateLimiter::hit($cle, 900) >= self::ESSAIS_MAX) {
            RateLimiter::clear($cle);
            $this->deconnecter($request);

            throw ValidationException::withMessages([$champ => __('Trop d\'essais : vous êtes déconnecté. Reconnectez-vous.')])->status(401);
        }

        throw ValidationException::withMessages([$champ => __('Mot de passe incorrect.')]);
    }
}
