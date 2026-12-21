<?php

namespace App\Domaines\Plateforme\Actions;

use App\Domaines\Acces\Actions\AjouterMembre;
use App\Domaines\Acces\Modeles\LienActivation;
use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Etablissement\Actions\CreerEtablissement;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Domaines\Journal\Journaliser;
use App\Domaines\Plateforme\Modeles\Abonnement;
use App\Domaines\Plateforme\Modeles\HistoriqueAbonnement;
use App\Domaines\Plateforme\Modeles\PlanAbonnement;
use App\Domaines\Plateforme\Tarifs;
use App\Socle\Ecole\EcoleCourante;
use App\Socle\Temps\HeureLocale;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Le Super Admin ouvre une école (lot 7b, décisions 090 et 091), tout ou rien :
 *  1. l'école, ses paramètres et ses rôles (CreerEtablissement) ;
 *  2. l'essai gratuit (30 jours par défaut, une seule fois par école) ;
 *  3. le compte de l'administrateur, « en attente » : personne ne connaît
 *     son mot de passe, il le choisira avec le lien d'activation ;
 *  4. le lien d'activation (72 h), renvoyé en clair une seule fois pour être
 *     envoyé par WhatsApp ; l'e-mail est enregistré, envoyé au lot 9 ;
 *  5. l'historique et le journal.
 */
class OuvrirEcole
{
    /** Ouvertures au même instant : nombre d'essais au plus (même code ETB, ou blocage MySQL). */
    private const ESSAIS = 3;

    public function __construct(
        private CreerEtablissement $creer,
        private AjouterMembre $ajouterMembre,
        private EcoleCourante $ecole,
        private Journaliser $journal,
    ) {}

    /**
     * @param  array<string, mixed>  $ecole  nom, type, sous_systeme, ville, region, adresse, telephone, email
     * @param  array{prenom: string, nom: string, email: string, telephone: string}  $admin
     * @param  bool  $avecEssai  false : l'école a déjà payé en ligne (lot 8b), la période payée est créée par l'appelant.
     * @return array{etablissement: Etablissement, abonnement: ?Abonnement, administrateur: Utilisateur, jeton: string}
     */
    public function executer(array $ecole, PlanAbonnement $plan, array $admin, Utilisateur $auteur, bool $avecEssai = true): array
    {
        // Deux ouvertures au même instant peuvent viser le même code ETB : on réessaie (3 fois au plus).
        for ($essai = 1; ; $essai++) {
            try {
                return $this->ouvrir($ecole, $plan, $admin, $auteur, $avecEssai);
            } catch (UniqueConstraintViolationException $e) {
                if ($essai >= self::ESSAIS || ! str_contains($e->getMessage(), 'etablissements_code_unique')) {
                    throw $e;
                }
            }
        }
    }

    /** @return array{etablissement: Etablissement, abonnement: ?Abonnement, administrateur: Utilisateur, jeton: string} */
    private function ouvrir(array $ecole, PlanAbonnement $plan, array $admin, Utilisateur $auteur, bool $avecEssai): array
    {
        return DB::transaction(function () use ($ecole, $plan, $admin, $auteur, $avecEssai) {
            $etablissement = $this->creer->executer($ecole + ['code' => $this->codeLibre(), 'statut' => 'actif']);

            $abonnement = $avecEssai ? $this->ouvrirEssai($etablissement, $plan, $auteur) : null;

            [$compte, $jeton] = $this->ecole->dans($etablissement->id, function () use ($admin, $auteur) {
                $compte = self::nouveauCompteEnAttente($admin);
                $this->ajouterMembre->executer($compte, 'administrateur', $auteur);

                return [$compte, LienActivation::donner($compte, $auteur)];
            });

            $this->journal->ecrire($auteur, 'creation', 'Établissements', 'etablissement', $etablissement->id,
                "École {$etablissement->nom} ouverte ({$etablissement->code}) : ".($abonnement === null ? "formule {$plan->nom} payée en ligne" : "essai {$plan->nom} jusqu'au {$abonnement->date_fin->format('d/m/Y')}").", administrateur {$compte->nomComplet()}",
                ['apres' => ['formule' => $plan->nom, 'fin_essai' => $abonnement?->date_fin->toDateString(), 'administrateur' => $compte->id]]);

            return ['etablissement' => $etablissement, 'abonnement' => $abonnement, 'administrateur' => $compte, 'jeton' => $jeton];
        }, self::ESSAIS);
    }

    /**
     * Compte d'un administrateur pas encore activé : un mot de passe au hasard,
     * que personne ne connaît. À appeler dans l'école du compte.
     *
     * @param  array{prenom: string, nom: string, email: string, telephone: string}  $admin
     */
    public static function nouveauCompteEnAttente(array $admin): Utilisateur
    {
        return Utilisateur::create([
            'prenom' => $admin['prenom'],
            'nom' => $admin['nom'],
            'email' => Str::lower($admin['email']),
            'telephone' => $admin['telephone'],
            'password' => Str::random(64),
            'statut' => 'en_attente',
        ]);
    }

    private function ouvrirEssai(Etablissement $etablissement, PlanAbonnement $plan, Utilisateur $auteur): Abonnement
    {
        $debut = HeureLocale::maintenant()->startOfDay(); // date civile à Douala
        $jours = max(1, (int) Tarifs::reglages()['duree_essai_jours']);

        $abonnement = Abonnement::create([
            'etablissement_id' => $etablissement->id,
            'plan_id' => $plan->id,
            'statut' => 'essai',
            'duree_mois' => null,
            'montant' => 0,
            'date_debut' => $debut->toDateString(),
            // 30 jours d'essai : du 15/12 au 13/01 inclus.
            'date_fin' => $debut->addDays($jours - 1)->toDateString(),
            'est_essai' => true,
            'cree_par' => $auteur->id,
        ]);

        HistoriqueAbonnement::create([
            'etablissement_id' => $etablissement->id,
            'abonnement_id' => $abonnement->id,
            'nouveau_plan_id' => $plan->id,
            'nouveau_statut' => 'essai',
            'motif' => "Ouverture de l'école : essai gratuit de {$jours} jours",
            'effectue_par' => $auteur->id,
        ]);

        return $abonnement;
    }

    /** ETB-0001, ETB-0002… (les écoles supprimées gardent leur numéro). */
    private function codeLibre(): string
    {
        $dernier = (int) Etablissement::withTrashed()->lockForUpdate()->max('id');

        for ($n = $dernier + 1; ; $n++) {
            $code = 'ETB-'.str_pad((string) $n, 4, '0', STR_PAD_LEFT);
            if (! Etablissement::withTrashed()->where('code', $code)->exists()) {
                return $code;
            }
        }
    }
}
