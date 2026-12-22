<?php

namespace App\Http\Controllers\Compte;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Domaines\Etablissement\NomCourt;
use App\Socle\Contacts\Telephone;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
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
 *  - 5 codes faux : 15 minutes d'attente ; 10 en 24 h : il faut un « Nouveau code » (décision 115).
 *  - Décision 106 : le code est donné par le secrétariat et ne change plus de lui-même
 *    (pas d'étape « Choisissez votre code »). Un ancien code provisoire de 7 jours déjà
 *    passé est refusé : le secrétariat donne un « Nouveau code ».
 */
class ConnexionParentController extends ConnexionController
{
    /** Un numéro sur un appareil : 5 codes faux, puis 15 minutes d'attente. */
    private const ESSAIS_AVANT_ATTENTE = 5;

    private const DUREE_ATTENTE = 900;

    /** Un numéro, tous appareils confondus : 10 codes faux en 24 h, et il faut un « Nouveau code ». */
    private const ESSAIS_AVANT_BLOCAGE = 10;

    private const DUREE_SUIVI_PARENT = 86400;

    private const JOURS_DE_BLOCAGE = 365;

    /** Tout le Wi-Fi, tous numéros confondus : 100 codes faux, puis 15 minutes d'attente. */
    private const ESSAIS_PAR_IP = 100;

    private const DUREE_BLOCAGE_IP = 900;

    private const MESSAGE_REFUS_PARENT = 'Numéro ou code incorrect.';

    public function connecter(Request $request): JsonResponse
    {
        $donnees = $request->validate([
            'ecole' => ['required', 'string', 'max:60', 'regex:/^'.NomCourt::MOTIF_ROUTE.'$/'],
            'telephone' => ['required', 'string', 'max:30'],
            'code' => ['required', 'string', 'max:20'],
        ]);

        if (! $request->hasSession()) {
            throw new HttpException(400, __('Connexion possible seulement depuis le site FRANCK SCHOOL.'));
        }

        $cleIp = 'connexion-parent-ip:'.$request->ip();
        if (RateLimiter::tooManyAttempts($cleIp, self::ESSAIS_PAR_IP)) {
            throw self::attendreTous($cleIp);
        }

        // Un numéro qui n'existe pas est traité exactement comme celui d'un parent : on ne peut pas
        // deviner qui est parent. L'empreinte du code fait repartir les compteurs à zéro après « Nouveau code ».
        $compte = $this->chercherParent($donnees['ecole'], $donnees['telephone']);
        $numero = $donnees['ecole'].'|'.self::numeroPourCompteur($donnees['telephone']).'|'.substr(hash('sha256', (string) $compte?->password), 0, 16);
        $cleNumero = 'connexion-parent-numero:'.$numero.'|'.$request->ip();
        $cleTotal = 'connexion-parent-total:'.$numero;
        $cleBlocage = 'connexion-parent-bloque:'.$numero;

        if (Cache::has($cleBlocage)) {
            throw self::numeroBloque();
        }
        if (RateLimiter::tooManyAttempts($cleNumero, self::ESSAIS_AVANT_ATTENTE)) {
            throw self::tropDEssais($cleNumero);
        }

        // Compté AVANT de vérifier le code : 300 demandes envoyées en même temps n'offrent pas 300 essais.
        // Le total du numéro vient en dernier : chaque essai compté là est vraiment vérifié, donc le 10e bloque.
        $essaisIci = RateLimiter::hit($cleNumero, self::DUREE_ATTENTE);
        if ($essaisIci > self::ESSAIS_AVANT_ATTENTE) {
            throw self::tropDEssais($cleNumero);
        }
        if (RateLimiter::hit($cleIp, self::DUREE_BLOCAGE_IP) > self::ESSAIS_PAR_IP) {
            throw self::attendreTous($cleIp);
        }
        // Pas RateLimiter::hit ici : au tout début, des demandes envoyées en même temps lui font oublier des essais.
        Cache::add($cleTotal, 0, self::DUREE_SUIVI_PARENT);
        $essaisEnTout = (int) Cache::increment($cleTotal);
        if ($essaisEnTout > self::ESSAIS_AVANT_BLOCAGE) {
            throw self::numeroBloque();
        }

        $codeJuste = Hash::check($donnees['code'], $compte?->password ?? self::empreinteFactice());
        $bloqueAvant = $compte?->bloque_jusqu_au !== null && $compte->bloque_jusqu_au->isFuture();

        if ($compte === null || ! $codeJuste || $bloqueAvant) {
            self::noter($request, 'echouee', $compte, null);
            if ($essaisEnTout === self::ESSAIS_AVANT_BLOCAGE) {
                $this->bloquerNumero($cleBlocage, $compte);
                throw self::numeroBloque();
            }
            if ($essaisIci === self::ESSAIS_AVANT_ATTENTE) {
                throw self::tropDEssais($cleNumero);
            }

            throw ValidationException::withMessages(['code' => self::MESSAGE_REFUS_PARENT]);
        }

        // Un bon code ne compte pas dans les erreurs du Wi-Fi.
        RateLimiter::decrement($cleIp, self::DUREE_BLOCAGE_IP);
        RateLimiter::clear($cleNumero);
        Cache::forget($cleTotal);
        $this->verifierCompte($compte);

        if ($compte->code_provisoire_expire_le?->isPast()) {
            throw new HttpException(410, __('Ce code n\'est plus valable. Demandez un nouveau code au secrétariat de l\'école.'));
        }

        return response()->json(['data' => $this->ouvrirSession($request, $compte)]);
    }

    /**
     * Décision 115 : 10 codes faux, le code ne sert plus, sur aucun appareil. Le secrétariat donne un
     * « Nouveau code ». La date passée garde le blocage même si le cache est vidé. Un parent déjà
     * connecté le reste : un inconnu qui tape de faux codes ne doit pas le mettre dehors.
     */
    private function bloquerNumero(string $cleBlocage, ?Utilisateur $compte): void
    {
        Cache::put($cleBlocage, true, now()->addDays(self::JOURS_DE_BLOCAGE));

        if ($compte !== null && $this->espace($compte) === 'parent') {
            $compte->forceFill(['code_provisoire_expire_le' => now()->subSecond()])->save();
        }
    }

    private static function attendreTous(string $cleIp): ValidationException
    {
        return ValidationException::withMessages(['telephone' => __('Trop d\'essais depuis cet appareil. Réessayez dans :valeur minute(s).', ['valeur' => max(1, (int) ceil(RateLimiter::availableIn($cleIp) / 60))])])->status(429);
    }

    private static function numeroBloque(): ValidationException
    {
        return ValidationException::withMessages(['code' => __('Trop d\'erreurs : ce numéro est bloqué. Demandez un nouveau code au secrétariat de l\'école.')])->status(429);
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

    /** Le numéro sous une seule forme (« 6 77 12 34 56 » = « 677123456 »), même s'il n'est pas valide. */
    private static function numeroPourCompteur(string $telephone): string
    {
        return Telephone::estValide($telephone) ? Telephone::normaliser($telephone) : mb_strtolower(trim($telephone));
    }

    /** Même message pour tous les numéros, qu'un parent les ait ou non. */
    private static function tropDEssais(string $cleNumero): ValidationException
    {
        return ValidationException::withMessages(['code' => __('Trop d\'essais avec ce numéro sur cet appareil. Réessayez dans :valeur minute(s).', [
            'valeur' => max(1, (int) ceil(RateLimiter::availableIn($cleNumero) / 60)),
        ])])->status(429);
    }

    private function verifierCompte(Utilisateur $compte): void
    {
        $this->refuserSiEcoleSuspendue($compte);
        if ($this->espace($compte) !== 'parent') {
            throw new AccessDeniedHttpException(__('Ce compte est désactivé. Contactez le secrétariat de l\'école.'));
        }
    }
}
