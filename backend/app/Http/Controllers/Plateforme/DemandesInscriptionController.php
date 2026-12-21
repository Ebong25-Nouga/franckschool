<?php

namespace App\Http\Controllers\Plateforme;

use App\Domaines\Acces\Modeles\LienActivation;
use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Journal\Journaliser;
use App\Domaines\Plateforme\Actions\ValiderDemandeInscription;
use App\Domaines\Plateforme\Modeles\DemandeInscription;
use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;

/**
 * Plateforme > Demandes (lot 8b, décision 100) : les écoles inscrites et payées depuis le site public.
 * Le propriétaire vérifie, puis :
 *  - valide → l'école est ouverte (lien d'activation à envoyer par WhatsApp, comme au lot 7b) ;
 *  - refuse avec un motif → « à rembourser » ; il rembourse dans Nelsius puis clique « Remboursé ».
 * Les paiements non aboutis ne sont pas montrés par défaut. Rien n'est supprimé.
 */
class DemandesInscriptionController extends Controller
{
    private const STATUTS = ['a_verifier', 'validee', 'a_rembourser', 'rembourse', 'paiement_en_cours', 'echoue'];

    public function __construct(private Journaliser $journal) {}

    public function lister(Request $request): JsonResponse
    {
        $statut = $request->validate(['statut' => ['nullable', Rule::in(self::STATUTS)]])['statut'] ?? null;

        $demandes = DemandeInscription::with('plan:id,nom')
            ->when($statut, fn ($q, $s) => $q->where('statut', $s), fn ($q) => $q->whereNotIn('statut', DemandeInscription::EN_ATTENTE_DE_PAIEMENT))
            ->orderByDesc('id')->limit(200)->get();

        return response()->json([
            'data' => $demandes->map(fn (DemandeInscription $d) => $this->presenter($d))->all(),
            'a_verifier' => DemandeInscription::where('statut', 'a_verifier')->count(),
        ]);
    }

    public function valider(Request $request, DemandeInscription $demande, ValiderDemandeInscription $valider): JsonResponse
    {
        $auteur = $this->auteur($request);
        $resultat = $valider->executer($demande, $auteur);
        $this->journal->ecrire($auteur, 'modification', 'Demandes', 'demande_inscription', $demande->id,
            "Demande {$demande->reference} validée : école {$resultat['etablissement']->nom} ouverte");

        return response()->json(['data' => $this->presenter($demande->refresh()->load('plan:id,nom')) + [
            'lien_activation' => EtablissementsController::lien($resultat['jeton']),
            'email_parti' => LienActivation::envoyerParEmail($resultat['jeton']),
        ]]);
    }

    public function refuser(Request $request, DemandeInscription $demande): JsonResponse
    {
        $motif = $request->validate(['motif' => ['required', 'string', 'min:5', 'max:255']], [
            'motif.required' => 'Indiquez pourquoi la demande est refusée.',
            'motif.min' => 'Le motif est trop court : 5 caractères au moins.',
        ])['motif'];
        $auteur = $this->auteur($request);

        return $this->changer($demande, $auteur, 'a_verifier', [
            'statut' => 'a_rembourser', 'traite_par' => $auteur->id, 'traite_le' => now(), 'motif_traitement' => $motif,
        ], "refusée, à rembourser (motif : {$motif})");
    }

    public function rembourse(Request $request, DemandeInscription $demande): JsonResponse
    {
        $reference = $request->validate(['reference_remboursement' => ['required', 'string', 'max:80']], [
            'reference_remboursement.required' => 'Indiquez la référence du remboursement Nelsius.',
        ])['reference_remboursement'];
        $auteur = $this->auteur($request);

        return $this->changer($demande, $auteur, 'a_rembourser', [
            'statut' => 'rembourse', 'rembourse_par' => $auteur->id, 'rembourse_le' => now(), 'reference_remboursement' => $reference,
        ], "remboursée (réf. {$reference})");
    }

    /** @param  array<string, mixed>  $changements */
    private function changer(DemandeInscription $demande, Utilisateur $auteur, string $depuis, array $changements, string $quoi): JsonResponse
    {
        DB::transaction(function () use ($demande, $auteur, $depuis, $changements, $quoi) {
            $verrou = DemandeInscription::lockForUpdate()->findOrFail($demande->id);
            if ($verrou->statut !== $depuis) {
                throw ValidationException::withMessages(['demande' => __('Cette demande n\'est plus dans cet état : rechargez la page.')]);
            }
            $verrou->forceFill($changements)->save();
            $this->journal->ecrire($auteur, 'modification', 'Demandes', 'demande_inscription', $verrou->id,
                "Demande {$verrou->reference} ({$verrou->nom_ecole}) {$quoi}", ['avant' => ['statut' => $depuis], 'apres' => ['statut' => $verrou->statut]]);
        });

        return response()->json(['data' => $this->presenter($demande->refresh()->load('plan:id,nom'))]);
    }

    /** @return array<string, mixed> */
    private function presenter(DemandeInscription $d): array
    {
        return [
            'id' => $d->id, 'reference' => $d->reference, 'statut' => $d->statut,
            'nom_ecole' => $d->nom_ecole, 'type' => $d->type, 'sous_systeme' => $d->sous_systeme,
            'ville' => $d->ville, 'region' => $d->region,
            'contact' => trim($d->contact_prenom.' '.$d->contact_nom), 'contact_role' => $d->contact_role,
            'email' => $d->email, 'telephone' => $d->telephone, 'nombre_eleves' => $d->nombre_eleves,
            'formule' => $d->plan->nom, 'duree_mois' => $d->duree_mois, 'montant' => $d->montant,
            'cree_le' => $d->created_at->toIso8601String(), 'paye_le' => $d->paye_le?->toIso8601String(),
            'etablissement_id' => $d->etablissement_id, 'motif_traitement' => $d->motif_traitement,
            'traite_le' => $d->traite_le?->toIso8601String(), 'rembourse_le' => $d->rembourse_le?->toIso8601String(),
            'reference_remboursement' => $d->reference_remboursement,
        ];
    }

    private function auteur(Request $request): Utilisateur
    {
        $utilisateur = $request->user();

        return $utilisateur instanceof Utilisateur ? $utilisateur : throw new AccessDeniedHttpException;
    }
}
