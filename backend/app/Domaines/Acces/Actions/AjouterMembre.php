<?php

namespace App\Domaines\Acces\Actions;

use App\Domaines\Acces\Modeles\Role;
use App\Domaines\Acces\Modeles\Utilisateur;
use App\Socle\Ecole\EcoleCourante;
use Illuminate\Support\Facades\DB;
use LogicException;

/**
 * Donne à un utilisateur un compte dans l'école courante (administrateur, secrétaire,
 * professeur ou parent) et le rôle de l'école qui porte le même nom.
 */
class AjouterMembre
{
    private const ROLE_PAR_TYPE = [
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

        DB::transaction(function () use ($utilisateur, $typeCompte, $auteur, $etablissementId, $codeRole) {
            $maintenant = now();

            DB::table('etablissement_utilisateurs')->insertOrIgnore([
                'etablissement_id' => $etablissementId,
                'utilisateur_id' => $utilisateur->id,
                'type_compte' => $typeCompte,
                'statut' => 'actif',
                'date_debut' => $maintenant->toDateString(),
                'cree_par' => $auteur?->id,
                'created_at' => $maintenant,
                'updated_at' => $maintenant,
            ]);

            // Le filtre par école garantit que le rôle trouvé est celui de l'école courante.
            $role = Role::where('code', $codeRole)->firstOrFail();

            DB::table('utilisateur_roles')->insertOrIgnore([
                'etablissement_id' => $etablissementId,
                'utilisateur_id' => $utilisateur->id,
                'role_id' => $role->id,
                'attribue_par' => $auteur?->id,
                'created_at' => $maintenant,
                'updated_at' => $maintenant,
            ]);
        });
    }
}
