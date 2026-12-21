<?php

namespace App\Domaines\PaiementEnLigne\Actions;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Caisse\Actions\EnregistrerDepense;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\PaiementEnLigne\ClientNelsius;
use App\Domaines\PaiementEnLigne\EtatScolarite;
use App\Domaines\PaiementEnLigne\Modeles\PaiementEnLigne;
use App\Domaines\Structure\Modeles\ParametresEtablissement;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * Un parent commence un paiement en ligne (lot 8a, décision 098).
 *
 * Exemple : il reste 10 000 FCFA pour Marie, rien n'est en cours.
 *  1. L'inscription est verrouillée (comme à la caisse) : deux parents qui cliquent
 *     au même instant passent l'un après l'autre.
 *  2. Maximum = reste − paiements déjà en cours depuis moins de 15 minutes.
 *     Papa commence 6 000 → maman ne peut plus payer que 4 000.
 *  3. Le paiement est enregistré « en_attente » : son montant est réservé 15 minutes.
 *  4. Nelsius donne l'adresse de sa page de paiement (frais payés par le parent).
 * Le montant vient du parent, mais il est TOUJOURS vérifié ici, jamais cru tel quel.
 */
final class DemarrerPaiementEnLigne
{
    /** @return array{paiement: PaiementEnLigne, adresse: string} */
    public function executer(Utilisateur $parent, Inscription $inscription, int $montant): array
    {
        $parametres = ParametresEtablissement::firstOrFail();

        if ($parametres->nelsiusConfigure() && $parametres->paiementEnLigneBloque()) {
            throw new HttpException(409, __('Le paiement en ligne est en pause pour le moment. Réessayez plus tard ou payez à la caisse.'));
        }

        if (! $parametres->paiementEnLigneActif()) {
            throw new HttpException(409, __('Le paiement en ligne n\'est pas encore disponible pour cette école. Vous pouvez payer à la caisse.'));
        }

        $paiement = DB::transaction(function () use ($parent, $inscription, $montant) {
            $inscription = Inscription::whereKey($inscription->id)->lockForUpdate()->with('classe', 'eleve')->firstOrFail();
            if (! in_array($inscription->statut, Inscription::STATUTS_EN_COURS, true)) {
                throw new HttpException(409, __('Cet enfant n\'est plus inscrit pour cette année.'));
            }

            $etat = EtatScolarite::pour($inscription);

            if ($etat['reste'] === null) {
                throw new HttpException(409, __('Les frais de cette classe ne sont pas encore fixés par l\'école.'));
            }

            if ($etat['reste'] <= 0) {
                throw ValidationException::withMessages(['montant' => __('La scolarité est déjà soldée.')]);
            }

            if ($etat['maximum'] <= 0) {
                throw ValidationException::withMessages(['montant' => __('Un paiement de :valeur est déjà en cours pour cet enfant. Réessayez dans quelques minutes.', ['valeur' => EnregistrerDepense::fcfa($etat['reserve'])])]);
            }

            if ($montant < $etat['minimum']) {
                throw ValidationException::withMessages(['montant' => __('Montant minimum : :valeur.', ['valeur' => EnregistrerDepense::fcfa($etat['minimum'])])]);
            }

            if ($montant > $etat['maximum']) {
                throw ValidationException::withMessages(['montant' => __('Vous pouvez payer au plus :valeur.', ['valeur' => EnregistrerDepense::fcfa($etat['maximum'])])]);
            }

            return PaiementEnLigne::create([
                'inscription_id' => $inscription->id, 'utilisateur_id' => $parent->id,
                'reference' => 'FS-'.Str::ulid(), 'montant' => $montant, 'statut' => 'en_attente',
                'expire_a' => now()->addMinutes((int) config('nelsius.reservation_minutes')),
            ]);
        }, 3);

        // Appel à Nelsius APRÈS la transaction : on ne garde pas l'élève verrouillé pendant l'attente réseau.
        try {
            $adresse = (new ClientNelsius((string) $parametres->nelsius_cle_secrete))
                ->ouvrirPagePaiement($this->demande($paiement, $parent));
        } catch (\Throwable $erreur) {
            // La page n'a pas pu s'ouvrir : la réservation est libérée tout de suite.
            // Mise à jour atomique : n'écrase jamais un avis Nelsius arrivé entre-temps.
            PaiementEnLigne::whereKey($paiement->id)->where('statut', 'en_attente')
                ->update(['statut' => 'echoue', 'termine_a' => now()]);

            throw $erreur;
        }

        return ['paiement' => $paiement, 'adresse' => $adresse];
    }

    /** @return array<string, mixed> Les champs de « checkout/initiate » (documentation Nelsius). */
    private function demande(PaiementEnLigne $paiement, Utilisateur $parent): array
    {
        $inscription = $paiement->inscription()->with('eleve', 'classe')->firstOrFail();
        $retour = rtrim((string) config('app.frontend_url'), '/').'/parent/paiements/retour?reference='.$paiement->reference;

        return array_filter([
            'amount' => $paiement->montant,
            'currency' => 'XAF',
            'fee_bearer' => 'customer',
            'reference' => $paiement->reference,
            'default_country' => 'CM',
            'customer_name' => $parent->nomComplet(),
            'customer_email' => $parent->email,
            'description' => 'Scolarité '.$inscription->eleve->nomComplet().' ('.$inscription->classe->nom.')',
            'return_url' => $retour,
            'cancel_url' => $retour,
            'metadata' => ['reference' => $paiement->reference],
        ], fn ($valeur) => $valeur !== null && $valeur !== '');
    }
}
