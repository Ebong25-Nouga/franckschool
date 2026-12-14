<?php

namespace App\Domaines\Acces;

use App\Domaines\Acces\Actions\AjouterMembre;
use App\Domaines\Acces\Modeles\Utilisateur;
use Illuminate\Support\Facades\DB;

/**
 * Calcul des droits effectifs (audit technique, constat R6).
 *
 * Règles :
 *  - Compte utilisable : statut « actif », non supprimé, non bloqué
 *    (bloque_jusqu_au vide ou passé). Sinon aucun droit, Super Admin compris.
 *  - Permission de portée « plateforme » : réservée au Super Admin, quelle que
 *    soit la situation des écoles (il doit pouvoir rouvrir l'accès d'une école).
 *  - Permission d'école : il faut un compte « actif » dans une école active
 *    et non supprimée. Une école qui n'est pas à jour bloque TOUS ses comptes.
 *    (Au lot 7, « école active » sera calculé depuis l'abonnement.)
 *  - Un rôle du système ne compte que si le compte du même type est valide :
 *    un compte parent ne donne pas les droits d'un compte secrétaire désactivé.
 *    Les droits cochés un par un et les rôles personnalisés exigent un compte
 *    valide de secrétaire ou d'administrateur.
 *
 * Performance : pour une personne et une école, tous les codes sont calculés
 * en 2 requêtes, puis gardés en mémoire jusqu'à la fin de la requête HTTP ou
 * de la tâche (instance « scoped »). Aucun cache partagé entre requêtes.
 * La mémoire est effacée dès qu'une écriture touche une table de droits, ou
 * qu'une transaction est annulée (voir AppServiceProvider) : jamais de droit périmé.
 */
final class DroitsEffectifs
{
    /** Tables dont une écriture rend les droits calculés périmés. */
    public const TABLES_DES_DROITS = [
        'etablissements', 'etablissement_utilisateurs', 'utilisateurs', 'roles',
        'permissions', 'role_permissions', 'utilisateur_roles', 'utilisateur_permissions',
    ];

    /** Types de compte qui donnent accès aux droits de travail (cochés ou rôles personnalisés). */
    private const COMPTES_DE_TRAVAIL = ['administrateur', 'secretaire'];

    /** @var array<string, array<string, true>> codes par « utilisateur:école » */
    private array $codesParEcole = [];

    /** @var array<string, list<string>> types de comptes valides par « utilisateur:école » */
    private array $typesParEcole = [];

    /** @var array<string, true>|null */
    private ?array $codesPlateforme = null;

    public function aLaPermission(Utilisateur $utilisateur, string $code, ?int $etablissementId = null): bool
    {
        if (! self::compteUtilisable($utilisateur)) {
            return false;
        }

        if ($etablissementId !== null && isset($this->codesEcole($utilisateur, $etablissementId)[$code])) {
            return true;
        }

        return $utilisateur->est_super_admin && isset($this->codesPlateforme()[$code]);
    }

    /** L'utilisateur a-t-il, en ce moment, au moins un compte valide dans cette école ? */
    public function estMembreDe(Utilisateur $utilisateur, int $etablissementId): bool
    {
        return self::compteUtilisable($utilisateur)
            && $this->typesValides($utilisateur->id, $etablissementId) !== [];
    }

    /**
     * Peut-il entrer dans l'espace de la plateforme (/api/v1/plateforme) ?
     * Super Admin avec un compte utilisable (un compte bloqué n'a aucun droit, P3).
     */
    public function peutGererLaPlateforme(Utilisateur $utilisateur): bool
    {
        return $utilisateur->est_super_admin && self::compteUtilisable($utilisateur);
    }

    /**
     * Tous les codes de droits de la personne dans cette école (pour l'écran,
     * qui montre ou cache les menus ; le serveur revérifie à chaque demande).
     *
     * @return list<string>
     */
    public function codesDansLEcole(Utilisateur $utilisateur, int $etablissementId): array
    {
        return self::compteUtilisable($utilisateur)
            ? array_keys($this->codesEcole($utilisateur, $etablissementId))
            : [];
    }

    /**
     * Types des comptes valides (administrateur, secretaire, professeur, parent).
     *
     * @return list<string>
     */
    public function typesDeComptes(Utilisateur $utilisateur, int $etablissementId): array
    {
        return self::compteUtilisable($utilisateur) ? $this->typesValides($utilisateur->id, $etablissementId) : [];
    }

    /** Efface la mémoire : les prochains calculs relisent la base. */
    public function oublier(): void
    {
        $this->codesParEcole = [];
        $this->typesParEcole = [];
        $this->codesPlateforme = null;
    }

    /** Une requête SQL modifie-t-elle une table de droits ? */
    public static function requeteModifieLesDroits(string $sql): bool
    {
        if (preg_match('/^\s*(insert|update|delete|replace|truncate)\b/i', $sql) !== 1) {
            return false;
        }

        foreach (self::TABLES_DES_DROITS as $table) {
            if (str_contains($sql, "`{$table}`")) {
                return true;
            }
        }

        return false;
    }

    private static function compteUtilisable(Utilisateur $utilisateur): bool
    {
        return $utilisateur->statut === 'actif'
            && ! $utilisateur->trashed()
            && ($utilisateur->bloque_jusqu_au === null || $utilisateur->bloque_jusqu_au->isPast());
    }

    /** @return array<string, true> */
    private function codesEcole(Utilisateur $utilisateur, int $etablissementId): array
    {
        return $this->codesParEcole["{$utilisateur->id}:{$etablissementId}"]
            ??= $this->calculerCodesEcole($utilisateur->id, $etablissementId);
    }

    /** @return array<string, true> */
    private function calculerCodesEcole(int $utilisateurId, int $etablissementId): array
    {
        $types = $this->typesValides($utilisateurId, $etablissementId);

        if ($types === []) {
            return [];
        }

        $rolesDuSysteme = AjouterMembre::ROLE_PAR_TYPE;
        $rolesAutorises = array_values(array_intersect_key($rolesDuSysteme, array_flip($types)));
        $travail = array_intersect($types, self::COMPTES_DE_TRAVAIL) !== [];

        $parRoles = DB::table('utilisateur_roles as ur')
            ->join('roles as r', function ($jointure) {
                // Double garde : le rôle appartient à la même école que l'attribution.
                $jointure->on('r.id', '=', 'ur.role_id')->on('r.etablissement_id', '=', 'ur.etablissement_id');
            })
            ->join('role_permissions as rp', 'rp.role_id', '=', 'r.id')
            ->join('permissions as p', 'p.id', '=', 'rp.permission_id')
            ->where('ur.utilisateur_id', $utilisateurId)
            ->where('ur.etablissement_id', $etablissementId)
            ->where('p.portee', 'etablissement')
            ->select('r.code as role', 'p.code as permission');

        $directes = DB::table('utilisateur_permissions as up')
            ->join('permissions as p', 'p.id', '=', 'up.permission_id')
            ->where('up.utilisateur_id', $utilisateurId)
            ->where('up.etablissement_id', $etablissementId)
            ->where('p.portee', 'etablissement')
            ->selectRaw('NULL as role, p.code as permission');

        $codes = [];

        foreach ($parRoles->unionAll($directes)->get() as $ligne) {
            $accorde = match (true) {
                $ligne->role === null => $travail,
                in_array($ligne->role, $rolesDuSysteme, true) => in_array($ligne->role, $rolesAutorises, true),
                default => $travail,
            };

            if ($accorde) {
                $codes[$ligne->permission] = true;
            }
        }

        return $codes;
    }

    /**
     * Types des comptes valides de l'utilisateur dans une école active (1 requête).
     *
     * @return list<string>
     */
    private function typesValides(int $utilisateurId, int $etablissementId): array
    {
        return $this->typesParEcole["{$utilisateurId}:{$etablissementId}"] ??= DB::table('etablissement_utilisateurs as eu')
            ->join('etablissements as e', 'e.id', '=', 'eu.etablissement_id')
            ->where('eu.utilisateur_id', $utilisateurId)
            ->where('eu.etablissement_id', $etablissementId)
            ->where('eu.statut', 'actif')
            ->where('e.statut', 'actif')
            ->whereNull('e.deleted_at')
            ->pluck('eu.type_compte')
            ->all();
    }

    /** @return array<string, true> */
    private function codesPlateforme(): array
    {
        return $this->codesPlateforme ??= DB::table('permissions')
            ->where('portee', 'plateforme')
            ->pluck('code')
            ->mapWithKeys(fn (string $code) => [$code => true])
            ->all();
    }
}
