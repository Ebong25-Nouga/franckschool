<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Acces\Modeles\LienActivation;
use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Enseignants\Actions\AffecterMatieres;
use App\Domaines\Enseignants\Actions\EnregistrerEnseignant;
use App\Domaines\Enseignants\Modeles\Professeur;
use App\Domaines\Enseignants\Modeles\ProfesseurMatiere;
use App\Domaines\Journal\Journaliser;
use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Domaines\Structure\Modeles\Classe;
use App\Domaines\Structure\Modeles\Matiere;
use App\Http\Controllers\Controller;
use App\Socle\Contacts\Telephone;
use Closure;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Collection as Liste;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Page « Enseignants » (étape 1c, décisions 016 et 066) : fiche, contrat,
 * heures par semaine, matières assurées et classe principale.
 * Tout passe par le droit « enseignants » (les téléphones et e-mails sont
 * des données personnelles).
 */
class EnseignantsController extends Controller
{
    public function lister(Request $request): JsonResponse
    {
        $request->validate(['statut' => ['sometimes', Rule::in(Professeur::STATUTS)]]);

        $professeurs = Professeur::query()
            ->when($request->filled('statut'), fn ($requete) => $requete->where('statut', $request->string('statut')))
            ->with(['compte', 'affectationsEnCours.matiere.classe'])
            ->get()
            ->sortBy(fn (Professeur $p) => mb_strtolower("{$p->compte->nom} {$p->compte->prenom}"))
            ->values();

        $principales = $this->classesPrincipales($professeurs);

        return response()->json(['data' => $professeurs->map(fn (Professeur $p) => self::presenter($p, $principales->get($p->id, collect())))]);
    }

    public function afficher(Professeur $professeur): JsonResponse
    {
        $professeur->load(['compte', 'affectationsEnCours.matiere.classe']);
        $principales = $this->classesPrincipales(new Collection([$professeur]));

        return response()->json(['data' => self::presenter($professeur, $principales->get($professeur->id, collect()))]);
    }

    public function creer(Request $request, EnregistrerEnseignant $action): JsonResponse
    {
        $donnees = $request->validate([
            'civilite' => ['required', Rule::in(Professeur::CIVILITES)],
            'nom' => ['required', 'string', 'max:100'],
            'prenom' => ['required', 'string', 'max:100'],
            'telephone' => ['nullable', 'required_without:email', 'string', 'max:30', $this->telephoneValide()],
            'email' => ['nullable', 'required_without:telephone', 'email:rfc', 'max:150'],
            'specialite' => ['required', 'string', 'max:100'],
            ...$this->reglesFiche(),
            'type_contrat' => ['required', Rule::in(Professeur::CONTRATS)],
            'heures_par_semaine' => ['required', 'integer', 'min:1', 'max:'.Professeur::HEURES_MAXIMALES],
            'statut' => ['prohibited'],
        ], $this->messages());

        [$professeur, $compteExistant] = $action->creer($donnees, $this->auteur($request));

        return response()->json([
            'data' => self::presenter($professeur->load('affectationsEnCours.matiere.classe'), collect()),
            'compte_existant' => $compteExistant,
        ], 201);
    }

    public function modifier(Request $request, Professeur $professeur, EnregistrerEnseignant $action): JsonResponse
    {
        $donnees = $request->validate([
            'civilite' => ['sometimes', 'required', Rule::in(Professeur::CIVILITES)],
            'nom' => ['sometimes', 'required', 'string', 'max:100'],
            'prenom' => ['sometimes', 'required', 'string', 'max:100'],
            'telephone' => ['sometimes', 'nullable', 'string', 'max:30', $this->telephoneValide()],
            'email' => ['sometimes', 'nullable', 'email:rfc', 'max:150'],
            'specialite' => ['sometimes', 'required', 'string', 'max:100'],
            ...$this->reglesFiche(),
            'type_contrat' => ['sometimes', 'required', Rule::in(Professeur::CONTRATS)],
            'heures_par_semaine' => ['sometimes', 'required', 'integer', 'min:1', 'max:'.Professeur::HEURES_MAXIMALES],
            'statut' => ['sometimes', 'required', Rule::in(Professeur::STATUTS)],
        ], $this->messages());

        return $this->afficher($action->modifier($professeur, $donnees));
    }

    /**
     * Lot 9b (décision 102) : l'école donne l'accès à un enseignant. Un lien (72 h) part
     * sur son e-mail ; il y choisit lui-même son mot de passe. Le lien est aussi rendu
     * une fois, pour prévenir l'enseignant par WhatsApp.
     */
    public function donnerAcces(Request $request, Professeur $professeur, Journaliser $journal): JsonResponse
    {
        /** @var Utilisateur $auteur */
        $auteur = $request->user();

        $jeton = DB::transaction(function () use ($professeur, $auteur, $journal) {
            $compte = Utilisateur::lockForUpdate()->findOrFail($professeur->utilisateur_id);
            if ($compte->email === null) {
                throw ValidationException::withMessages(['email' => __('Ajoutez d\'abord l\'e-mail de l\'enseignant : le lien pour choisir son mot de passe part par e-mail.')]);
            }
            if (! in_array($compte->statut, ['actif', 'en_attente'], true) || ! $professeur->estActif()) {
                throw ValidationException::withMessages(['compte' => __('Ce compte est désactivé : réactivez d\'abord l\'enseignant.')]);
            }
            if ($compte->mot_de_passe_change_le !== null) {
                throw ValidationException::withMessages(['compte' => __('Cet enseignant a déjà choisi son mot de passe. S\'il l\'a oublié, il clique « Mot de passe oublié » sur la page de l\'école.')]);
            }

            $jeton = LienActivation::donner($compte, $auteur);
            $journal->ecrire($auteur, 'modification', 'Comptes', 'utilisateur', $compte->id,
                "Accès donné à {$compte->nomComplet()} : lien pour choisir son mot de passe (72 h)");

            return $jeton;
        });

        return response()->json(['data' => [
            'lien_activation' => LienActivation::adresse($jeton),
            'email_parti' => LienActivation::envoyerParEmail($jeton),
            'expire_le' => now()->addHours(LienActivation::DUREE_HEURES)->toIso8601String(),
        ]]);
    }

    /** Confier une matière d'une classe ; « remplacer » confirme le remplacement de l'enseignant actuel. */
    public function affecter(Request $request, Professeur $professeur, AffecterMatieres $action): JsonResponse
    {
        $donnees = $request->validate([
            'matiere_id' => ['required', 'integer'],
            'remplacer' => ['sometimes', 'boolean'],
        ]);

        $matiere = Matiere::with('classe.annee')->find($donnees['matiere_id'])
            ?? throw ValidationException::withMessages(['matiere_id' => __('Cette matière n\'existe pas dans votre école.')]);

        $action->affecter($professeur, $matiere, (bool) ($donnees['remplacer'] ?? false), $this->auteur($request));

        return $this->afficher($professeur);
    }

    public function retirer(Professeur $professeur, Matiere $matiere, AffecterMatieres $action): Response
    {
        $action->retirer($professeur, $matiere->load('classe.annee'));

        return response()->noContent();
    }

    /** @return array<string, list<string>> */
    private function reglesFiche(): array
    {
        return [
            'matricule' => ['sometimes', 'nullable', 'string', 'max:30'],
            'date_embauche' => ['sometimes', 'nullable', 'date_format:Y-m-d'],
        ];
    }

    /** @return array<string, string> */
    private function messages(): array
    {
        $heures = 'Heures par semaine : entre 1 et '.Professeur::HEURES_MAXIMALES.'.';
        $contact = 'Donnez au moins un téléphone ou un e-mail pour la connexion.';

        return [
            'telephone.required_without' => $contact,
            'email.required_without' => $contact,
            'heures_par_semaine.min' => $heures,
            'heures_par_semaine.max' => $heures,
            'civilite.in' => 'Civilité : M., Mme ou Mlle.',
            'type_contrat.in' => 'Contrat : permanent ou vacataire.',
        ];
    }

    private function telephoneValide(): Closure
    {
        return function (string $attribut, mixed $valeur, Closure $echec) {
            if ($valeur !== null && ! Telephone::estValide((string) $valeur)) {
                $echec('Numéro invalide : 9 chiffres commençant par 6 ou 2 (ex. 6 77 12 34 56).');
            }
        };
    }

    private function auteur(Request $request): ?Utilisateur
    {
        $auteur = $request->user();

        return $auteur instanceof Utilisateur ? $auteur : null;
    }

    /**
     * Classes principales de chaque enseignant, dans une année encore ouverte.
     *
     * @param  Collection<int, Professeur>  $professeurs
     * @return Liste<int|string, Collection<int, Classe>>
     */
    private function classesPrincipales(Collection $professeurs): Liste
    {
        return Classe::whereIn('professeur_principal_id', $professeurs->modelKeys())
            ->whereHas('annee', fn ($annee) => $annee->whereIn('statut', AnneeScolaire::STATUTS_MODIFIABLES))
            ->orderBy('nom')
            ->get()
            ->groupBy('professeur_principal_id');
    }

    /**
     * @param  Liste<int, Classe>  $classesPrincipales
     * @return array<string, mixed>
     */
    public static function presenter(Professeur $professeur, Liste $classesPrincipales): array
    {
        $compte = $professeur->compte;

        return [
            'id' => $professeur->id,
            'civilite' => $professeur->civilite,
            'nom' => $compte->nom,
            'prenom' => $compte->prenom,
            'nom_affiche' => $professeur->nomAffiche(),
            'telephone' => $compte->telephone,
            'email' => $compte->email,
            'matricule' => $professeur->matricule,
            'specialite' => $professeur->specialite,
            'type_contrat' => $professeur->type_contrat,
            'heures_par_semaine' => $professeur->heures_par_semaine,
            'date_embauche' => $professeur->date_embauche?->format('Y-m-d'),
            'statut' => $professeur->statut,
            'matieres' => $professeur->affectationsEnCours
                ->sortBy(fn (ProfesseurMatiere $a) => [$a->matiere->classe->nom, $a->matiere->nom])
                ->map(fn (ProfesseurMatiere $a) => [
                    'matiere' => ['id' => $a->matiere->id, 'code' => $a->matiere->code, 'nom' => $a->matiere->nom],
                    'classe' => ['id' => $a->matiere->classe->id, 'nom' => $a->matiere->classe->nom],
                    'depuis' => $a->date_debut->format('Y-m-d'),
                ])->values()->all(),
            'classes_principales' => $classesPrincipales->map(fn (Classe $c) => ['id' => $c->id, 'nom' => $c->nom])->values()->all(),
        ];
    }
}
