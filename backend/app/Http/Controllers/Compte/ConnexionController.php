<?php

namespace App\Http\Controllers\Compte;

use App\Domaines\Acces\DroitsEffectifs;
use App\Domaines\Acces\Modeles\CodeConnexion;
use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Acces\Notifications\AlerteEssaisRates;
use App\Domaines\Acces\Notifications\MessageCompte;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Domaines\Etablissement\NomCourt;
use App\Domaines\Plateforme\Echeances;
use App\Domaines\Plateforme\Tarifs;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Throwable;

/**
 * Connexion par e-mail et mot de passe (étape 5a, décision 084).
 *
 * Session par cookie Sanctum (jamais de jeton dans le navigateur) :
 * le site demande /sanctum/csrf-cookie, puis POST /api/v1/connexion.
 * Un compte appartient à une école (décision 066) : on envoie le lien de
 * l'école (« etoiles »), ou rien pour le Super Admin.
 *
 * Sécurité : message unique quand l'e-mail ou le mot de passe est faux (on ne
 * révèle pas qu'un compte existe), nouvel identifiant de session après la connexion.
 * Lot 9b (décision 102) : 5 faux sur un compte → alerte par e-mail, et à la connexion
 * suivante un code de 6 chiffres est envoyé par e-mail en plus du mot de passe.
 * Décision 111 : 5 faux sur un compte depuis une adresse IP → ce compte attend 15 minutes
 * sur cette adresse ; toute l'adresse (le Wi-Fi de l'école) n'attend qu'après 100 faux (décision 115).
 *
 * Lot 9a (décision 101) : chaque essai va dans journal_connexions. Le Super Admin
 * n'entre plus ici : il passe par son adresse secrète (ConnexionPlateformeController).
 */
class ConnexionController extends Controller
{
    /** Un compte depuis une adresse IP : 5 mots de passe faux, puis 15 minutes d'attente. */
    private const ESSAIS_PAR_COMPTE_ET_IP = 5;

    /** Tous comptes confondus : une école entière partage l'adresse IP de son Wi-Fi (décisions 111 et 115). */
    private const ESSAIS_PAR_IP = 100;

    private const DUREE_BLOCAGE_IP = 900;

    /** Sur un compte, toutes adresses IP confondues : 20 essais faux par quart d'heure. */
    private const ESSAIS_PAR_COMPTE = 20;

    private const DUREE_BLOCAGE_COMPTE = 900;

    /** Après 5 essais faux sur un compte (en 24 h), un code par e-mail est demandé en plus. */
    private const ESSAIS_AVANT_CODE = 5;

    private const DUREE_SUIVI = 86400;

    /** Au plus 3 codes e-mail par heure et par compte : pas de boîte inondée, pas d'essais sans fin. */
    private const CODES_PAR_HEURE = 3;

    protected const MESSAGE_REFUS = 'E-mail ou mot de passe incorrect.';

    public const MESSAGE_SUSPENDUE = 'Cet établissement est momentanément suspendu. Contactez l\'administration de l\'école.';

    public const MESSAGE_EXPIRE = 'L\'abonnement de cet établissement est terminé. Contactez l\'administration de l\'école.';

    /** Ordre de l'espace ouvert quand une personne a plusieurs comptes dans l'école. */
    private const ESPACE_PAR_TYPE = ['administrateur' => 'admin', 'secretaire' => 'secretaire', 'professeur' => 'prof', 'parent' => 'parent'];

    public function __construct(protected DroitsEffectifs $droits) {}

    public function connecter(Request $request): JsonResponse
    {
        $donnees = $request->validate([
            'ecole' => ['sometimes', 'nullable', 'string', 'max:60', 'regex:/^'.NomCourt::MOTIF_ROUTE.'$/'],
            'email' => ['required', 'string', 'email', 'max:190'],
            'mot_de_passe' => ['required', 'string', 'max:200'],
        ]);

        if (! $request->hasSession()) {
            throw new HttpException(400, __('Connexion possible seulement depuis le site FRANCK SCHOOL.'));
        }

        $ecole = (string) ($donnees['ecole'] ?? '');
        $utilisateur = $this->chercher($donnees['ecole'] ?? null, $donnees['email']);
        $email = Str::lower($utilisateur->email ?? $donnees['email']);
        $cleIp = 'connexion-ip:'.$request->ip();
        // $cleCompte : changer d'adresse IP (VPN) ne permet pas d'essayer sans fin sur un même compte.
        [$cleCompteIp, $cleCompte, $cleSuivi] = self::clesDuCompte($ecole, $email, (string) $request->ip());

        foreach ([[$cleCompteIp, self::ESSAIS_PAR_COMPTE_ET_IP], [$cleIp, self::ESSAIS_PAR_IP], [$cleCompte, self::ESSAIS_PAR_COMPTE]] as [$cleLimite, $maximum]) {
            if (RateLimiter::tooManyAttempts($cleLimite, $maximum)) {
                throw self::attendre($cleLimite);
            }
        }

        // Compté AVANT de vérifier le mot de passe : 300 demandes envoyées en même temps n'offrent pas 300 essais.
        foreach ([[$cleCompteIp, self::ESSAIS_PAR_COMPTE_ET_IP, self::DUREE_BLOCAGE_IP], [$cleCompte, self::ESSAIS_PAR_COMPTE, self::DUREE_BLOCAGE_COMPTE], [$cleIp, self::ESSAIS_PAR_IP, self::DUREE_BLOCAGE_IP]] as [$cleLimite, $maximum, $duree]) {
            if (RateLimiter::hit($cleLimite, $duree) > $maximum) {
                throw self::attendre($cleLimite);
            }
        }

        // Hash::check même sans compte : même durée de réponse, on ne devine pas les e-mails.
        $motDePasseJuste = Hash::check($donnees['mot_de_passe'], $utilisateur?->password ?? self::empreinteFactice());

        if ($utilisateur === null || ! $motDePasseJuste) {
            $essais = RateLimiter::hit($cleSuivi, self::DUREE_SUIVI);
            self::noter($request, 'echouee', $utilisateur, $email);
            if ($utilisateur !== null && $essais % self::ESSAIS_AVANT_CODE === 0) {
                $this->alerter($utilisateur, $essais, (string) $request->ip());
            }

            throw ValidationException::withMessages(['email' => self::MESSAGE_REFUS]);
        }

        // L'adresse IP perd seulement l'essai de cette demande, pas les autres : un bon mot de passe sur un autre compte
        // ne doit pas offrir de nouveaux essais (relecture sécurité lot 9).
        RateLimiter::decrement($cleIp, self::DUREE_BLOCAGE_IP);
        RateLimiter::clear($cleCompte);
        RateLimiter::clear($cleCompteIp);

        $this->refuserSiEcoleSuspendue($utilisateur);

        if ($this->espace($utilisateur) === null) {
            throw new AccessDeniedHttpException(__('Ce compte est désactivé ou bloqué. Contactez l\'administration de l\'école.'));
        }

        if (RateLimiter::attempts($cleSuivi) >= self::ESSAIS_AVANT_CODE) {
            return $this->envoyerCode($request, $utilisateur, $cleSuivi);
        }

        RateLimiter::clear($cleSuivi);

        return response()->json(['data' => $this->ouvrirSession($request, $utilisateur)]);
    }

    private static function attendre(string $cleLimite): ValidationException
    {
        return ValidationException::withMessages([
            'email' => __('Trop d\'essais. Réessayez dans :valeur minute(s).', ['valeur' => max(1, (int) ceil(RateLimiter::availableIn($cleLimite) / 60))]),
        ])->status(429);
    }

    /**
     * Les compteurs d'essais faux d'un compte : sur cette adresse IP, partout, et sur 24 h.
     * MySQL trouve le même compte avec ou sans accents (« secrétaire@ ») : c'est lui qui dit quels
     * e-mails sont identiques. Sinon chaque façon de l'écrire donnerait 5 essais de plus, et le
     * blocage montrerait quels comptes existent.
     *
     * @return array{string, string, string}
     */
    public static function clesDuCompte(string $ecole, string $email, string $ip): array
    {
        $poids = DB::scalar('select hex(weight_string(convert(? using utf8mb4) collate utf8mb4_unicode_ci))', [$email]);
        $compte = $ecole.'|'.hash('sha256', (string) $poids);

        return ['connexion-compte-ip:'.$compte.'|'.$ip, 'connexion-compte:'.$compte, 'connexion-suivi:'.$compte];
    }

    /**
     * Après 5 essais faux sur le compte : le bon mot de passe ne suffit plus, un code
     * de 6 chiffres part par e-mail (10 minutes). Rien n'est ouvert avant ce code.
     */
    private function envoyerCode(Request $request, Utilisateur $utilisateur, string $cleSuivi): JsonResponse
    {
        if ($utilisateur->email === null) {
            throw new AccessDeniedHttpException(__('Ce compte a besoin d\'un code envoyé par e-mail, mais il n\'a pas d\'e-mail. Demandez à l\'administration de l\'école.'));
        }

        $cleCodes = 'code-envoye:'.$utilisateur->id;
        if (RateLimiter::tooManyAttempts($cleCodes, self::CODES_PAR_HEURE)) {
            return response()->json([
                'message' => __('Trop de codes demandés pour ce compte. Réessayez dans :max minute(s).', ['max' => max(1, (int) ceil(RateLimiter::availableIn($cleCodes) / 60))]),
            ], 429);
        }
        RateLimiter::hit($cleCodes, 3600);

        $code = CodeConnexion::donner($utilisateur, (string) $request->ip());
        try {
            $utilisateur->notify(MessageCompte::code($code, $this->nomEcole($utilisateur)));
        } catch (Throwable $e) {
            report($e);

            throw new HttpException(503, __('Le code n\'a pas pu être envoyé par e-mail. Réessayez dans quelques minutes.'));
        }

        $request->session()->put('code_connexion', ['id' => $utilisateur->id, 'suivi' => $cleSuivi, 'le' => now()->getTimestamp()]);
        self::noter($request, 'code_envoye', $utilisateur, $utilisateur->email);

        return response()->json([
            'data' => ['code_requis' => true, 'email' => self::masquer($utilisateur->email)],
            'message' => __('Un code de 6 chiffres vient de partir dans votre boîte e-mail.'),
        ], 202);
    }

    /** Deuxième étape : le code reçu par e-mail ouvre la session. */
    public function entrerAvecCode(Request $request): JsonResponse
    {
        $donnees = $request->validate(['code' => ['required', 'string', 'regex:/^\d{6}$/']], [
            'code.regex' => 'Le code a 6 chiffres.',
        ]);

        $attente = $request->hasSession() ? $request->session()->get('code_connexion') : null;
        $utilisateur = is_array($attente) && now()->getTimestamp() - (int) $attente['le'] <= CodeConnexion::DUREE_MINUTES * 60
            ? Utilisateur::find($attente['id'])
            : null;
        if ($utilisateur === null) {
            throw new HttpException(410, __('Ce code n\'est plus valable. Recommencez la connexion.'));
        }

        $resultat = CodeConnexion::verifier($utilisateur, $donnees['code']);
        if ($resultat !== 'bon') {
            self::noter($request, 'code_refuse', $utilisateur, $utilisateur->email);
            if ($resultat !== 'faux') {
                $request->session()->forget('code_connexion');
            }

            throw match ($resultat) {
                'faux' => ValidationException::withMessages(['code' => __('Code incorrect.')]),
                default => new HttpException(410, __('Ce code n\'est plus valable. Recommencez la connexion.')),
            };
        }

        $this->refuserSiEcoleSuspendue($utilisateur);
        if ($this->espace($utilisateur) === null) {
            throw new AccessDeniedHttpException(__('Ce compte est désactivé ou bloqué. Contactez l\'administration de l\'école.'));
        }

        RateLimiter::clear((string) $attente['suivi']);
        $request->session()->forget('code_connexion');

        return response()->json(['data' => $this->ouvrirSession($request, $utilisateur)]);
    }

    /** E-mail d'alerte tous les 5 essais faux ; une panne d'e-mail ne bloque pas la réponse. */
    private function alerter(Utilisateur $utilisateur, int $essais, string $ip): void
    {
        if ($utilisateur->email === null) {
            return;
        }
        try {
            $utilisateur->notify(new AlerteEssaisRates($essais, $ip, 'mot de passe', $this->nomEcole($utilisateur)));
        } catch (Throwable $e) {
            report($e);
        }
    }

    protected function nomEcole(Utilisateur $utilisateur): string
    {
        return (string) (Etablissement::whereKey($utilisateur->etablissement_id)->value('nom') ?? 'FRANCK SCHOOL');
    }

    /** « jean.dupont@gmail.com » → « je•••@gmail.com » */
    protected static function masquer(string $email): string
    {
        [$nom, $domaine] = array_pad(explode('@', $email, 2), 2, '');

        return mb_substr($nom, 0, 2).'•••@'.$domaine;
    }

    /**
     * Ouvre la session : nouvel identifiant, heure de début et espace (pour
     * LimiterDureeSession), dernière connexion, journal. Rend le profil.
     *
     * @return array<string, mixed>
     */
    protected function ouvrirSession(Request $request, Utilisateur $utilisateur): array
    {
        Auth::guard('web')->login($utilisateur);
        $request->session()->regenerate();
        $profil = $this->profil($utilisateur);
        $request->session()->put([
            'connecte_le' => now()->getTimestamp(),
            'derniere_activite' => now()->getTimestamp(),
            'espace' => $profil['espace'],
        ]);
        $utilisateur->forceFill(['derniere_connexion_at' => now()])->saveQuietly();
        self::noter($request, 'reussie', $utilisateur, $utilisateur->email);

        return $profil;
    }

    /** Une ligne dans journal_connexions (l'e-mail tapé est gardé même sans compte). */
    protected static function noter(Request $request, string $resultat, ?Utilisateur $utilisateur, ?string $email): void
    {
        DB::table('journal_connexions')->insert([
            'utilisateur_id' => $utilisateur?->id,
            'etablissement_id' => $utilisateur?->etablissement_id,
            'email' => $email === null ? null : Str::limit(Str::lower($email), 186, ''),
            'ip' => (string) $request->ip(),
            'appareil' => self::appareil($request),
            'resultat' => $resultat,
            'created_at' => now(),
        ]);
    }

    /** « Chrome sur Windows » : assez pour se reconnaître, sans garder tout l'en-tête. */
    protected static function appareil(Request $request): ?string
    {
        $agent = (string) $request->userAgent();
        if ($agent === '') {
            return null;
        }
        $systeme = match (true) {
            str_contains($agent, 'Android') => 'Android',
            str_contains($agent, 'iPhone'), str_contains($agent, 'iPad') => 'iPhone/iPad',
            str_contains($agent, 'Windows') => 'Windows',
            str_contains($agent, 'Mac OS') => 'Mac',
            str_contains($agent, 'Linux') => 'Linux',
            default => 'appareil inconnu',
        };
        $navigateur = match (true) {
            str_contains($agent, 'Edg/') => 'Edge',
            str_contains($agent, 'OPR/') => 'Opera',
            str_contains($agent, 'Firefox/') => 'Firefox',
            str_contains($agent, 'Chrome/') => 'Chrome',
            str_contains($agent, 'Safari/') => 'Safari',
            default => 'navigateur inconnu',
        };

        return "{$navigateur} sur {$systeme}";
    }

    /** Empreinte calculée avec le coût réglé de l'application, pour que le temps de réponse soit le même. */
    protected static function empreinteFactice(): string
    {
        static $empreinte = null;

        return $empreinte ??= Hash::make(Str::random(32));
    }

    public function moi(Request $request): JsonResponse
    {
        /** @var Utilisateur $utilisateur */
        $utilisateur = $request->user();

        $this->refuserSiEcoleSuspendue($utilisateur);

        if ($this->espace($utilisateur) === null) {
            throw new AccessDeniedHttpException(__('Ce compte est désactivé ou bloqué.'));
        }

        return response()->json(['data' => $this->profil($utilisateur)]);
    }

    public function deconnecter(Request $request): JsonResponse
    {
        // Lot 9d : ce téléphone ne reçoit plus les notifications du compte après la déconnexion.
        $endpoint = $request->input('endpoint');
        $compte = Auth::guard('web')->user();
        if ($compte instanceof Utilisateur && is_string($endpoint) && $endpoint !== '' && strlen($endpoint) <= 500) {
            $compte->deletePushSubscription($endpoint);
        }

        Auth::guard('web')->logout();

        if ($request->hasSession()) {
            $request->session()->invalidate();
            $request->session()->regenerateToken();
        }

        return response()->json(['message' => __('Vous êtes déconnecté.')]);
    }

    private function chercher(?string $ecole, string $email): ?Utilisateur
    {
        $requete = Utilisateur::where('email', Str::lower($email));

        // Le Super Admin passe par son adresse secrète (lot 9a), jamais par ici.
        if ($ecole === null) {
            return null;
        }

        $etablissementId = Etablissement::where('slug', $ecole)->value('id');

        return $etablissementId === null ? null : $requete->where('etablissement_id', $etablissementId)->first();
    }

    /**
     * École suspendue par le Super Admin (lot 7b, décision 091) : tout le monde
     * est bloqué, parents compris, avec un message clair. Rien n'est supprimé.
     */
    protected function refuserSiEcoleSuspendue(Utilisateur $utilisateur): void
    {
        $statut = $utilisateur->etablissement_id === null ? null : Etablissement::whereKey($utilisateur->etablissement_id)->value('statut');
        match ($statut) {
            'suspendu' => throw new AccessDeniedHttpException(self::MESSAGE_SUSPENDUE),
            'expire' => throw new AccessDeniedHttpException(self::MESSAGE_EXPIRE),
            default => null,
        };
    }

    /** Espace ouvert à la connexion, ou null si le compte ne peut rien ouvrir. */
    protected function espace(Utilisateur $utilisateur): ?string
    {
        if ($utilisateur->etablissement_id === null) {
            return $this->droits->peutGererLaPlateforme($utilisateur) ? 'super' : null;
        }

        $types = $this->droits->typesDeComptes($utilisateur, $utilisateur->etablissement_id);

        foreach (self::ESPACE_PAR_TYPE as $type => $espace) {
            if (in_array($type, $types, true)) {
                return $espace;
            }
        }

        return null;
    }

    /** @return array<string, mixed> */
    protected function profil(Utilisateur $utilisateur): array
    {
        $ecole = $utilisateur->etablissement_id === null
            ? null
            : Etablissement::whereKey($utilisateur->etablissement_id)->first(['slug', 'nom']);

        $espace = $this->espace($utilisateur);
        // Bandeau de la direction (décision 094) : bientôt la fin, ou « Abonnement à payer ».
        $abonnement = $espace === 'admin' ? Echeances::courant((int) $utilisateur->etablissement_id) : null;

        return [
            'id' => $utilisateur->id,
            'nom' => $utilisateur->nomComplet(),
            'email' => $utilisateur->email,
            'espace' => $espace,
            'langue' => $utilisateur->langue ?? 'fr',
            'ecole' => $ecole === null ? null : ['lien' => $ecole->slug, 'nom' => $ecole->nom],
            'droits' => $utilisateur->etablissement_id === null
                ? []
                : $this->droits->codesDansLEcole($utilisateur, $utilisateur->etablissement_id),
            'abonnement' => $abonnement === null ? null : Echeances::etat($abonnement, Tarifs::reglages()),
        ];
    }
}
