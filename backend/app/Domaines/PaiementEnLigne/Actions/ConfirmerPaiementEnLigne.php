<?php

namespace App\Domaines\PaiementEnLigne\Actions;

use App\Domaines\Caisse\Actions\EncaisserPaiement;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\Notifications\Actions\PrevenirEcole;
use App\Domaines\PaiementEnLigne\EtatScolarite;
use App\Domaines\PaiementEnLigne\Modeles\PaiementEnLigne;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * Nelsius a donné l'état d'un paiement (lu par NOUS avec GET payments/{référence},
 * jamais cru depuis l'avis reçu) : on le range une seule fois.
 *
 *  - « completed » : l'argent entre dans la caisse (EncaisserPaiement, mode « en_ligne »),
 *    reçu numéroté, parent et secrétaire prévenus.
 *    Arrivé alors que la scolarité est déjà soldée (cas rare) : l'élève est crédité
 *    jusqu'au solde, le reste est noté « en trop » et la secrétaire prévenue
 *    (à garder ou à rembourser depuis Nelsius).
 *  - « failed » : échoué, la réservation est libérée.
 *  - encore « pending » : rien ; après 15 minutes la ligne passe « expire ».
 *  - « echoue » et « expire » ne sont pas définitifs : si Nelsius dit plus tard
 *    « completed », l'argent est quand même encaissé (seul « reussi » est final).
 * Deux avis en même temps (webhook + page de retour) : la ligne est verrouillée, le
 * second trouve le travail fait. Le même paiement n'entre jamais deux fois en caisse.
 */
final class ConfirmerPaiementEnLigne
{
    public function __construct(private EncaisserPaiement $encaisser, private PrevenirEcole $prevenir) {}

    /** @param  array<string, mixed>  $etatNelsius */
    public function executer(PaiementEnLigne $paiement, array $etatNelsius): PaiementEnLigne
    {
        return DB::transaction(function () use ($paiement, $etatNelsius) {
            $paiement = PaiementEnLigne::whereKey($paiement->id)->lockForUpdate()->firstOrFail();

            if ($paiement->estTermine()) {
                return $paiement;
            }

            if (($etatNelsius['reference'] ?? $paiement->reference) !== $paiement->reference) {
                Log::warning('Nelsius : la référence lue ne correspond pas.', ['reference' => $paiement->reference]);

                return $paiement;
            }

            return match ($etatNelsius['status'] ?? null) {
                'completed' => $this->reussi($paiement, $etatNelsius),
                'failed' => $paiement->statut === 'echoue' ? $paiement : $this->terminer($paiement, 'echoue'),
                default => $paiement->expire_a->isPast() && $paiement->statut === 'en_attente'
                    ? $this->terminer($paiement, 'expire') : $paiement,
            };
        }, 3);
    }

    /** @param  array<string, mixed>  $etatNelsius */
    private function reussi(PaiementEnLigne $paiement, array $etatNelsius): PaiementEnLigne
    {
        // Le montant payé chez Nelsius doit être exactement celui de la ligne (frais du parent à part).
        if ((int) ($etatNelsius['amount'] ?? 0) !== $paiement->montant) {
            Log::warning('Nelsius : montant différent, paiement non crédité.', ['reference' => $paiement->reference]);

            return $paiement;
        }

        // Même ordre de verrous que la caisse : l'élève d'abord, puis on calcule le reste.
        $inscription = Inscription::whereKey($paiement->inscription_id)->lockForUpdate()->with('eleve')->firstOrFail();
        $etat = EtatScolarite::pour($inscription);
        $enCours = in_array($inscription->statut, Inscription::STATUTS_EN_COURS, true);
        $aCrediter = $enCours ? min($paiement->montant, $etat['reste'] ?? 0) : 0;

        if ($aCrediter > 0) {
            $parent = $paiement->utilisateur;
            $paiement->paiement_id = $this->encaisser->executer($parent, $inscription, [
                'montant' => $aCrediter, 'mode' => 'en_ligne', 'reference_externe' => $paiement->reference,
                'payeur_nom' => $parent->nomComplet(), 'payeur_telephone' => $parent->telephone,
                'cle_idempotence' => 'nelsius:'.$paiement->reference,
            ])->id;
        }

        $paiement->forceFill([
            'statut' => 'reussi', 'termine_a' => now(), 'montant_en_trop' => $paiement->montant - $aCrediter,
            'code_transaction' => self::texte($etatNelsius['transaction_code'] ?? null, 100),
            'operateur' => self::texte($etatNelsius['operator'] ?? null, 40),
        ])->save();

        $this->prevenir->paiementEnLigne($paiement, $inscription);

        return $paiement;
    }

    private function terminer(PaiementEnLigne $paiement, string $statut): PaiementEnLigne
    {
        $paiement->forceFill(['statut' => $statut, 'termine_a' => now()])->save();

        return $paiement;
    }

    private static function texte(mixed $valeur, int $longueur): ?string
    {
        return is_scalar($valeur) && $valeur !== '' ? mb_substr((string) $valeur, 0, $longueur) : null;
    }
}
