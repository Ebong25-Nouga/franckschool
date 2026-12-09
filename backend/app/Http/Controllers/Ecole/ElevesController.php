<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Eleves\Actions\EnregistrerEleve;
use App\Domaines\Eleves\Actions\GererTuteurs;
use App\Domaines\Eleves\Modeles\Eleve;
use App\Domaines\Eleves\Modeles\EleveTuteur;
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
            ->with('tuteurs')
            ->orderBy('nom')->orderBy('prenom')
            ->paginate((int) ($filtres['par_page'] ?? self::PAR_PAGE));

        return response()->json([
            'data' => collect($page->items())->map(fn (Eleve $e) => self::presenter($e))->all(),
            'meta' => ['total' => $page->total(), 'page' => $page->currentPage(), 'par_page' => $page->perPage()],
        ]);
    }

    public function afficher(Eleve $eleve): JsonResponse
    {
        return response()->json(['data' => self::presenter($eleve->load('tuteurs'), detail: true)]);
    }

    public function creer(Request $request, EnregistrerEleve $action): JsonResponse
    {
        $donnees = $request->validate([
            ...$this->reglesFiche(obligatoire: true),
            'tuteurs' => ['required', 'array', 'min:1', 'max:'.self::PARENTS_MAX],
            'tuteurs.*' => ['array'],
            'tuteurs.*.tuteur_id' => ['nullable', 'integer'],
            'tuteurs.*.nom' => ['required_without:tuteurs.*.tuteur_id', 'nullable', 'string', 'max:100'],
            'tuteurs.*.prenom' => ['nullable', 'string', 'max:100'],
            'tuteurs.*.telephone' => ['required_without:tuteurs.*.tuteur_id', 'nullable', 'string', 'max:30', new RegleTelephone],
            'tuteurs.*.telephone_secondaire' => ['nullable', 'string', 'max:30', new RegleTelephone],
            'tuteurs.*.email' => ['nullable', 'email:rfc', 'max:150'],
            'tuteurs.*.profession' => ['nullable', 'string', 'max:100'],
            'tuteurs.*.adresse' => ['nullable', 'string', 'max:255'],
            ...$this->reglesLien('tuteurs.*.'),
        ], $this->messages());

        [$eleve, $repris] = $action->creer($donnees);

        return response()->json([
            'data' => self::presenter($eleve->load('tuteurs'), detail: true),
            'parents_repris' => $repris,
        ], 201);
    }

    public function modifier(Request $request, Eleve $eleve, EnregistrerEleve $action): JsonResponse
    {
        $donnees = $request->validate($this->reglesFiche(obligatoire: false), $this->messages());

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
            ...$this->reglesLien(''),
        ], $this->messages());

        if ($eleve->tuteurs()->count() >= self::PARENTS_MAX) {
            return response()->json(['message' => 'Un élève a au plus '.self::PARENTS_MAX.' parents ou tuteurs.'], 422);
        }

        [, $repris] = $action->lier($eleve, $donnees);

        return response()->json([
            'data' => self::presenter($eleve->load('tuteurs'), detail: true),
            'parent_repris' => $repris,
        ], 201);
    }

    public function modifierLien(Request $request, Eleve $eleve, Tuteur $tuteur, GererTuteurs $action): JsonResponse
    {
        $donnees = $request->validate([
            'lien' => ['sometimes', 'required', Rule::in(EleveTuteur::LIENS)],
            'est_principal' => ['sometimes', 'boolean'],
            'acces_espace_parent' => ['sometimes', 'boolean'],
        ], $this->messages());

        $action->modifierLien($eleve, $tuteur, $donnees);

        return $this->afficher($eleve);
    }

    public function retirerTuteur(Eleve $eleve, Tuteur $tuteur, GererTuteurs $action): Response
    {
        $action->retirer($eleve, $tuteur);

        return response()->noContent();
    }

    /** @return array<string, list<mixed>> */
    private function reglesFiche(bool $obligatoire): array
    {
        $requis = $obligatoire ? ['required'] : ['sometimes', 'required'];

        return [
            'matricule' => ['sometimes', 'nullable', 'string', 'max:30', 'regex:/^[A-Za-z0-9\/-]+$/'],
            'nom' => [...$requis, 'string', 'max:100'],
            'prenom' => [...$requis, 'string', 'max:100'],
            'sexe' => [...$requis, Rule::in(Eleve::SEXES)],
            'date_naissance' => [...$requis, 'date_format:Y-m-d', 'before:today', 'after:1980-01-01'],
            'lieu_naissance' => ['sometimes', 'nullable', 'string', 'max:100'],
            'nationalite' => ['sometimes', 'nullable', 'string', 'max:60'],
            'adresse' => ['sometimes', 'nullable', 'string', 'max:255'],
            'informations_medicales' => ['sometimes', 'nullable', 'string', 'max:2000'],
            // Le statut change avec les départs et les fins d'année (étape 2c).
            'statut' => ['prohibited'],
        ];
    }

    /** @return array<string, list<mixed>> */
    private function reglesLien(string $prefixe): array
    {
        return [
            $prefixe.'lien' => ['required', Rule::in(EleveTuteur::LIENS)],
            $prefixe.'est_principal' => ['sometimes', 'boolean'],
            $prefixe.'acces_espace_parent' => ['sometimes', 'boolean'],
        ];
    }

    /** @return array<string, string> */
    private function messages(): array
    {
        $lien = 'Lien : père, mère, tuteur, tutrice, oncle, tante, grand-parent, frère ou sœur, autre.';

        return [
            'sexe.in' => 'Sexe : M ou F.',
            'date_naissance.date_format' => 'Date de naissance : au format AAAA-MM-JJ (ex. 2013-03-12).',
            'date_naissance.before' => 'La date de naissance doit être passée.',
            'date_naissance.after' => 'Date de naissance trop ancienne.',
            'matricule.regex' => 'Matricule : lettres, chiffres, tirets et barres obliques seulement.',
            'statut.prohibited' => 'Le statut change avec un départ ou la fin d\'année, pas depuis la fiche.',
            'tuteurs.required' => 'Donnez au moins un parent ou tuteur.',
            'tuteurs.min' => 'Donnez au moins un parent ou tuteur.',
            'tuteurs.max' => 'Un élève a au plus '.self::PARENTS_MAX.' parents ou tuteurs.',
            'tuteurs.*.nom.required_without' => 'Nom du parent obligatoire.',
            'tuteurs.*.telephone.required_without' => 'Téléphone du parent obligatoire.',
            'nom.required_without' => 'Nom du parent obligatoire.',
            'telephone.required_without' => 'Téléphone du parent obligatoire.',
            'lien.in' => $lien,
            'tuteurs.*.lien.in' => $lien,
            'lien.required' => 'Précisez le lien avec l\'élève.',
            'tuteurs.*.lien.required' => 'Précisez le lien avec l\'élève.',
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
            'tuteur_principal' => $principal === null ? null : self::presenterParent($principal),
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
