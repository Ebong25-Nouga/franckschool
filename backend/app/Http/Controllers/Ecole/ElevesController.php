<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Eleves\Actions\EnregistrerEleve;
use App\Domaines\Eleves\Actions\GererParcours;
use App\Domaines\Eleves\Actions\GererTuteurs;
use App\Domaines\Eleves\Modeles\Eleve;
use App\Domaines\Eleves\Modeles\EleveTuteur;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\Eleves\Modeles\Tuteur;
use App\Http\Controllers\Controller;
use App\Socle\Contacts\RegleTelephone;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Validation\Rule;

/**
 * Page « Élèves » (étape 2a, décisions 025, 066 et 070) : fiche de l'élève
 * et ses parents. Tout passe par le droit « eleves » (dates de naissance,
 * informations médicales et téléphones = données personnelles).
 * La classe et l'année viennent avec l'inscription (étape 2b).
 */
class ElevesController extends Controller
{
    private const PAR_PAGE = 50;

    private const PAR_PAGE_MAX = 200;

    private const PARENTS_MAX = 4;

    /** Ce qu'il faut charger pour afficher la fiche complète. */
    private const RELATIONS_FICHE = ['tuteurs', 'inscriptionEnCours.classe', 'inscriptions.annee', 'inscriptions.classe', 'inscriptions.changements.ancienneClasse', 'inscriptions.changements.nouvelleClasse'];

    public function lister(Request $request): JsonResponse
    {
        $filtres = $request->validate([
            'recherche' => ['sometimes', 'nullable', 'string', 'max:100'],
            'statut' => ['sometimes', Rule::in(Eleve::STATUTS)],
            'par_page' => ['sometimes', 'integer', 'min:1', 'max:'.self::PAR_PAGE_MAX],
        ]);

        $page = Eleve::query()
            ->when($filtres['statut'] ?? null, fn ($requete, $statut) => $requete->where('statut', $statut))
            ->when($filtres['recherche'] ?? null, function ($requete, string $texte) {
                $motif = '%'.addcslashes(trim($texte), '%_\\').'%';
                $requete->where(fn ($ou) => $ou->where('nom', 'like', $motif)->orWhere('prenom', 'like', $motif)->orWhere('matricule', 'like', $motif));
            })
            ->with('tuteurs', 'inscriptionEnCours.classe')
            ->orderBy('nom')->orderBy('prenom')
            ->paginate((int) ($filtres['par_page'] ?? self::PAR_PAGE));

        return response()->json([
            'data' => collect($page->items())->map(fn (Eleve $e) => self::presenter($e))->all(),
            'meta' => ['total' => $page->total(), 'page' => $page->currentPage(), 'par_page' => $page->perPage()],
        ]);
    }

    public function afficher(Eleve $eleve): JsonResponse
    {
        return response()->json(['data' => self::presenter($eleve->load(self::RELATIONS_FICHE), detail: true)]);
    }

    public function creer(Request $request, EnregistrerEleve $action): JsonResponse
    {
        $donnees = $request->validate(self::reglesNouvelEleve(''), self::messages(''));

        [$eleve, $repris] = $action->creer($donnees);

        return response()->json([
            'data' => self::presenter($eleve->load(self::RELATIONS_FICHE), detail: true),
            'parents_repris' => $repris,
        ], 201);
    }

    /**
     * Fiche d'un nouvel élève envoyée dans « eleve » (page Inscriptions).
     *
     * @return array<string, mixed>
     */
    public static function validerNouvelEleve(Request $request): array
    {
        return $request->validate(self::reglesNouvelEleve('eleve.'), self::messages('eleve.'))['eleve'];
    }

    /**
     * Lignes d'une fiche papier relues par la secrétaire (assistant IA) :
     * mêmes règles qu'un nouvel élève saisi à la main.
     *
     * @return list<array{classe_id: int, eleve: array<string, mixed>}>
     */
    public static function validerFichePapier(Request $request, int $max): array
    {
        return array_values($request->validate([
            'lignes' => ['required', 'array', 'list', 'min:1', 'max:'.$max],
            'lignes.*.classe_id' => ['required', 'integer'],
            ...self::reglesNouvelEleve('lignes.*.eleve.'),
        ], [
            'lignes.required' => 'Gardez au moins un élève à enregistrer.',
            'lignes.*.classe_id.required' => 'Choisissez la classe.',
            ...self::messages('lignes.*.eleve.'),
        ])['lignes']);
    }

    public function modifier(Request $request, Eleve $eleve, EnregistrerEleve $action): JsonResponse
    {
        $donnees = $request->validate(self::reglesFiche('', obligatoire: false), self::messages(''));

        return $this->afficher($action->modifier($eleve, $donnees));
    }

    /** Ajouter un parent : une fiche existante (tuteur_id) ou un nouveau parent. */
    public function lierTuteur(Request $request, Eleve $eleve, GererTuteurs $action): JsonResponse
    {
        $donnees = $request->validate([
            'tuteur_id' => ['nullable', 'integer'],
            'nom' => ['required_without:tuteur_id', 'nullable', 'string', 'max:100'],
            'prenom' => ['nullable', 'string', 'max:100'],
            'telephone' => ['required_without:tuteur_id', 'nullable', 'string', 'max:30', new RegleTelephone],
            'telephone_secondaire' => ['nullable', 'string', 'max:30', new RegleTelephone],
            'email' => ['nullable', 'email:rfc', 'max:150'],
            'profession' => ['nullable', 'string', 'max:100'],
            'adresse' => ['nullable', 'string', 'max:255'],
            ...self::reglesLien(''),
        ], self::messages(''));

        if ($eleve->tuteurs()->count() >= self::PARENTS_MAX) {
            return response()->json(['message' => __('Un élève a au plus :valeur parents ou tuteurs.', ['valeur' => self::PARENTS_MAX])], 422);
        }

        [, $repris] = $action->lier($eleve, $donnees);

        return response()->json([
            'data' => self::presenter($eleve->load(self::RELATIONS_FICHE), detail: true),
            'parent_repris' => $repris,
        ], 201);
    }

    public function modifierLien(Request $request, Eleve $eleve, Tuteur $tuteur, GererTuteurs $action): JsonResponse
    {
        $donnees = $request->validate([
            'lien' => ['sometimes', 'required', Rule::in(EleveTuteur::LIENS)],
            'est_principal' => ['sometimes', 'boolean'],
            'acces_espace_parent' => ['sometimes', 'boolean'],
        ], self::messages(''));

        $action->modifierLien($eleve, $tuteur, $donnees);

        return $this->afficher($eleve);
    }

    public function retirerTuteur(Eleve $eleve, Tuteur $tuteur, GererTuteurs $action): Response
    {
        $action->retirer($eleve, $tuteur);

        return response()->noContent();
    }

    /** Fiche créée par erreur : à la corbeille, avec son motif (décision 072). */
    public function supprimer(Request $request, Eleve $eleve, GererParcours $action): Response
    {
        $donnees = $request->validate(['motif' => ['required', 'string', 'min:5', 'max:500']], [
            'motif.required' => 'Dites pourquoi vous supprimez cette fiche.',
            'motif.min' => 'Dites pourquoi vous supprimez cette fiche (au moins 5 caractères).',
        ]);

        $auteur = $request->user();
        $action->supprimerFiche($eleve, $donnees['motif'], $auteur instanceof Utilisateur ? $auteur : null);

        return response()->noContent();
    }

    /**
     * Fiche + parents d'un nouvel élève ; $p = préfixe des champs ('' ou 'eleve.').
     *
     * @return array<string, list<mixed>>
     */
    private static function reglesNouvelEleve(string $p): array
    {
        return [
            ...($p === '' ? [] : [rtrim($p, '.') => ['required', 'array']]),
            ...self::reglesFiche($p, obligatoire: true),
            $p.'tuteurs' => ['required', 'array', 'min:1', 'max:'.self::PARENTS_MAX],
            $p.'tuteurs.*' => ['array'],
            $p.'tuteurs.*.tuteur_id' => ['nullable', 'integer'],
            $p.'tuteurs.*.nom' => ['required_without:'.$p.'tuteurs.*.tuteur_id', 'nullable', 'string', 'max:100'],
            $p.'tuteurs.*.prenom' => ['nullable', 'string', 'max:100'],
            $p.'tuteurs.*.telephone' => ['required_without:'.$p.'tuteurs.*.tuteur_id', 'nullable', 'string', 'max:30', new RegleTelephone],
            $p.'tuteurs.*.telephone_secondaire' => ['nullable', 'string', 'max:30', new RegleTelephone],
            $p.'tuteurs.*.email' => ['nullable', 'email:rfc', 'max:150'],
            $p.'tuteurs.*.profession' => ['nullable', 'string', 'max:100'],
            $p.'tuteurs.*.adresse' => ['nullable', 'string', 'max:255'],
            ...self::reglesLien($p.'tuteurs.*.'),
        ];
    }

    /** @return array<string, list<mixed>> */
    private static function reglesFiche(string $p, bool $obligatoire): array
    {
        $requis = $obligatoire ? ['required'] : ['sometimes', 'required'];

        return [
            $p.'matricule' => ['sometimes', 'nullable', 'string', 'max:30', 'regex:/^[A-Za-z0-9\/-]+$/'],
            $p.'nom' => [...$requis, 'string', 'max:100'],
            $p.'prenom' => [...$requis, 'string', 'max:100'],
            $p.'sexe' => [...$requis, Rule::in(Eleve::SEXES)],
            $p.'date_naissance' => [...$requis, 'date_format:Y-m-d', 'before:today', 'after:1980-01-01'],
            $p.'lieu_naissance' => ['sometimes', 'nullable', 'string', 'max:100'],
            $p.'nationalite' => ['sometimes', 'nullable', 'string', 'max:60'],
            $p.'adresse' => ['sometimes', 'nullable', 'string', 'max:255'],
            $p.'informations_medicales' => ['sometimes', 'nullable', 'string', 'max:2000'],
            // Le statut change avec les départs et les fins d'année (étape 2c).
            $p.'statut' => ['prohibited'],
        ];
    }

    /** @return array<string, list<mixed>> */
    private static function reglesLien(string $prefixe): array
    {
        return [
            $prefixe.'lien' => ['required', Rule::in(EleveTuteur::LIENS)],
            $prefixe.'est_principal' => ['sometimes', 'boolean'],
            $prefixe.'acces_espace_parent' => ['sometimes', 'boolean'],
        ];
    }

    /** @return array<string, string> */
    private static function messages(string $p): array
    {
        $lien = 'Lien : père, mère, tuteur, tutrice, oncle, tante, grand-parent, frère ou sœur, autre.';
        $parent = 'Donnez au moins un parent ou tuteur.';

        return [
            $p.'sexe.in' => 'Sexe : M ou F.',
            $p.'date_naissance.date_format' => 'Date de naissance : au format AAAA-MM-JJ (ex. 2013-03-12).',
            $p.'date_naissance.before' => 'La date de naissance doit être passée.',
            $p.'date_naissance.after' => 'Date de naissance trop ancienne.',
            $p.'matricule.regex' => 'Matricule : lettres, chiffres, tirets et barres obliques seulement.',
            $p.'statut.prohibited' => 'Le statut change avec un départ ou la fin d\'année, pas depuis la fiche.',
            $p.'tuteurs.required' => $parent,
            $p.'tuteurs.min' => $parent,
            $p.'tuteurs.max' => 'Un élève a au plus '.self::PARENTS_MAX.' parents ou tuteurs.',
            $p.'tuteurs.*.nom.required_without' => 'Nom du parent obligatoire.',
            $p.'tuteurs.*.telephone.required_without' => 'Téléphone du parent obligatoire.',
            $p.'tuteurs.*.lien.in' => $lien,
            $p.'tuteurs.*.lien.required' => 'Précisez le lien avec l\'élève.',
            'nom.required_without' => 'Nom du parent obligatoire.',
            'telephone.required_without' => 'Téléphone du parent obligatoire.',
            'lien.in' => $lien,
            'lien.required' => 'Précisez le lien avec l\'élève.',
        ];
    }

    /** @return array<string, mixed> */
    public static function presenter(Eleve $eleve, bool $detail = false): array
    {
        $tuteurs = $eleve->tuteurs->sortByDesc(fn (Tuteur $t) => $t->lien->est_principal)->values();
        $principal = $tuteurs->first(fn (Tuteur $t) => $t->lien->est_principal);

        $donnees = [
            'id' => $eleve->id,
            'matricule' => $eleve->matricule,
            'nom' => $eleve->nom,
            'prenom' => $eleve->prenom,
            'sexe' => $eleve->sexe,
            'date_naissance' => $eleve->date_naissance->format('Y-m-d'),
            'lieu_naissance' => $eleve->lieu_naissance,
            'statut' => $eleve->statut,
            'a_photo' => $eleve->photo_chemin !== null,
            'tuteur_principal' => $principal === null ? null : self::presenterParent($principal),
            'classe_actuelle' => $eleve->inscriptionEnCours === null ? null : [
                'id' => $eleve->inscriptionEnCours->classe->id,
                'nom' => $eleve->inscriptionEnCours->classe->nom,
            ],
        ];

        if (! $detail) {
            return $donnees;
        }

        return [
            ...$donnees,
            'nationalite' => $eleve->nationalite,
            'adresse' => $eleve->adresse,
            'informations_medicales' => $eleve->informations_medicales,
            'tuteurs' => $tuteurs->map(fn (Tuteur $t) => self::presenterParent($t))->all(),
            'scolarite' => $eleve->inscriptions
                ->sortByDesc(fn (Inscription $i) => $i->annee->date_debut)
                ->map(fn (Inscription $i) => [
                    'annee' => $i->annee->libelle,
                    'classe' => $i->classe->nom,
                    'statut_eleve' => $i->statut_eleve,
                    'statut' => $i->statut,
                    'decision_fin_annee' => $i->decision_fin_annee,
                    'date_sortie' => $i->date_sortie?->format('Y-m-d'),
                    'motif_sortie' => $i->motif_sortie,
                    'changements' => InscriptionsController::presenterChangements($i),
                ])->values()->all(),
        ];
    }

    /** @return array<string, mixed> */
    private static function presenterParent(Tuteur $tuteur): array
    {
        return [
            'id' => $tuteur->id,
            'nom' => $tuteur->nom,
            'prenom' => $tuteur->prenom,
            'telephone' => $tuteur->telephone,
            'lien' => $tuteur->lien->lien,
            'est_principal' => $tuteur->lien->est_principal,
            'acces_espace_parent' => $tuteur->lien->acces_espace_parent,
        ];
    }
}
