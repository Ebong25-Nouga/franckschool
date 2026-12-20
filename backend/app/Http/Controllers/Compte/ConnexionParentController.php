<?php

namespace App\Http\Controllers\Compte;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Acces\ReglesMotDePasse;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Domaines\Etablissement\NomCourt;
use App\Socle\Contacts\Telephone;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;
use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * Connexion des parents (lot 9c, décision 103) sur la page de leur école
 * (franckschool.cm/etoiles-k7m) : leur téléphone et un code de 6 chiffres.
 *
 *  - Le téléphone est cherché seulement parmi les parents de CETTE école (fiche « tuteur »).
 *  - 5 codes faux : le compte est bloqué 30 minutes (bloque_jusqu_au).
 *  - Code provisoire donné par le secrétariat (7 jours) : il ouvre seulement l'étape
 *    « Choisissez votre code » ; la session s'ouvre avec le code choisi.
 */
class ConnexionParentController extends ConnexionController
{
    private const ESSAIS_AVANT_BLOCAGE = 5;

    private const MINUTES_BLOCAGE = 30;

    /** Depuis une adresse IP, tous numéros confondus : 30 codes faux par quart d'heure. */
    private const ESSAIS_PAR_IP = 30;

    /** Minutes pour choisir son code après le code provisoire. */
    private const MINUTES_POUR_CHOISIR = 15;

    private const MESSAGE_REFUS_PARENT = 'Numéro ou code incorrect.';

    public function connecter(Request $request): JsonResponse
    {
        $donnees = $request->validate([
            'ecole' => ['required', 'string', 'max:60', 'regex:/^'.NomCourt::MOTIF_ROUTE.'$/'],
            'telephone' => ['required', 'string', 'max:30'],
            'code' => ['required', 'string', 'max:20'],
        ]);

        if (! $request->hasSession()) {
            throw new HttpException(400, 'Connexion possible seulement depuis le site FRANCK SCHOOL.');
        }

        $cleIp = 'connexion-parent-ip:'.$request->ip();
        if (RateLimiter::tooManyAttempts($cleIp, self::ESSAIS_PAR_IP)) {
            throw ValidationException::withMessages(['telephone' => 'Trop d\'essais depuis cet appareil. Réessayez dans '
                .(int) ceil(RateLimiter::availableIn($cleIp) / 60).' minute(s).'])->status(429);
        }

        $compte = $this->chercherParent($donnees['ecole'], $donnees['telephone']);

        if ($compte?->bloque_jusqu_au !== null && $compte->bloque_jusqu_au->isFuture()) {
            // Les essais sur un compte bloqué comptent aussi pour l'appareil.
            RateLimiter::hit($cleIp, 900);
            throw ValidationException::withMessages(['code' => self::messageBlocage($compte)])->status(429);
        }

        $codeJuste = Hash::check($donnees['code'], $compte?->password ?? self::empreinteFactice());

        if ($compte === null || ! $codeJuste) {
            RateLimiter::hit($cleIp, 900);
            self::noter($request, 'echouee', $compte, null);
            if ($compte !== null && $this->compterEchec($compte)) {
                throw ValidationException::withMessages(['code' => self::messageBlocage($compte->refresh())])->status(429);
            }

            throw ValidationException::withMessages(['code' => self::MESSAGE_REFUS_PARENT]);
        }

        RateLimiter::clear('connexion-parent:'.$compte->id);
        $this->verifierCompte($compte);

        if ($compte->code_provisoire_expire_le !== null) {
            if ($compte->code_provisoire_expire_le->isPast()) {
                throw new HttpException(410, 'Ce code provisoire n\'est plus valable (7 jours passés ou trop d\'essais faux). Demandez un nouveau code au secrétariat de l\'école.');
            }
            $request->session()->regenerate();
            // On garde la date du code : si le secrétariat en donne un autre, cette étape ne vaut plus.
            $request->session()->put('choisir_code', ['id' => $compte->id, 'le' => now()->getTimestamp(),
                'code_du' => $compte->code_provisoire_expire_le->getTimestamp()]);

            return response()->json(['data' => ['doit_choisir_code' => true],
                'message' => 'Bienvenue ! Choisissez maintenant votre propre code de 6 chiffres.']);
        }

        return response()->json(['data' => $this->ouvrirSession($request, $compte)]);
    }

    /** Après le code provisoire : le parent choisit son code, puis entre. */
    public function choisirCode(Request $request): JsonResponse
    {
        $donnees = $request->validate([
            'mot_de_passe' => ['required', 'string', 'confirmed', ...ReglesMotDePasse::parent()],
        ], [
            'mot_de_passe.regex' => 'Le code a exactement 6 chiffres.',
            'mot_de_passe.confirmed' => 'Les deux codes ne sont pas identiques.',
        ]);

        $attente = $request->hasSession() ? $request->session()->get('choisir_code') : null;
        if (! is_array($attente) || now()->getTimestamp() - (int) $attente['le'] > self::MINUTES_POUR_CHOISIR * 60) {
            throw new HttpException(410, 'Le temps pour choisir votre code est passé. Reconnectez-vous avec le code du secrétariat.');
        }

        $compte = DB::transaction(function () use ($attente, $donnees) {
            $compte = Utilisateur::lockForUpdate()->find($attente['id']);
            // Le secrétariat a pu donner un autre code entre-temps : on recommence.
            if ($compte === null || $compte->code_provisoire_expire_le === null || $compte->code_provisoire_expire_le->isPast()
                || $compte->code_provisoire_expire_le->getTimestamp() !== (int) ($attente['code_du'] ?? 0)) {
                throw new HttpException(410, 'Ce code provisoire n\'est plus valable. Reconnectez-vous avec le dernier code du secrétariat.');
            }
            if (Hash::check($donnees['mot_de_passe'], $compte->password)) {
                throw ValidationException::withMessages(['mot_de_passe' => 'Choisissez un code différent de celui du secrétariat.']);
            }
            $compte->forceFill([
                'password' => $donnees['mot_de_passe'],
                'code_provisoire_expire_le' => null,
                'mot_de_passe_change_le' => now(),
            ])->save();

            return $compte;
        });

        $request->session()->forget('choisir_code');
        $this->verifierCompte($compte);

        return response()->json(['data' => $this->ouvrirSession($request, $compte)]);
    }

    /** Le compte du parent dont la fiche porte ce numéro dans cette école, ou null. */
    private function chercherParent(string $ecole, string $telephone): ?Utilisateur
    {
        if (! Telephone::estValide($telephone)) {
            return null;
        }

        $etablissementId = Etablissement::where('slug', $ecole)->value('id');
        $compteId = $etablissementId === null ? null : DB::table('tuteurs')
            ->where('etablissement_id', $etablissementId)
            ->where('telephone', Telephone::normaliser($telephone))
            ->whereNull('deleted_at')
            ->value('utilisateur_id');

        return $compteId === null ? null : Utilisateur::where('etablissement_id', $etablissementId)->find($compteId);
    }

    public const ECHECS_MAX_PROVISOIRE = 15;

    public static function cleEchecsProvisoire(int $compteId): string
    {
        return 'code-provisoire-echecs:'.$compteId;
    }

    /** Compte un code faux ; au 5e, bloque le compte 30 minutes. Renvoie true s'il vient d'être bloqué. */
    private function compterEchec(Utilisateur $compte): bool
    {
        // Code provisoire : 15 essais faux en tout et il est annulé (le secrétariat en redonne un).
        if ($compte->code_provisoire_expire_le !== null
            && RateLimiter::hit(self::cleEchecsProvisoire($compte->id), 7 * 86400) >= self::ECHECS_MAX_PROVISOIRE) {
            $compte->forceFill(['code_provisoire_expire_le' => now()->subSecond()])->saveQuietly();
        }

        $cle = 'connexion-parent:'.$compte->id;
        if (RateLimiter::hit($cle, self::MINUTES_BLOCAGE * 60) < self::ESSAIS_AVANT_BLOCAGE) {
            return false;
        }

        RateLimiter::clear($cle);
        $compte->forceFill(['bloque_jusqu_au' => now()->addMinutes(self::MINUTES_BLOCAGE)])->saveQuietly();
        $compte->fermerSessions();

        return true;
    }

    private function verifierCompte(Utilisateur $compte): void
    {
        $this->refuserSiEcoleSuspendue($compte);
        if ($this->espace($compte) !== 'parent') {
            throw new AccessDeniedHttpException('Ce compte est désactivé. Contactez le secrétariat de l\'école.');
        }
    }

    private static function messageBlocage(Utilisateur $compte): string
    {
        $minutes = max(1, (int) ceil(now()->diffInSeconds($compte->bloque_jusqu_au) / 60));

        return "Trop de codes faux : votre compte est bloqué {$minutes} minute(s). Si vous avez oublié votre code, demandez-en un nouveau au secrétariat.";
    }
}
