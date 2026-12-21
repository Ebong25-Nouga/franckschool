<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Caisse\Compteurs;
use App\Domaines\Caisse\SituationEleve;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\Journal\Journaliser;
use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Domaines\Structure\Modeles\Classe;
use App\Http\Controllers\Controller;
use App\Socle\Ecole\EcoleCourante;
use App\Socle\Temps\HeureLocale;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Lot 9e-4 : documents administratifs (droit « documents »).
 * Le serveur donne le numéro sans trou (CS-2026-0001) et les données à imprimer ;
 * l'écran met en page et ouvre la fenêtre d'impression. Rien n'est stocké en PDF.
 */
class DocumentsController extends Controller
{
    /** type => [préfixe du numéro, libellé] */
    private const TYPES = [
        'certificat_scolarite' => ['CS', 'Certificat de scolarité'],
        'attestation_inscription' => ['AI', 'Attestation d’inscription'],
        'attestation_paiement' => ['AP', 'Attestation de paiement'],
        'liste_classe' => ['LC', 'Liste de classe'],
    ];

    private const HISTORIQUE = 100;

    private const RESULTATS = 20;

    // Résolus à chaque appel : le contrôleur est gardé d'une requête à l'autre, l'école courante non.

    public function lister(): JsonResponse
    {
        $lignes = DB::table('documents_delivres as d')->leftJoin('utilisateurs as u', 'u.id', '=', 'd.cree_par')
            ->where('d.etablissement_id', app(EcoleCourante::class)->id())->orderByDesc('d.id')->limit(self::HISTORIQUE)
            ->get(['d.id', 'd.numero', 'd.type', 'd.cible', 'd.created_at', 'u.prenom', 'u.nom']);

        $annee = AnneeScolaire::where('statut', 'active')->first();

        return response()->json(['data' => [
            'documents' => $lignes->map(fn ($l) => [
                'id' => $l->id, 'numero' => $l->numero, 'type' => self::TYPES[$l->type][1], 'cible' => $l->cible,
                'date' => HeureLocale::versLocal(Carbon::parse($l->created_at))->format('Y-m-d H:i'),
                'auteur' => trim("{$l->prenom} {$l->nom}"),
            ])->values()->all(),
            'classes' => $annee === null ? [] : Classe::where('annee_scolaire_id', $annee->id)->orderBy('nom')->get(['id', 'nom'])
                ->map(fn (Classe $c) => ['id' => $c->id, 'nom' => $c->nom])->values()->all(),
        ]]);
    }

    /** Recherche d'un élève inscrit cette année (nom, prénom ou matricule), 20 au plus. */
    public function eleves(Request $request): JsonResponse
    {
        $q = trim((string) ($request->validate(['recherche' => ['sometimes', 'nullable', 'string', 'max:100']])['recherche'] ?? ''));
        $annee = AnneeScolaire::where('statut', 'active')->first();
        if ($annee === null) {
            return response()->json(['data' => []]);
        }
        $motif = '%'.addcslashes($q, '%_\\').'%';
        $inscriptions = Inscription::where('inscriptions.annee_scolaire_id', $annee->id)->whereIn('inscriptions.statut', Inscription::STATUTS_EN_COURS)
            ->join('eleves', 'eleves.id', '=', 'inscriptions.eleve_id')->whereNull('eleves.deleted_at')
            ->when($q !== '', fn ($r) => $r->where(fn ($ou) => $ou->where('eleves.nom', 'like', $motif)->orWhere('eleves.prenom', 'like', $motif)->orWhere('eleves.matricule', 'like', $motif)))
            ->orderBy('eleves.nom')->orderBy('eleves.prenom')->select('inscriptions.*')->with('eleve', 'classe')->limit(self::RESULTATS)->get();

        return response()->json(['data' => $inscriptions->map(fn (Inscription $i) => [
            'inscription_id' => $i->id, 'nom' => $i->eleve->nom, 'prenom' => $i->eleve->prenom,
            'matricule' => $i->eleve->matricule, 'classe' => $i->classe?->nom,
        ])->values()->all()]);
    }

    public function creer(Request $request): JsonResponse
    {
        $d = $request->validate([
            'type' => ['required', Rule::in(array_keys(self::TYPES))],
            'inscription_id' => ['required_unless:type,liste_classe', 'prohibited_if:type,liste_classe', 'integer'],
            'classe_id' => ['required_if:type,liste_classe', 'prohibited_unless:type,liste_classe', 'integer'],
        ], ['inscription_id.required_unless' => 'Choisissez un élève.', 'classe_id.required_if' => 'Choisissez une classe.']);

        $annee = AnneeScolaire::where('statut', 'active')->first()
            ?? throw ValidationException::withMessages(['type' => __('Aucune année scolaire en cours.')]);
        [$prefixe, $libelle] = self::TYPES[$d['type']];

        if ($d['type'] === 'liste_classe') {
            $classe = Classe::where('annee_scolaire_id', $annee->id)->findOrFail($d['classe_id']);
            $contenu = ['classe' => $classe->nom, 'eleves' => $this->listeClasse($classe)];
            $cible = $classe->nom;
        } else {
            $inscription = Inscription::where('annee_scolaire_id', $annee->id)->whereIn('statut', Inscription::STATUTS_EN_COURS)
                ->whereHas('eleve')->with('eleve', 'classe')->findOrFail($d['inscription_id']);
            $contenu = $this->fiche($inscription, $d['type'] === 'attestation_paiement');
            $cible = mb_substr("{$inscription->eleve->nom} {$inscription->eleve->prenom}", 0, 150);
        }

        $numero = DB::transaction(function () use ($request, $d, $annee, $prefixe, $libelle, $cible) {
            $numero = sprintf('%s-%d-%04d', $prefixe, (int) substr($annee->libelle, 0, 4), app(Compteurs::class)->suivant('document_'.$prefixe, $annee->id));
            $id = DB::table('documents_delivres')->insertGetId([
                'etablissement_id' => app(EcoleCourante::class)->id(), 'annee_scolaire_id' => $annee->id, 'numero' => $numero, 'type' => $d['type'],
                'inscription_id' => $d['inscription_id'] ?? null, 'classe_id' => $d['classe_id'] ?? null, 'cible' => $cible,
                'cree_par' => $request->user()->id, 'created_at' => now(), 'updated_at' => now(),
            ]);
            app(Journaliser::class)->ecrire($request->user(), 'creation', 'Documents', 'document', $id, "{$libelle} {$numero} : {$cible}");

            return $numero;
        });

        $ecole = DB::table('etablissements')->where('id', app(EcoleCourante::class)->id())->first(['nom', 'ville']);

        return response()->json(['data' => [
            'numero' => $numero, 'type' => $libelle, 'date' => HeureLocale::aujourdhui(),
            'ecole' => ['nom' => $ecole->nom, 'ville' => $ecole->ville], 'annee' => $annee->libelle, ...$contenu,
        ]], 201);
    }

    /** @return array<string, mixed> */
    private function fiche(Inscription $inscription, bool $avecPaiements): array
    {
        $e = $inscription->eleve;
        $fiche = ['eleve' => [
            'matricule' => $e->matricule, 'nom' => $e->nom, 'prenom' => $e->prenom, 'sexe' => $e->sexe,
            'date_naissance' => $e->date_naissance?->format('Y-m-d'), 'lieu_naissance' => $e->lieu_naissance,
            'classe' => $inscription->classe?->nom, 'inscrit_le' => $inscription->date_inscription?->format('Y-m-d'),
        ]];
        if ($avecPaiements) {
            $s = SituationEleve::pour($inscription);
            $fiche['situation'] = $s['situation'];
            $fiche['paiements'] = collect($s['paiements'])->map(fn (array $p) => [
                'recu' => $p['recu']['numero'] ?? $p['transaction'], 'date' => $p['date'], 'mode' => $p['mode'],
                'montant' => $p['montant'] - $p['rembourse'],
            ])->values()->all();
        }

        return $fiche;
    }

    /** @return list<array<string, mixed>> */
    private function listeClasse(Classe $classe): array
    {
        return Inscription::where('classe_id', $classe->id)->whereIn('statut', Inscription::STATUTS_EN_COURS)
            ->whereHas('eleve')->with('eleve')->get()
            ->sortBy(fn (Inscription $i) => mb_strtolower("{$i->eleve->nom} {$i->eleve->prenom}"))
            ->map(fn (Inscription $i) => [
                'matricule' => $i->eleve->matricule, 'nom' => $i->eleve->nom, 'prenom' => $i->eleve->prenom,
                'sexe' => $i->eleve->sexe, 'date_naissance' => $i->eleve->date_naissance?->format('Y-m-d'), 'statut' => $i->statut_eleve,
            ])->values()->all();
    }
}
