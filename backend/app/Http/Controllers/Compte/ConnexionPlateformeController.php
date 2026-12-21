<?php

namespace App\Http\Controllers\Compte;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Acces\Modeles\ValidationConnexion;
use App\Domaines\Acces\Notifications\AlerteEssaisRates;
use App\Domaines\Acces\Notifications\VerifierConnexion;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Domaines\Etablissement\NomCourt;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;
use Throwable;

/**
 * Connexion de l'administration centrale (lot 9a, décision 101).
 *
 * 1. Adresse secrète (config connexion.adresse_admin, jamais dans le code) :
 *    franckschool.cm/<adresse>. Une autre adresse ne connecte jamais le Super Admin.
 * 2. E-mail + mot de passe justes → pas encore connecté : un e-mail « Est-ce
 *    bien vous ? » part, et l'écran affiche un nombre.
 * 3. Sur la page du lien (10 minutes, une fois), il choisit ce nombre parmi trois.
 *    « Ce n'est pas moi » ou un mauvais nombre : refusé, IP de l'essai bloquée.
 * 4. L'écran qui attend (même session) entre tout seul. Sans e-mail : un des
 *    10 codes de secours, chacun une seule fois.
 *
 * Essais ratés : 5 depuis une même IP → IP bloquée 15 minutes ; 20 sur le compte,
 * toutes IP confondues → compte bloqué 15 minutes ; alerte e-mail tous les 5 échecs.
 */
class ConnexionPlateformeController extends ConnexionController
{
    private const ESSAIS_PAR_IP = 5;

    private const ESSAIS_PAR_COMPTE = 20;

    private const DUREE_BLOCAGE = 900;

    private const DUREE_BLOCAGE_REFUS = 3600;

    /** Codes de secours : 5 erreurs par heure pour le compte, toutes adresses IP confondues. */
    private const ESSAIS_SECOURS = 5;

    /** Après la validation par e-mail, l'écran qui attend doit entrer dans ces minutes-là. */
    private const MINUTES_POUR_ENTRER = 2;

    private const SESSION = 'validation_connexion';

    /** Adresse secrète réglée, ou null si elle manque ou est trop facile. */
    public static function adresseAdmin(): ?string
    {
        $adresse = config('connexion.adresse_admin');

        return is_string($adresse) && strlen($adresse) >= 12 && strlen($adresse) <= 60 && preg_match(NomCourt::MOTIF, $adresse) === 1
            ? $adresse
            : null;
    }

    /** Que montre franckschool.cm/<lien> ? L'administration centrale, une école, ou rien. */
    public function adresse(string $lien): JsonResponse
    {
        $admin = self::adresseAdmin();
        if ($admin !== null && hash_equals($admin, $lien)) {
            return response()->json(['data' => ['type' => 'plateforme']]);
        }

        $ecole = Etablissement::where('slug', $lien)->first(['slug', 'nom']);
        if ($ecole === null) {
            throw new NotFoundHttpException(__('Aucun établissement à cette adresse.'));
        }

        return response()->json(['data' => ['type' => 'ecole', 'lien' => $ecole->slug, 'nom' => $ecole->nom]]);
    }

    public function demander(Request $request): JsonResponse
    {
        $donnees = $request->validate([
            'adresse' => ['required', 'string', 'max:60'],
            'email' => ['required', 'string', 'email', 'max:190'],
            'mot_de_passe' => ['required', 'string', 'max:200'],
        ]);
        if (! $request->hasSession()) {
            throw new HttpException(400, __('Connexion possible seulement depuis le site FRANCK SCHOOL.'));
        }

        $cleIp = 'centrale-ip:'.$request->ip();
        $cleCompte = 'centrale-compte:'.Str::lower($donnees['email']);
        self::refuserSiBloque($cleIp, self::ESSAIS_PAR_IP);
        self::refuserSiBloque($cleCompte, self::ESSAIS_PAR_COMPTE);

        $admin = self::adresseAdmin();
        $bonneAdresse = $admin !== null && hash_equals($admin, $donnees['adresse']);
        $super = $bonneAdresse
            ? Utilisateur::whereNull('etablissement_id')->where('est_super_admin', true)->where('email', Str::lower($donnees['email']))->first()
            : null;
        // Même calcul avec ou sans compte : même durée de réponse.
        $juste = Hash::check($donnees['mot_de_passe'], $super?->password ?? self::empreinteFactice());

        if ($super === null || ! $juste) {
            RateLimiter::hit($cleIp, self::DUREE_BLOCAGE);
            // Le compte ne compte que les essais faits à la bonne adresse : connaître l'e-mail ne suffit pas à le bloquer.
            $essais = $bonneAdresse ? RateLimiter::hit($cleCompte, self::DUREE_BLOCAGE) : 0;
            self::noter($request, 'echouee', $super, $donnees['email']);
            if ($super !== null && $essais % 5 === 0) {
                self::envoyerSansBloquer($super, new AlerteEssaisRates($essais, (string) $request->ip()));
            }

            throw ValidationException::withMessages(['email' => self::MESSAGE_REFUS]);
        }

        if (! $this->droits->peutGererLaPlateforme($super)) {
            throw new AccessDeniedHttpException(__('Ce compte est désactivé ou bloqué.'));
        }
        [$demande, $jeton] = ValidationConnexion::demander($super, (string) $request->ip(), self::appareil($request));
        // E-mail en panne : la demande reste ouverte pour entrer avec un code de secours (rien d'autre).
        $emailParti = true;
        try {
            $super->notify(new VerifierConnexion($jeton, $demande));
        } catch (Throwable $erreur) {
            report($erreur);
            $emailParti = false;
        }

        $request->session()->put(self::SESSION, $demande->id);
        self::noter($request, $emailParti ? 'validation_envoyee' : 'email_en_panne', $super, $super->email);

        return response()->json(['data' => [
            'etape' => 'validation',
            'nombre' => $demande->nombre,
            'expire_le' => $demande->expire_le->toIso8601String(),
            'email_parti' => $emailParti,
        ]], 202);
    }

    /** L'écran qui attend demande toutes les quelques secondes : alors, validé ? */
    public function attendre(Request $request): JsonResponse
    {
        return DB::transaction(function () use ($request) {
            $demande = $this->demandeDeLaSession($request);
            if ($demande->statut === 'en_attente' && $demande->expire_le->isFuture()) {
                return response()->json(['data' => ['etape' => 'attente']], 202);
            }
            $tropTard = $demande->expire_le->copy()->addMinutes(self::MINUTES_POUR_ENTRER)->isPast();
            if ($demande->statut !== 'validee' || $tropTard) {
                $request->session()->forget(self::SESSION);

                throw new HttpException(410, match ($demande->statut) {
                    'refusee' => 'Connexion refusée depuis l\'e-mail. Recommencez si c\'était bien vous.',
                    'en_attente', 'validee' => 'Le lien a expiré ('.ValidationConnexion::DUREE_MINUTES.' minutes). Recommencez.',
                    default => 'Cette demande n\'est plus valable. Recommencez.',
                });
            }

            return $this->entrer($request, $demande);
        });
    }

    /** Sans accès à l'e-mail : un des 10 codes de secours, chacun une seule fois. */
    public function secours(Request $request): JsonResponse
    {
        $donnees = $request->validate(['code' => ['required', 'string', 'max:20']]);
        $cleIp = 'centrale-ip:'.$request->ip();
        self::refuserSiBloque($cleIp, self::ESSAIS_PAR_IP);
        // Compteur du compte, pas seulement de l'IP : des milliers d'IP ne donnent pas plus d'essais.
        $idDemande = $request->hasSession() ? $request->session()->get(self::SESSION) : null;
        $compteId = $idDemande === null ? null : ValidationConnexion::whereKey($idDemande)->value('utilisateur_id');
        $cleSecours = 'centrale-secours:'.($compteId ?? 'aucun');
        self::refuserSiBloque($cleSecours, self::ESSAIS_SECOURS);

        // Le compteur d'essais est noté HORS de la transaction : sinon une erreur l'annulerait.
        $reponse = DB::transaction(function () use ($request, $donnees) {
            $demande = $this->demandeDeLaSession($request);
            if (! $demande->ouverte()) {
                throw new HttpException(410, __('Cette demande n\'est plus valable. Recommencez.'));
            }

            $super = Utilisateur::whereKey($demande->utilisateur_id)->lockForUpdate()->firstOrFail();
            $code = preg_replace('/\D/', '', $donnees['code']) ?? '';
            /** @var list<string> $empreintes */
            $empreintes = json_decode((string) $super->two_factor_recovery_codes, true) ?: [];
            $trouve = collect($empreintes)->search(fn (string $e) => $code !== '' && Hash::check($code, $e));

            if ($trouve === false) {
                return null;
            }

            unset($empreintes[$trouve]);
            $super->forceFill(['two_factor_recovery_codes' => json_encode(array_values($empreintes))])->save();
            $demande->update(['statut' => 'validee']);

            return $this->entrer($request, $demande, count($empreintes));
        });

        if ($reponse === null) {
            RateLimiter::hit($cleIp, self::DUREE_BLOCAGE);
            $essais = RateLimiter::hit($cleSecours, self::DUREE_BLOCAGE_REFUS);
            $super = $compteId === null ? null : Utilisateur::find($compteId);
            self::noter($request, 'secours_refuse', $super, $super?->email);
            if ($super !== null) {
                self::envoyerSansBloquer($super, new AlerteEssaisRates($essais, (string) $request->ip(), 'code de secours'));
            }

            throw ValidationException::withMessages(['code' => __('Code de secours incorrect.')]);
        }

        return $reponse;
    }

    /** Page du lien reçu par e-mail : ce qu'il faut pour décider (rien n'est changé ici). */
    public function voirLien(string $jeton): JsonResponse
    {
        $demande = $this->demandeDuLien($jeton);

        return response()->json(['data' => [
            'choix' => $demande->choix,
            'ip' => $demande->ip,
            'appareil' => $demande->appareil,
            'date' => $demande->created_at->toIso8601String(),
            'expire_le' => $demande->expire_le->toIso8601String(),
        ]]);
    }

    /** Réponse depuis la page du lien : un nombre, ou « Ce n'est pas moi ». */
    public function repondre(Request $request, string $jeton): JsonResponse
    {
        $donnees = $request->validate([
            'nombre' => ['required_without:refus', 'integer', 'between:10,99'],
            'refus' => ['sometimes', 'accepted'],
        ]);

        return DB::transaction(function () use ($request, $donnees, $jeton) {
            $demande = $this->demandeDuLien($jeton, verrou: true);
            $accepte = ! isset($donnees['refus']) && (int) $donnees['nombre'] === $demande->nombre;
            $demande->update(['statut' => $accepte ? 'validee' : 'refusee']);

            if ($accepte) {
                return response()->json([
                    'message' => __('C\'est bon : retournez sur votre écran de connexion, il s\'ouvre tout seul.'),
                    'data' => ['valide' => true],
                ]);
            }

            // L'appareil qui a tapé le mot de passe ne réessaie plus pendant une heure.
            // Compteur remis à zéro d'abord : le blocage dure bien une heure, même après d'anciens échecs.
            RateLimiter::clear('centrale-ip:'.$demande->ip);
            for ($i = 0; $i < self::ESSAIS_PAR_IP; $i++) {
                RateLimiter::hit('centrale-ip:'.$demande->ip, self::DUREE_BLOCAGE_REFUS);
            }
            self::noter($request, 'validation_refusee', $demande->utilisateur, $demande->utilisateur?->email);

            return response()->json([
                'message' => isset($donnees['refus'])
                    ? __('Connexion bloquée. Par prudence, changez votre mot de passe.')
                    : __('Mauvais nombre : la connexion est annulée par sécurité. Recommencez depuis l\'écran de connexion.'),
                'data' => ['valide' => false],
            ]);
        });
    }

    private function entrer(Request $request, ValidationConnexion $demande, ?int $codesRestants = null): JsonResponse
    {
        $super = $demande->utilisateur;
        if ($super === null || ! $this->droits->peutGererLaPlateforme($super)) {
            throw new AccessDeniedHttpException(__('Ce compte est désactivé ou bloqué.'));
        }

        $demande->update(['statut' => 'utilisee']);
        $request->session()->forget(self::SESSION);
        $profil = $this->ouvrirSession($request, $super);

        return response()->json(['data' => $profil + ['codes_secours_restants' => $codesRestants]]);
    }

    private function demandeDeLaSession(Request $request): ValidationConnexion
    {
        $id = $request->hasSession() ? $request->session()->get(self::SESSION) : null;
        $demande = $id === null ? null : ValidationConnexion::whereKey($id)->lockForUpdate()->first();

        return $demande ?? throw new HttpException(410, __('Aucune connexion en attente. Recommencez.'));
    }

    private function demandeDuLien(string $jeton, bool $verrou = false): ValidationConnexion
    {
        $requete = ValidationConnexion::where('jeton', ValidationConnexion::empreinte($jeton));
        $demande = ($verrou ? $requete->lockForUpdate() : $requete)->first();
        if ($demande === null || ! $demande->ouverte()) {
            throw new HttpException(410, __('Ce lien n\'est plus valable (déjà utilisé ou plus de :valeur minutes). Recommencez depuis l\'écran de connexion.', ['valeur' => ValidationConnexion::DUREE_MINUTES]));
        }

        return $demande;
    }

    private static function refuserSiBloque(string $cle, int $maximum): void
    {
        if (RateLimiter::tooManyAttempts($cle, $maximum)) {
            throw ValidationException::withMessages([
                'email' => __('Trop d\'essais. Réessayez dans :valeur minute(s).', ['valeur' => (int) ceil(RateLimiter::availableIn($cle) / 60)]),
            ])->status(429);
        }
    }

    /** Une alerte qui ne part pas ne doit jamais empêcher la réponse. */
    private static function envoyerSansBloquer(Utilisateur $super, AlerteEssaisRates $alerte): void
    {
        try {
            $super->notify($alerte);
        } catch (Throwable $erreur) {
            report($erreur);
        }
    }
}
