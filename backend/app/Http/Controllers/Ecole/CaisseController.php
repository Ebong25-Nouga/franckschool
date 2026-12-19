<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Caisse\Actions\EncaisserPaiement;
use App\Domaines\Caisse\Modeles\FraisScolaire;
use App\Domaines\Caisse\Modeles\ModePaiement;
use App\Domaines\Caisse\Modeles\Paiement;
use App\Domaines\Caisse\Modeles\Recu;
use App\Domaines\Caisse\Pdf\FabriquerPdfRecu;
use App\Domaines\Caisse\SituationEleve;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Http\Controllers\Controller;
use App\Socle\Contacts\RegleTelephone;
use App\Socle\Fichiers\TelechargementControle;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\HeaderUtils;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;

/**
 * Caisse de l'école (étape 5b, décision 085), droit « caisse » :
 * chercher un élève, voir sa situation, encaisser, imprimer le reçu.
 */
class CaisseController extends Controller
{
    private const PAR_PAGE = 50;

    public function modes(): JsonResponse
    {
        // « en_ligne » : réservé au serveur (paiements Nelsius des parents), jamais choisi au guichet.
        return response()->json(['data' => ModePaiement::where('actif', true)->where('code', '!=', 'en_ligne')->orderBy('id')
            ->get(['code', 'libelle', 'nature', 'reference_obligatoire'])]);
    }

    /** Élèves de l'année avec ce qu'ils doivent : « NGONO Marie · 4e A · reste 110 000 ». */
    public function eleves(Request $request): JsonResponse
    {
        $filtres = $request->validate([
            'recherche' => ['sometimes', 'nullable', 'string', 'max:100'],
            'classe_id' => ['sometimes', 'nullable', 'integer'],
            // Remboursements : aussi les élèves partis ou exclus cette année.
            'tous' => ['sometimes', 'boolean'],
        ]);
        $annee = AnneeScolaire::where('statut', 'active')->first();

        if ($annee === null) {
            return response()->json(['data' => [], 'meta' => ['total' => 0]]);
        }

        $page = Inscription::where('inscriptions.annee_scolaire_id', $annee->id)
            ->when(! ($filtres['tous'] ?? false), fn ($q) => $q->whereIn('inscriptions.statut', Inscription::STATUTS_EN_COURS))
            ->when($filtres['classe_id'] ?? null, fn ($q, int $c) => $q->where('inscriptions.classe_id', $c))
            ->when($filtres['recherche'] ?? null, function ($q, string $texte) {
                $motif = '%'.addcslashes(trim($texte), '%_\\').'%';
                $q->where(fn ($ou) => $ou->where('eleves.nom', 'like', $motif)->orWhere('eleves.prenom', 'like', $motif)->orWhere('eleves.matricule', 'like', $motif));
            })
            ->join('eleves', 'eleves.id', '=', 'inscriptions.eleve_id')->whereNull('eleves.deleted_at')
            ->orderBy('eleves.nom')->orderBy('eleves.prenom')->select('inscriptions.*')
            ->with('eleve', 'classe')->paginate(self::PAR_PAGE);

        $inscriptions = collect($page->items());
        $frais = FraisScolaire::where('annee_scolaire_id', $annee->id)->where('type', 'scolarite')->get()->keyBy('niveau_id');
        $payes = Paiement::valides()->whereIn('inscription_id', $inscriptions->pluck('id'))
            ->groupBy('inscription_id')->selectRaw('inscription_id, SUM(montant) as total')->pluck('total', 'inscription_id');

        return response()->json([
            'data' => $inscriptions->map(function (Inscription $i) use ($frais, $payes) {
                $total = $frais->get($i->classe->niveau_id)?->montant_total;
                $paye = (int) ($payes[$i->id] ?? 0);

                return [
                    'inscription_id' => $i->id,
                    'eleve' => ['id' => $i->eleve->id, 'nom' => $i->eleve->nom, 'prenom' => $i->eleve->prenom, 'matricule' => $i->eleve->matricule],
                    'classe' => ['id' => $i->classe->id, 'nom' => $i->classe->nom],
                    'total' => $total, 'paye' => $paye, 'reste' => $total === null ? null : max(0, $total - $paye),
                ];
            })->all(),
            'meta' => ['total' => $page->total(), 'page' => $page->currentPage(), 'par_page' => $page->perPage()],
        ]);
    }

    public function situation(Inscription $inscription): JsonResponse
    {
        return response()->json(['data' => SituationEleve::pour($inscription)]);
    }

    public function encaisser(Request $request, Inscription $inscription, EncaisserPaiement $action): JsonResponse
    {
        $d = $request->validate([
            'montant' => ['required', 'integer', 'min:1', 'max:100000000'],
            'mode' => ['required', 'string', Rule::exists('modes_paiement', 'code')->where('actif', true)->whereNot('code', 'en_ligne')],
            'reference_externe' => ['sometimes', 'nullable', 'string', 'max:100', 'regex:/^[A-Za-z0-9._\/-]+$/'],
            'payeur_nom' => ['required', 'string', 'max:120'],
            'payeur_telephone' => ['sometimes', 'nullable', 'string', 'max:30', new RegleTelephone],
            'cle_idempotence' => ['required', 'string', 'min:16', 'max:64', 'regex:/^[A-Za-z0-9-]+$/'],
        ], [
            'montant.min' => 'Indiquez le montant reçu.',
            'reference_externe.regex' => 'La référence contient seulement des lettres, des chiffres et . _ / -',
        ]);

        $avant = $inscription->id;
        $paiement = $action->executer($this->utilisateur($request), $inscription, [
            'montant' => (int) $d['montant'], 'mode' => $d['mode'], 'reference_externe' => $d['reference_externe'] ?? null,
            'payeur_nom' => trim($d['payeur_nom']), 'payeur_telephone' => $d['payeur_telephone'] ?? null,
            'cle_idempotence' => $d['cle_idempotence'],
        ]);
        $nouveau = $paiement->wasRecentlyCreated;
        $paiement->load('transaction.mode', 'transaction.auteur', 'recu', 'repartition');

        return response()->json([
            'data' => ['paiement' => SituationEleve::presenterPaiement($paiement), ...SituationEleve::pour(Inscription::findOrFail($avant))],
        ], $nouveau ? 201 : 200);
    }

    public function recu(Request $request, Recu $recu, FabriquerPdfRecu $pdf): Response
    {
        $this->utilisateur($request);

        return self::envoyerPdf($pdf->fabriquer($recu), $recu->numero);
    }

    public static function envoyerPdf(string $contenu, string $numero): Response
    {
        $nom = 'recu-'.preg_replace('/[^A-Za-z0-9-]/', '', $numero).'.pdf';

        return response($contenu, 200, [
            ...TelechargementControle::EN_TETES,
            'Content-Type' => 'application/pdf',
            'Content-Disposition' => HeaderUtils::makeDisposition(HeaderUtils::DISPOSITION_ATTACHMENT, $nom),
        ]);
    }

    private function utilisateur(Request $request): Utilisateur
    {
        $utilisateur = $request->user();

        return $utilisateur instanceof Utilisateur ? $utilisateur : throw new AccessDeniedHttpException;
    }
}
