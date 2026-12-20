<?php

namespace App\Http\Controllers\Compte;

use App\Domaines\Acces\DroitsEffectifs;
use App\Domaines\Acces\Modeles\Utilisateur;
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

/**
 * Connexion par e-mail et mot de passe (étape 5a, décision 084).
 *
 * Session par cookie Sanctum (jamais de jeton dans le navigateur) :
 * le site demande /sanctum/csrf-cookie, puis POST /api/v1/connexion.
 * Un compte appartient à une école (décision 066) : on envoie le lien de
 * l'école (« etoiles »), ou rien pour le Super Admin.
 *
 * Sécurité : message unique quand l'e-mail ou le mot de passe est faux (on ne
 * révèle pas qu'un compte existe), 5 essais par minute pour un e-mail et une
 * adresse IP, nouvel identifiant de session après la connexion.
 *
 * Lot 9a (décision 101) : chaque essai va dans journal_connexions. Le Super Admin
 * n'entre plus ici : il passe par son adresse secrète (ConnexionPlateformeController).
 */
class ConnexionController extends Controller
{
    private const ESSAIS_PAR_MINUTE = 5;

    /** Sur l'e-mail seul, toutes adresses IP confondues : 20 essais faux par quart d'heure. */
    private const ESSAIS_PAR_COMPTE = 20;

    private const DUREE_BLOCAGE_COMPTE = 900;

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
            throw new HttpException(400, 'Connexion possible seulement depuis le site FRANCK SCHOOL.');
        }

        $cle = 'connexion:'.Str::lower($donnees['email']).'|'.$request->ip();
        // Deuxième limite, sur l'e-mail seul : changer d'adresse IP ne permet pas d'essayer sans fin.
        $cleCompte = 'connexion-compte:'.Str::lower($donnees['email']);

        foreach ([[$cle, self::ESSAIS_PAR_MINUTE], [$cleCompte, self::ESSAIS_PAR_COMPTE]] as [$cleLimite, $maximum]) {
            if (RateLimiter::tooManyAttempts($cleLimite, $maximum)) {
                throw ValidationException::withMessages([
                    'email' => 'Trop d\'essais. Réessayez dans '.RateLimiter::availableIn($cleLimite).' secondes.',
                ])->status(429);
            }
        }

        $utilisateur = $this->chercher($donnees['ecole'] ?? null, $donnees['email']);

        // Hash::check même sans compte : même durée de réponse, on ne devine pas les e-mails.
        $motDePasseJuste = Hash::check($donnees['mot_de_passe'], $utilisateur?->password ?? self::empreinteFactice());

        if ($utilisateur === null || ! $motDePasseJuste) {
            RateLimiter::hit($cle, 60);
            RateLimiter::hit($cleCompte, self::DUREE_BLOCAGE_COMPTE);
            self::noter($request, 'echouee', $utilisateur, $donnees['email']);

            throw ValidationException::withMessages(['email' => self::MESSAGE_REFUS]);
        }

        RateLimiter::clear($cle);
        RateLimiter::clear($cleCompte);

        $this->refuserSiEcoleSuspendue($utilisateur);

        if ($this->espace($utilisateur) === null) {
            throw new AccessDeniedHttpException('Ce compte est désactivé ou bloqué. Contactez l\'administration de l\'école.');
        }

        return response()->json(['data' => $this->ouvrirSession($request, $utilisateur)]);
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
            throw new AccessDeniedHttpException('Ce compte est désactivé ou bloqué.');
        }

        return response()->json(['data' => $this->profil($utilisateur)]);
    }

    public function deconnecter(Request $request): JsonResponse
    {
        Auth::guard('web')->logout();

        if ($request->hasSession()) {
            $request->session()->invalidate();
            $request->session()->regenerateToken();
        }

        return response()->json(['message' => 'Vous êtes déconnecté.']);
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
    private function refuserSiEcoleSuspendue(Utilisateur $utilisateur): void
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
            'ecole' => $ecole === null ? null : ['lien' => $ecole->slug, 'nom' => $ecole->nom],
            'droits' => $utilisateur->etablissement_id === null
                ? []
                : $this->droits->codesDansLEcole($utilisateur, $utilisateur->etablissement_id),
            'abonnement' => $abonnement === null ? null : Echeances::etat($abonnement, Tarifs::reglages()),
        ];
    }
}
