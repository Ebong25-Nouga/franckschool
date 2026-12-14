<?php

namespace Database\Seeders;

use Illuminate\Database\Seeder;
use Illuminate\Support\Facades\DB;

/**
 * Catalogue des permissions. Même liste que frontend/src/lib/permissions.ts
 * (cases à cocher de l'écran « Utilisateurs et droits »), plus les droits réservés
 * à l'administrateur de l'école.
 */
class PermissionsSeeder extends Seeder
{
    /** Droits qu'un administrateur peut donner à une secrétaire. */
    public const SECRETAIRE = [
        'scolarite' => [
            'eleves' => 'Élèves',
            'inscriptions' => 'Inscriptions et réinscriptions',
            'parents' => 'Parents et tuteurs',
            'enseignants' => 'Enseignants',
            'classes' => 'Classes',
            'matieres' => 'Matières',
            'archives' => 'Anciennes années',
        ],
        'vie_scolaire' => [
            'absences' => 'Absences et retards',
            'emplois' => 'Création des emplois du temps',
        ],
        'evaluations' => [
            'notes' => 'Suivi des notes',
            'bulletins' => 'Bulletins',
        ],
        'finances' => [
            'caisse' => 'Caisse',
            'depenses' => 'Dépenses',
            'remboursements' => 'Remboursements',
            'clotures' => 'Clôture de caisse',
        ],
        'communication' => [
            'documents' => 'Documents administratifs',
            'annonces' => 'Annonces',
            'statistiques' => 'Statistiques',
        ],
        'sensibles' => [
            'masquer' => 'Masquer',
            'supprimer' => 'Supprimer',
        ],
    ];

    /** Jamais attribuables à une secrétaire. */
    public const ADMINISTRATEUR = [
        'secretaires.gerer' => 'Créer, modifier et désactiver les secrétaires',
        'droits.attribuer' => 'Attribuer ou retirer des droits',
        'notes.valider' => 'Valider les notes',
        'remboursements.approuver' => 'Approuver ou refuser un remboursement',
        'bulletins.publier' => 'Publier les bulletins aux parents',
        'journal.voir' => 'Voir le journal complet de l\'établissement',
        'corbeille.restaurer' => 'Voir et restaurer les éléments masqués ou supprimés',
        'annees.gerer' => 'Créer et clôturer une année scolaire',
        'parametres.gerer' => 'Paramètres de l\'établissement',
        'frais.gerer' => 'Fixer et changer les frais de scolarité et les tranches',
    ];

    public function run(): void
    {
        $maintenant = now();
        $lignes = [];

        foreach (self::SECRETAIRE as $module => $droits) {
            foreach ($droits as $code => $libelle) {
                $lignes[] = ['code' => $code, 'module' => $module, 'libelle' => $libelle, 'portee' => 'etablissement'];
            }
        }

        foreach (self::ADMINISTRATEUR as $code => $libelle) {
            $lignes[] = ['code' => $code, 'module' => 'administration', 'libelle' => $libelle, 'portee' => 'etablissement'];
        }

        foreach ($lignes as &$ligne) {
            $ligne += ['created_at' => $maintenant, 'updated_at' => $maintenant];
        }

        DB::table('permissions')->upsert($lignes, ['code'], ['module', 'libelle', 'portee', 'updated_at']);
    }
}
