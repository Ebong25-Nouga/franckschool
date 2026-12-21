<?php

namespace App\Http\Controllers\Compte;

use App\Domaines\Acces\Modeles\Utilisateur;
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
 *  - Décision 106 : le code est donné par le secrétariat et ne change plus de lui-même
 *    (pas d'étape « Choisissez votre code »). Un ancien code provisoire de 7 jours déjà
 *    passé est refusé : le secrétariat donne un « Nouveau code ».
 */
class ConnexionParentController extends ConnexionController
{
    private const ESSAIS_AVANT_BLOCAGE = 5;

    private const MINUTES_BLOCAGE = 30;

    /** Codes faux par compte et par jour, tous appareils confondus (lot 11, faille 1.2). */
    private const PLAFOND_PAR_JOUR = 50;

    /** Depuis une adresse IP, tous numéros confondus : 30 codes faux par quart d'heure. */
    private const ESSAIS_PAR_IP = 30;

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
            throw ValidationException::withMessages(['telephone' => __('Trop d\'essais depuis cet appareil. Réessayez dans :valeur minute(s).', ['valeur' => (int) ceil(RateLimiter::availableIn($cleIp) / 60)])])->status(429);
        }

        // Lot 11 (faille 1.2) : les essais sont comptés par numéro ET par appareil.
        // Un inconnu ne bloque donc que lui-même, et un numéro qui n'existe pas est
        // traité exactement comme celui d'un parent (on ne peut pas deviner qui est parent).
        $cleNumero = 'connexion-parent-numero:'.$donnees['ecole'].'|'.self::numeroPourCompteur($donnees['telephone']).'|'.$request->ip();
        if (RateLimiter::tooManyAttempts($cleNumero, self::ESSAIS_AVANT_BLOCAGE)) {
            RateLimiter::hit($cleIp, 900);
            throw self::tropDEssais($cleNumero);
        }

        $compte = $this->chercherParent($donnees['ecole'], $donnees['telephone']);
        $cleCompte = $compte === null ? null : 'connexion-parent:'.$compte->id;

        $codeJuste = Hash::check($donnees['code'], $compte?->password ?? self::empreinteFactice());
        // Plafond discret, tous appareils confondus : même un bon code est refusé, avec le même message.
        $plafondAtteint = $cleCompte !== null && RateLimiter::tooManyAttempts($cleCompte, self::PLAFOND_PAR_JOUR);
        $bloqueAvant = $compte?->bloque_jusqu_au !== null && $compte->bloque_jusqu_au->isFuture();

        if ($compte === null || ! $codeJuste || $plafondAtteint || $bloqueAvant) {
            RateLimiter::hit($cleIp, 900);
            self::noter($request, 'echouee', $compte, null);
            if ($cleCompte !== null) {
                RateLimiter::hit($cleCompte, 86400);
            }
            if (RateLimiter::hit($cleNumero, self::MINUTES_BLOCAGE * 60) >= self::ESSAIS_AVANT_BLOCAGE) {
                throw self::tropDEssais($cleNumero);
            }

            throw ValidationException::withMessages(['code' => self::MESSAGE_REFUS_PARENT]);
        }

        RateLimiter::clear($cleNumero);
        RateLimiter::clear($cleCompte);
        $this->verifierCompte($compte);

        if ($compte->code_provisoire_expire_le?->isPast()) {
            throw new HttpException(410, __('Ce code n\'est plus valable. Demandez un nouveau code au secrétariat de l\'école.'));
        }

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
