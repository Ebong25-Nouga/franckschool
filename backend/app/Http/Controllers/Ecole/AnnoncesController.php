<?php

namespace App\Http\Controllers\Ecole;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Caisse\SituationEleve;
use App\Domaines\Eleves\Modeles\Inscription;
use App\Domaines\Journal\Journaliser;
use App\Domaines\Notifications\Actions\Notifier;
use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Domaines\Structure\Modeles\Classe;
use App\Http\Controllers\Controller;
use App\Socle\Ecole\EcoleCourante;
use App\Socle\Temps\HeureLocale;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Lot 9e-4 : annonces de l'école (droit « annonces »).
 * Exemple : « Réunion des parents samedi à 9 h » vers « Parents de la 4ème A » :
 * chaque parent de la classe reçoit une notification (cloche, et e-mail/téléphone
 * selon ses préférences). Une annonce n'est jamais effacée : elle est retirée avec un motif.
 */
class AnnoncesController extends Controller
{
    private const GROUPES = [
        'parents' => 'Tous les parents',
        'parents_reste' => 'Parents ayant un reste à payer',
        'enseignants' => 'Tous les enseignants',
        'personnel' => 'Tout le personnel',
        'parents_classe' => 'Parents de la',
    ];

    private const HISTORIQUE = 100;

    // Résolus à chaque appel : le contrôleur est gardé d'une requête à l'autre, l'école courante non.

    public function lister(): JsonResponse
    {
        $annee = AnneeScolaire::where('statut', 'active')->first();
        $lignes = DB::table('annonces as a')->leftJoin('utilisateurs as u', 'u.id', '=', 'a.cree_par')
            ->where('a.etablissement_id', app(EcoleCourante::class)->id())->orderByDesc('a.id')->limit(self::HISTORIQUE)
            ->get(['a.*', 'u.prenom', 'u.nom']);

        return response()->json(['data' => [
            'annonces' => $lignes->map(fn ($a) => [
                'id' => $a->id, 'titre' => $a->titre, 'message' => $a->message, 'destinataires' => $a->destinataires_libelle,
                'nombre_destinataires' => (int) $a->nombre_destinataires, 'auteur' => trim("{$a->prenom} {$a->nom}"),
                'date' => HeureLocale::versLocal(Carbon::parse($a->created_at))->format('Y-m-d H:i'),
                'retiree' => $a->retiree_le !== null, 'motif_retrait' => $a->motif_retrait,
            ])->values()->all(),
            'classes' => $annee === null ? [] : Classe::where('annee_scolaire_id', $annee->id)->orderBy('nom')->get(['id', 'nom'])
                ->map(fn (Classe $c) => ['id' => $c->id, 'nom' => $c->nom])->values()->all(),
        ]]);
    }

    public function publier(Request $request): JsonResponse
    {
        $d = $request->validate([
            'destinataires' => ['required', Rule::in(array_keys(self::GROUPES))],
            'classe_id' => ['required_if:destinataires,parents_classe', 'prohibited_unless:destinataires,parents_classe', 'integer'],
            'titre' => ['required', 'string', 'min:3', 'max:80'],
            'message' => ['required', 'string', 'min:10', 'max:600'],
        ], [
            'titre.min' => 'Donnez un titre.', 'message.min' => 'Écrivez le message (10 caractères au moins).',
            'classe_id.required_if' => 'Choisissez la classe.',
        ]);
        /** @var Utilisateur $auteur */
        $auteur = $request->user();
        $annee = AnneeScolaire::where('statut', 'active')->first();
        $classe = isset($d['classe_id']) ? Classe::when($annee, fn ($q) => $q->where('annee_scolaire_id', $annee->id))->findOrFail($d['classe_id']) : null;
        $libelle = $classe === null ? self::GROUPES[$d['destinataires']] : "Parents de la {$classe->nom}";
        $personnes = $this->destinataires($d['destinataires'], $annee, $classe)->reject(fn (Utilisateur $u) => $u->id === $auteur->id);
        if ($personnes->isEmpty()) {
            throw ValidationException::withMessages(['destinataires' => __('Personne ne peut recevoir cette annonce pour le moment.')]);
        }
        $titre = trim($d['titre']);
        $message = trim($d['message']);

        $id = DB::transaction(function () use ($d, $classe, $libelle, $personnes, $auteur, $titre, $message) {
            $id = DB::table('annonces')->insertGetId([
                'etablissement_id' => app(EcoleCourante::class)->id(), 'titre' => $titre, 'message' => $message,
                'destinataires' => $d['destinataires'], 'classe_id' => $classe?->id, 'destinataires_libelle' => $libelle,
                'nombre_destinataires' => $personnes->count(), 'cree_par' => $auteur->id, 'created_at' => now(), 'updated_at' => now(),
            ]);
            app(Journaliser::class)->ecrire($auteur, 'creation', 'Annonces', 'annonce', $id, "Annonce « {$titre} » publiée vers {$libelle} ({$personnes->count()} personne(s))");

            return $id;
        });
        // Après l'enregistrement : un envoi raté ne doit pas annuler l'annonce.
        app(Notifier::class)->envoyer($personnes, 'annonce', 'informations', $titre, $message);

        return response()->json(['data' => ['id' => $id, 'nombre_destinataires' => $personnes->count(), 'destinataires' => $libelle]], 201);
    }

    public function retirer(Request $request, int $annonce): JsonResponse
    {
        $d = $request->validate(['motif' => ['required', 'string', 'min:3', 'max:255']], ['motif.min' => 'Indiquez le motif du retrait.']);
        $ligne = DB::table('annonces')->where('etablissement_id', app(EcoleCourante::class)->id())->where('id', $annonce)->first() ?? abort(404);
        if ($ligne->retiree_le !== null) {
            throw ValidationException::withMessages(['motif' => __('Cette annonce est déjà retirée.')]);
        }
        DB::table('annonces')->where('id', $annonce)->update([
            'retiree_le' => now(), 'retiree_par' => $request->user()->id, 'motif_retrait' => trim($d['motif']), 'updated_at' => now(),
        ]);
        app(Journaliser::class)->ecrire($request->user(), 'annulation', 'Annonces', 'annonce', $annonce, "Annonce « {$ligne->titre} » retirée : ".trim($d['motif']));

        return response()->json(['data' => ['id' => $annonce, 'retiree' => true]]);
    }

    /** @return Collection<int, Utilisateur> */
    private function destinataires(string $groupe, ?AnneeScolaire $annee, ?Classe $classe): Collection
    {
        return match ($groupe) {
            'enseignants' => app(Notifier::class)->membres(['professeur']),
            'personnel' => app(Notifier::class)->membres(['administrateur', 'secretaire', 'professeur']),
            default => app(Notifier::class)->parentsDe($this->eleves($groupe, $annee, $classe)),
        };
    }

    /** @return list<int> les élèves dont les parents sont visés */
    private function eleves(string $groupe, ?AnneeScolaire $annee, ?Classe $classe): array
    {
        if ($annee === null) {
            return [];
        }
        $inscrits = Inscription::where('annee_scolaire_id', $annee->id)->whereIn('statut', Inscription::STATUTS_EN_COURS)
            ->when($classe, fn ($q) => $q->where('classe_id', $classe->id))->with('classe:id,niveau_id')->get(['id', 'eleve_id', 'classe_id']);
        if ($groupe === 'parents_reste') {
            $scolarite = SituationEleve::attenduEtVerse($annee, $inscrits);
            $inscrits = $inscrits->filter(fn (Inscription $i) => $scolarite[$i->id][0] > $scolarite[$i->id][1]);
        }

        return $inscrits->pluck('eleve_id')->unique()->values()->all();
    }
}
