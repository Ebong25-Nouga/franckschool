<?php

namespace App\Domaines\Plateforme\Actions;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Domaines\PaiementEnLigne\ClientNelsius;
use App\Domaines\Plateforme\ClesNelsiusProprietaire;
use App\Domaines\Plateforme\Echeances;
use App\Domaines\Plateforme\Modeles\DemandeInscription;
use App\Domaines\Plateforme\Modeles\PaiementAbonnement;
use App\Domaines\Plateforme\Modeles\PlanAbonnement;
use App\Domaines\Plateforme\Tarifs;
use Closure;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * Une école paie Franck School en ligne (lot 8b, décision 100), sur le compte Nelsius
 * du propriétaire. Les frais Mobile Money sont payés par le propriétaire (fee_bearer « merchant »).
 *  - renouvellement() : une école connectée choisit 1, 3, 6 ou 12 mois ;
 *  - inscription()    : une nouvelle école a rempli le formulaire du site public.
 * Le prix est TOUJOURS recalculé ici (Tarifs::prix), jamais repris de l'écran.
 */
final class DemarrerAbonnementEnLigne
{
    private const CLE_REFUSEE = 'Le paiement en ligne de Franck School est momentanément indisponible. Réessayez plus tard.';

    /** @return array{reference: string, adresse: string} */
    public function renouvellement(Utilisateur $admin, int $etablissementId, PlanAbonnement $plan, int $duree): array
    {
        $cle = self::cle();
        $montant = self::prix($plan, $duree);

        $paiement = DB::transaction(function () use ($admin, $etablissementId, $plan, $duree, $montant) {
            $paiement = PaiementAbonnement::create([
                'etablissement_id' => $etablissementId, 'plan_id' => $plan->id, 'duree_mois' => $duree,
                'montant_attendu' => $montant, 'montant' => $montant, 'mode' => 'en_ligne', 'source' => 'nelsius',
                'reference_externe' => 'FS-ABO-'.Str::ulid(), 'date_paiement' => Echeances::aujourdhui()->toDateString(),
                'statut' => 'en_attente', 'saisi_par' => $admin->id,
            ]);
            $paiement->donnerNumero();

            return $paiement;
        });
        $reference = (string) $paiement->reference_externe;
        $ecole = (string) Etablissement::whereKey($etablissementId)->value('nom');

        $adresse = $this->ouvrir($cle, [
            'amount' => $montant, 'reference' => $reference,
            'customer_name' => $admin->nomComplet(), 'customer_email' => $admin->email,
            'description' => "Abonnement {$plan->nom}, {$duree} mois ({$ecole})",
            'retour' => '/direction/abonnement/retour?reference='.$reference,
        ], fn () => PaiementAbonnement::whereKey($paiement->id)->where('statut', 'en_attente')->update(['statut' => 'echoue']));

        return ['reference' => $reference, 'adresse' => $adresse];
    }

    /**
     * @param  array<string, mixed>  $formulaire  champs déjà validés du site public
     * @return array{reference: string, adresse: string}
     */
    public function inscription(array $formulaire, PlanAbonnement $plan, int $duree): array
    {
        $cle = self::cle();
        $demande = DemandeInscription::create($formulaire + [
            'reference' => 'FS-INS-'.Str::ulid(), 'plan_id' => $plan->id, 'duree_mois' => $duree,
            'montant' => self::prix($plan, $duree),
        ]);

        $adresse = $this->ouvrir($cle, [
            'amount' => $demande->montant, 'reference' => $demande->reference,
            'customer_name' => $demande->contact_prenom.' '.$demande->contact_nom, 'customer_email' => $demande->email,
            'description' => "Inscription {$demande->nom_ecole} : {$plan->nom}, {$duree} mois",
            'retour' => '/inscription/retour?reference='.$demande->reference,
        ], fn () => DemandeInscription::whereKey($demande->id)->where('statut', 'paiement_en_cours')->update(['statut' => 'echoue']));

        return ['reference' => $demande->reference, 'adresse' => $adresse];
    }

    /** Le prix du site : formule en vente, avec un prix (pas « sur devis »). */
    public static function prix(PlanAbonnement $plan, int $duree): int
    {
        if (! $plan->actif || $plan->prix_mensuel === null) {
            throw ValidationException::withMessages(['plan_id' => __('Cette formule ne se paie pas en ligne : contactez Franck School.')]);
        }

        return Tarifs::prix($plan->prix_mensuel, $duree, Tarifs::reglages());
    }

    /** Pour redemander l'état d'un paiement (webhook, page de retour, vérification horaire). */
    public static function client(): ClientNelsius
    {
        return new ClientNelsius(self::cle(), self::CLE_REFUSEE);
    }

    private static function cle(): string
    {
        if (! ClesNelsiusProprietaire::configure()) {
            throw new HttpException(409, __('Le paiement en ligne de Franck School n\'est pas encore ouvert. Contactez Franck School.'));
        }

        return (string) ClesNelsiusProprietaire::cleSecrete();
    }

    /**
     * @param  array{amount: int, reference: string, customer_name: string, customer_email: ?string, description: string, retour: string}  $d
     * @param  Closure(): mixed  $siEchec  libère la ligne si la page Nelsius ne s'ouvre pas
     */
    private function ouvrir(string $cle, array $d, Closure $siEchec): string
    {
        $retour = rtrim((string) config('app.frontend_url'), '/').$d['retour'];

        try {
            return (new ClientNelsius($cle, self::CLE_REFUSEE))->ouvrirPagePaiement(array_filter([
                'amount' => $d['amount'], 'currency' => 'XAF', 'fee_bearer' => 'merchant',
                'reference' => $d['reference'], 'default_country' => 'CM',
                'customer_name' => $d['customer_name'], 'customer_email' => $d['customer_email'],
                'description' => $d['description'], 'return_url' => $retour, 'cancel_url' => $retour,
                'metadata' => ['reference' => $d['reference']],
            ], fn ($valeur) => $valeur !== null && $valeur !== ''));
        } catch (\Throwable $erreur) {
            $siEchec();

            throw $erreur;
        }
    }
}
