<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Caisse\Actions\AnnulerDepense;
use App\Domaines\Caisse\Actions\EnregistrerDepense;
use App\Domaines\Caisse\Modeles\CategorieDepense;
use App\Domaines\Caisse\Modeles\Depense;
use App\Domaines\Caisse\Modeles\ModePaiement;
use App\Domaines\VieScolaire\Actions\GererJustifications;
use App\Http\Controllers\Controller;
use App\Socle\Ecole\EcoleCourante;
use App\Socle\Fichiers\TelechargementControle;
use App\Socle\Temps\HeureLocale;
use Closure;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Symfony\Component\HttpKernel\Exception\AccessDeniedHttpException;

/**
 * Dépenses de l'école (décision 086), droit « depenses » :
 * la liste du mois avec ses totaux, enregistrer (facture obligatoire),
 * annuler avec un motif, ouvrir la facture.
 */
class DepenseController extends Controller
{
    /** Au-delà, ce n'est plus une dépense de caisse : 50 millions de FCFA. */
    private const MONTANT_MAX = 50_000_000;

    /** Garde-fou : jamais plus de lignes que cela pour un mois. */
    private const LIGNES_MAX = 1000;

    private const MESSAGE_FACTURE = 'La facture doit être une image (JPG, PNG, WEBP) ou un PDF.';

    public function __construct(private EcoleCourante $ecole) {}

    /** Ce qu'il faut pour remplir le formulaire : catégories de l'école et modes de paiement. */
    public function options(): JsonResponse
    {
        return response()->json(['data' => [
            'categories' => CategorieDepense::actives((int) $this->ecole->id())
                ->map(fn (CategorieDepense $c) => ['code' => $c->code, 'nom' => $c->nom])->values()->all(),
            'modes' => ModePaiement::where('actif', true)->orderBy('id')->get(['code', 'libelle', 'reference_obligatoire']),
        ]]);
    }

    /** Les dépenses d'un mois (heure de Douala), annulées comprises, avec les totaux. */
    public function lister(Request $request): JsonResponse
    {
        $mois = $request->validate(['mois' => ['sometimes', 'nullable', 'date_format:Y-m']])['mois'] ?? null;
        $mois ??= substr(HeureLocale::aujourdhui(), 0, 7);
        $debut = HeureLocale::bornesJournee($mois.'-01')[0];
        $fin = HeureLocale::bornesJournee($debut->setTimezone(HeureLocale::FUSEAU)->addMonthNoOverflow()->toDateString())[0];

        $duMois = fn () => Depense::where('depenses.created_at', '>=', $debut)->where('depenses.created_at', '<', $fin);
        $depenses = $duMois()->with('transaction.mode', 'transaction.auteur', 'categorie', 'annuleePar')
            ->latest('id')->limit(self::LIGNES_MAX)->get();

        // Totaux calculés par MySQL sur TOUT le mois (pas seulement les lignes affichées), annulées exclues.
        $valides = fn () => $duMois()->whereNull('depenses.annulee_le')
            ->join('transactions', 'transactions.id', '=', 'depenses.transaction_id');
        $parCategorie = $valides()->join('categories_depenses', 'categories_depenses.id', '=', 'depenses.categorie_depense_id')
            ->groupBy('categories_depenses.nom')
            ->selectRaw('categories_depenses.nom as categorie, SUM(transactions.montant) as total')
            ->orderByDesc('total')->toBase()->get();

        return response()->json([
            'data' => $depenses->map(fn (Depense $d) => self::presenter($d))->values()->all(),
            'meta' => [
                'mois' => $mois,
                'total' => (int) $valides()->sum('transactions.montant'),
                'nombre' => $valides()->count(),
                'par_categorie' => $parCategorie->map(fn (object $l) => ['categorie' => (string) $l->categorie, 'total' => (int) $l->total])->all(),
            ],
        ]);
    }

    public function enregistrer(Request $request, EnregistrerDepense $action): JsonResponse
    {
        $d = $request->validate([
            'libelle' => ['required', 'string', 'max:150'],
            'categorie' => ['required', 'string', 'max:40'],
            'beneficiaire' => ['required', 'string', 'max:120'],
            'montant' => ['required', 'integer', 'min:1', 'max:'.self::MONTANT_MAX],
            'mode' => ['required', 'string', Rule::exists('modes_paiement', 'code')->where('actif', true)],
            'reference_externe' => ['nullable', 'string', 'max:100'],
            'cle_idempotence' => ['required', 'string', 'min:16', 'max:64', 'regex:/^[A-Za-z0-9-]+$/'],
            'facture' => [
                'bail', 'required', 'file', 'max:'.Depense::TAILLE_MAX_KO,
                function (string $champ, mixed $fichier, Closure $refuser) {
                    if (! $fichier instanceof UploadedFile || GererJustifications::extensionReelle($fichier) === null) {
                        $refuser(self::MESSAGE_FACTURE);
                    }
                },
            ],
        ], [
            'libelle.required' => 'Décrivez la dépense.',
            'beneficiaire.required' => 'Indiquez à qui l\'argent a été donné.',
            'montant.required' => 'Saisissez un montant.',
            'montant.min' => 'Saisissez un montant.',
            'montant.max' => 'Le montant est trop grand pour une dépense de caisse.',
            'mode.exists' => 'Choisissez un mode de paiement de la liste.',
            'facture.required' => 'La facture (photo ou PDF) est obligatoire.',
            'facture.file' => self::MESSAGE_FACTURE,
            'facture.max' => 'La facture ne doit pas dépasser 5 Mo.',
            'facture.uploaded' => 'La facture n\'a pas pu être envoyée : réessayez avec un fichier de 5 Mo au plus.',
        ]);

        /** @var UploadedFile $facture */
        $facture = $request->file('facture');
        $reference = trim((string) ($d['reference_externe'] ?? ''));
        $donnees = [
            'libelle' => trim($d['libelle']), 'categorie' => $d['categorie'], 'beneficiaire' => trim($d['beneficiaire']),
            'montant' => (int) $d['montant'], 'mode' => $d['mode'], 'cle_idempotence' => $d['cle_idempotence'],
            'reference_externe' => $reference === '' ? null : $reference,
        ];
        $depense = $action->executer($this->utilisateur($request), $donnees, $facture);
        $depense->load('transaction.mode', 'transaction.auteur', 'categorie', 'annuleePar');

        return response()->json(['data' => self::presenter($depense)], $depense->wasRecentlyCreated ? 201 : 200);
    }

    public function annuler(Request $request, Depense $depense, AnnulerDepense $action): JsonResponse
    {
        $motif = $request->validate(['motif' => ['required', 'string', 'min:3', 'max:255']], [
            'motif.required' => 'Dites pourquoi la dépense est annulée.',
            'motif.min' => 'Dites pourquoi la dépense est annulée.',
        ])['motif'];

        $depense = $action->executer($this->utilisateur($request), $depense, trim($motif));
        $depense->load('transaction.mode', 'transaction.auteur', 'categorie', 'annuleePar');

        return response()->json(['data' => self::presenter($depense)]);
    }

    /** La facture : seulement par TelechargementControle (école, compte, droit « depenses », chemin). */
    public function facture(Request $request, Depense $depense, TelechargementControle $controle): StreamedResponse
    {
        $utilisateur = $request->user();

        return $controle->telecharger($depense, $utilisateur instanceof Utilisateur ? $utilisateur : null);
    }

    /** @return array<string, mixed> */
    public static function presenter(Depense $d): array
    {
        $t = $d->transaction;

        return [
            'id' => $d->id,
            'numero' => $t->numero,
            'date' => $d->created_at->toIso8601String(),
            'libelle' => $d->libelle,
            'categorie' => $d->categorie->nom,
            'beneficiaire' => $d->beneficiaire,
            'montant' => $t->montant,
            'mode' => $t->mode->libelle,
            'reference' => $t->reference_externe,
            'auteur' => $t->auteur?->nomComplet(),
            'facture' => ['nom' => $d->justificatif_nom, 'taille' => $d->justificatif_taille],
            'annulation' => $d->estAnnulee() ? [
                'le' => $d->annulee_le?->toIso8601String(),
                'par' => $d->annuleePar?->nomComplet(),
                'motif' => $d->motif_annulation,
            ] : null,
        ];
    }

    private function utilisateur(Request $request): Utilisateur
    {
        $u = $request->user();

        return $u instanceof Utilisateur ? $u : throw new AccessDeniedHttpException;
    }
}
