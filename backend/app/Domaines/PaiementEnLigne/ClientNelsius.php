<?php

namespace App\Domaines\PaiementEnLigne;

use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;
use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * Les deux appels à Nelsius dont l'école a besoin (documentation officielle de l'API) :
 *  - ouvrir une page de paiement hébergée (POST checkout/initiate) ;
 *  - redemander l'état d'un paiement (GET payments/{référence}).
 * Chaque école a sa propre clé : l'argent arrive sur SON compte Nelsius.
 * Les abonnements des écoles utilisent la clé du propriétaire (lot 8b).
 * La clé n'est jamais écrite dans les journaux.
 */
final class ClientNelsius
{
    public function __construct(
        private string $cleSecrete,
        private string $cleRefusee = 'La clé Nelsius de l\'école est refusée. L\'administration doit la vérifier dans Paramètres.',
    ) {}

    /**
     * @param  array<string, mixed>  $donnees
     * @return string L'adresse de la page de paiement Nelsius.
     */
    public function ouvrirPagePaiement(array $donnees): string
    {
        $reponse = $this->appeler(fn (PendingRequest $http) => $http->post('checkout/initiate', $donnees));
        $data = (array) ($reponse['data'] ?? []);
        // Le kit officiel lit « checkout_url » ; l'ancienne page de doc parlait de « payment_url ».
        $adresse = $data['checkout_url'] ?? $data['payment_url'] ?? null;

        if (! is_string($adresse) || ! str_starts_with($adresse, 'https://')) {
            Log::warning('Nelsius : réponse sans adresse de paiement.', ['reference' => $donnees['reference'] ?? null]);

            throw new HttpException(502, __('Le service de paiement ne répond pas correctement. Réessayez dans quelques minutes.'));
        }

        return $adresse;
    }

    /**
     * L'état d'un paiement chez Nelsius : status (pending, completed, failed), amount, reference…
     *
     * @return array<string, mixed>
     */
    public function etat(string $reference): array
    {
        $reponse = $this->appeler(fn (PendingRequest $http) => $http->get('payments/'.rawurlencode($reference)));

        return (array) ($reponse['data'] ?? []);
    }

    /**
     * @param  callable(PendingRequest): Response  $requete
     * @return array<string, mixed>
     */
    private function appeler(callable $requete): array
    {
        $http = Http::baseUrl(rtrim((string) config('nelsius.url'), '/').'/')
            ->withHeaders(['X-Api-Key' => $this->cleSecrete])
            ->acceptJson()->asJson()
            ->timeout((int) config('nelsius.delai_secondes'));

        try {
            $reponse = $requete($http);
        } catch (ConnectionException) {
            throw new HttpException(503, __('Le service de paiement est injoignable. Réessayez dans quelques minutes.'));
        }

        if ($reponse->failed()) {
            // Le code seulement : jamais la clé, jamais tout le corps (il peut contenir le téléphone du parent).
            Log::warning('Nelsius a refusé une demande.', ['statut' => $reponse->status()]);

            throw new HttpException(502, $reponse->status() === 401
                ? $this->cleRefusee
                : __('Le service de paiement a refusé la demande. Réessayez dans quelques minutes.'));
        }

        return (array) $reponse->json();
    }
}
