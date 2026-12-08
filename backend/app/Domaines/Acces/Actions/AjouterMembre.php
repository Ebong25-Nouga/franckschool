<?php

namespace App\Domaines\Acces\Actions;

use App\Domaines\Acces\Modeles\Role;
use App\Domaines\Acces\Modeles\Utilisateur;
use App\Socle\BaseDeDonnees\InsertionIdempotente;
use App\Socle\Ecole\EcoleCourante;
use App\Socle\Temps\HeureLocale;
use Illuminate\Support\Facades\DB;
use LogicException;

/**
 * Donne à un utilisateur un compte dans l'école courante (administrateur, secrétaire,
 * professeur ou parent) et le rôle de l'école qui porte le même nom.
 *
 * Peut être appelée deux fois sans effet de bord : un compte ou un rôle déjà présent
 * est laissé tel quel (un compte désactivé n'est pas réactivé en silence). Toute autre
 * erreur de la base (utilisateur inconnu, valeur refusée, rôle d'une autre école)
 * remonte, et la transaction annule tout ce qui a été écrit.
 */
class AjouterMembre
{
    /** Rôle du système correspondant à chaque type de compte (utilisé aussi par DroitsEffectifs). */
    public const ROLE_PAR_TYPE = [
        'administrateur' => 'admin_etablissement',
        'secretaire' => 'secretaire',
        'professeur' => 'professeur',
        'parent' => 'parent',
    ];

    public function __construct(private EcoleCourante $ecole) {}

    public function executer(Utilisateur $utilisateur, string $typeCompte, ?Utilisateur $auteur = null): void
    {
        $etablissementId = $this->ecole->id()
            ?? throw new LogicException('Aucune école courante : impossible d\'ajouter un membre.');

        $codeRole = self::ROLE_PAR_TYPE[$typeCompte]
            ?? throw new LogicException("Type de compte inconnu : {$typeCompte}.");

        // Un compte par école (décision 066) : la clé composite
        // fk_etablissement_utilisateurs_compte_meme_ecole le refuserait aussi.
        if ($utilisateur->etablissement_id !== $etablissementId) {
            throw new LogicException('Ce compte appartient à une autre école : créez un nouveau compte dans cette école.');
        }

        DB::transaction(function () use ($utilisateur, $typeCompte, $auteur, $etablissementId, $codeRole) {
            $maintenant = now();

            // Index unique uq_etab_util_type : un seul compte par école, personne et type.
            InsertionIdempotente::inserer('etablissement_utilisateurs', [
                'etablissement_id' => $etablissementId,
                'utilisateur_id' => $utilisateur->id,
                'type_compte' => $typeCompte,
            ], [
                'statut' => 'actif',
                // Date civile à Douala, pas en UTC (sinon la veille entre 00h et 01h).
                'date_debut' => HeureLocale::aujourdhui(),
                'cree_par' => $auteur?->id,
                'created_at' => $maintenant,
                'updated_at' => $maintenant,
            ]);

            // Le filtre par école garantit que le rôle trouvé est celui de l'école courante.
            $role = Role::where('code', $codeRole)->firstOrFail();

            // Index unique uq_util_roles ; la clé composite fk_util_roles_role_meme_ecole
            // refuse toujours un rôle d'une autre école.
            InsertionIdempotente::inserer('utilisateur_roles', [
                'etablissement_id' => $etablissementId,
                'utilisateur_id' => $utilisateur->id,
                'role_id' => $role->id,
            ], [
                'attribue_par' => $auteur?->id,
                'created_at' => $maintenant,
                'updated_at' => $maintenant,
            ]);
        });
    }
}
