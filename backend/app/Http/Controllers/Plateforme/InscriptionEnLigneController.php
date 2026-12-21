<?php

namespace App\Http\Controllers\Plateforme;

use App\Domaines\Plateforme\Actions\ConfirmerAbonnementEnLigne;
use App\Domaines\Plateforme\Actions\DemarrerAbonnementEnLigne;
use App\Domaines\Plateforme\Modeles\DemandeInscription;
use App\Domaines\Plateforme\Modeles\PlanAbonnement;
use App\Domaines\Plateforme\Tarifs;
use App\Http\Controllers\Controller;
use App\Socle\Contacts\RegleTelephone;
use App\Socle\Contacts\Telephone;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Site public (lot 8b, décision 100) : une nouvelle école s'inscrit et paie, sans compte.
 *  - creer : le formulaire, puis l'adresse de la page Nelsius (compte du propriétaire) ;
 *  - voir  : la page de retour demande « où en est mon paiement ? » avec la référence
 *            reçue (FS-INS-… : 26 caractères au hasard, impossible à deviner).
 * Limites : 5 inscriptions par minute et par adresse, et un champ caché piège à robots.
 */
class InscriptionEnLigneController extends Controller
{
    public function creer(Request $request, DemarrerAbonnementEnLigne $demarrer): JsonResponse
    {
        $d = $request->validate([
            'site_web' => ['prohibited'], // champ caché : seul un robot le remplit
            'nom_ecole' => ['required', 'string', 'min:3', 'max:150'],
            'type' => ['required', Rule::in(EtablissementsController::TYPES)],
            'sous_systeme' => ['required', Rule::in(EtablissementsController::SOUS_SYSTEMES)],
            'ville' => ['required', 'string', 'max:100'],
            'region' => ['required', 'string', 'max:50'],
            'contact_prenom' => ['required', 'string', 'max:100'],
            'contact_nom' => ['required', 'string', 'max:100'],
            'contact_role' => ['required', 'string', 'max:60'],
            'email' => ['required', 'email', 'max:150'],
            'telephone' => ['required', 'string', 'max:30', new RegleTelephone],
            'nombre_eleves' => ['required', 'integer', 'min:1', 'max:100000'],
            'plan_id' => ['required', 'integer', Rule::exists('plans_abonnements', 'id')->where('actif', true)],
            'duree_mois' => ['required', 'integer', Rule::in(Tarifs::DUREES)],
        ], [
            'site_web.prohibited' => 'Envoi refusé.',
            'plan_id.exists' => 'Choisissez une formule en vente.',
            'duree_mois.in' => 'Choisissez une durée : 1, 3, 6 ou 12 mois.',
            'nombre_eleves.min' => 'Indiquez le nombre d\'élèves.',
        ]);

        $formulaire = collect($d)->except(['site_web', 'plan_id', 'duree_mois'])
            ->map(fn ($v) => is_string($v) ? trim($v) : $v)->all();
        $formulaire['email'] = Str::lower($formulaire['email']);
        $formulaire['telephone'] = Telephone::normaliser($formulaire['telephone']);

        // Au plus 3 demandes par heure pour un même e-mail ou téléphone (en plus de la limite par adresse IP).
        foreach (['email', 'telephone'] as $champ) {
            if (! RateLimiter::attempt('inscription-en-ligne:'.$champ.':'.$formulaire[$champ], 3, fn () => true, 3600)) {
                throw new HttpException(429, __('Trop de demandes pour ce contact. Réessayez dans une heure.'));
            }
        }

        $resultat = $demarrer->inscription($formulaire, PlanAbonnement::findOrFail($d['plan_id']), (int) $d['duree_mois']);

        return response()->json(['data' => $resultat], 201);
    }

    public function voir(string $reference, ConfirmerAbonnementEnLigne $confirmer): JsonResponse
    {
        $demande = DemandeInscription::where('reference', $reference)->first() ?? throw new NotFoundHttpException;

        // L'école revient de Nelsius : on redemande l'état sans attendre l'avis.
        if (in_array($demande->statut, DemandeInscription::EN_ATTENTE_DE_PAIEMENT, true)) {
            try {
                $confirmer->executer($reference, DemarrerAbonnementEnLigne::client()->etat($reference));
                $demande->refresh();
            } catch (\Throwable $e) {
                report($e); // Nelsius injoignable : on montre l'état connu, la vérification horaire rattrapera
            }
        }

        return response()->json(['data' => [
            'reference' => $demande->reference,
            'statut' => $demande->statut,
            'nom_ecole' => $demande->nom_ecole,
            'montant' => $demande->montant,
        ]]);
    }
}
