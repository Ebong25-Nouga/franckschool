<?php

namespace App\Domaines\Plateforme\Actions;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Domaines\Plateforme\Modeles\DemandeInscription;
use App\Domaines\Plateforme\Modeles\PaiementAbonnement;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Le propriétaire valide une école inscrite et payée en ligne (lot 8b, décision 100), tout ou rien :
 *  1. l'école et son administrateur sont créés comme au lot 7b (lien d'activation de 72 h) ;
 *  2. pas d'essai gratuit : elle a payé. La période payée commence AUJOURD'HUI
 *     (ex. validée le 20/12, 6 mois → du 20/12 au 19/06) ;
 *  3. le paiement entre dans « Paiements et revenus » (confirmé, avec son numéro PAY-…).
 */
final class ValiderDemandeInscription
{
    public function __construct(private OuvrirEcole $ouvrir, private ValiderPaiementAbonnement $valider) {}

    /** @return array{etablissement: Etablissement, jeton: string} */
    public function executer(DemandeInscription $demande, Utilisateur $auteur): array
    {
        return DB::transaction(function () use ($demande, $auteur) {
            $demande = DemandeInscription::lockForUpdate()->with('plan')->findOrFail($demande->id);
            if ($demande->statut !== 'a_verifier') {
                throw ValidationException::withMessages(['demande' => __('Cette demande n\'est plus à vérifier : rechargez la page.')]);
            }
            if (Etablissement::where('nom', $demande->nom_ecole)->exists()) {
                throw ValidationException::withMessages(['demande' => __('Une école s\'appelle déjà « :nom_ecole ». Refusez la demande ou renommez l\'école existante.', ['nom_ecole' => $demande->nom_ecole])]);
            }

            $resultat = $this->ouvrir->executer([
                'nom' => $demande->nom_ecole, 'type' => $demande->type, 'sous_systeme' => $demande->sous_systeme,
                'ville' => $demande->ville, 'region' => $demande->region,
                'telephone' => $demande->telephone, 'email' => $demande->email,
            ], $demande->plan, [
                'prenom' => $demande->contact_prenom, 'nom' => $demande->contact_nom,
                'email' => $demande->email, 'telephone' => $demande->telephone,
            ], $auteur, avecEssai: false);
            $ecole = $resultat['etablissement'];

            $paiement = PaiementAbonnement::create([
                'etablissement_id' => $ecole->id, 'plan_id' => $demande->plan_id, 'duree_mois' => $demande->duree_mois,
                'montant_attendu' => $demande->montant, 'montant' => $demande->montant, 'mode' => 'en_ligne',
                'source' => 'nelsius', 'reference_externe' => $demande->reference,
                'date_paiement' => ($demande->paye_le ?? now())->timezone('Africa/Douala')->toDateString(),
                'statut' => 'a_verifier', 'saisi_par' => $auteur->id,
            ]);
            $paiement->donnerNumero();
            $this->valider->executer($paiement, $auteur, 'Inscription en ligne validée');

            $demande->forceFill([
                'statut' => 'validee', 'etablissement_id' => $ecole->id, 'paiement_abonnement_id' => $paiement->id,
                'traite_par' => $auteur->id, 'traite_le' => now(), 'motif_traitement' => 'Inscription vérifiée',
            ])->save();

            return ['etablissement' => $ecole, 'jeton' => $resultat['jeton']];
        });
    }
}
