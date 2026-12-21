<?php

namespace App\Domaines\Notifications\Actions;

use App\Domaines\Acces\DroitsEffectifs;
use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Notifications\AvisHorsApplication;
use App\Domaines\Notifications\Modeles\Notification;
use App\Socle\Ecole\EcoleCourante;
use Closure;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\App;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Notification as Envoi;

/**
 * Prévenir des personnes (décision 089).
 *  1. Une ligne dans la cloche de chacune, tout de suite.
 *  2. Un e-mail et/ou une notification sur le téléphone, en arrière-plan,
 *     seulement si la personne l'a choisi (préférences) et après la fin de la
 *     transaction : si l'action est annulée, rien ne part.
 * Pas de SMS pour l'instant (payant).
 */
final class Notifier
{
    public const CATEGORIES = ['absences', 'notes', 'paiements', 'informations'];

    /** Par défaut : le téléphone pour tout, l'e-mail seulement pour l'argent (reçus). */
    public const PREFERENCES_PAR_DEFAUT = [
        'absences' => ['email' => false, 'push' => true],
        'notes' => ['email' => false, 'push' => true],
        'paiements' => ['email' => true, 'push' => true],
        'informations' => ['email' => false, 'push' => true],
    ];

    public function __construct(private EcoleCourante $ecole, private DroitsEffectifs $droits) {}

    /**
     * $titre et $texte : un texte tel quel (ex. une annonce écrite par l'école),
     * ou une fonction qui fabrique le texte avec __() : elle est appelée dans la
     * langue de chaque personne (décision 107), le français ou l'anglais.
     *
     * @param  iterable<Utilisateur>  $destinataires
     */
    public function envoyer(iterable $destinataires, string $type, string $categorie, string|Closure $titre, string|Closure $texte, ?string $lien = null, ?Model $sujet = null): int
    {
        $personnes = collect($destinataires)->unique('id')->values();
        if ($personnes->isEmpty()) {
            return 0;
        }

        // Un message raté ne doit jamais annuler l'action (absence, relevé, paiement…) : on le note dans le journal,
        // et les autres personnes sont quand même prévenues.
        $nomEcole = (string) DB::table('etablissements')->where('id', $this->ecole->id())->value('nom');
        $prevenues = 0;
        foreach ($personnes as $personne) {
            try {
                $langue = $personne->preferredLocale();
                $sonTitre = mb_substr(self::dansLaLangue($titre, $langue), 0, 120);
                $sonTexte = mb_substr(self::dansLaLangue($texte, $langue), 0, 500);
                Notification::create([
                    'utilisateur_id' => $personne->id, 'type' => $type, 'categorie' => $categorie,
                    'titre' => $sonTitre, 'texte' => $sonTexte, 'lien' => $lien,
                    'sujet_type' => $sujet?->getMorphClass(), 'sujet_id' => $sujet?->getKey(),
                ]);
                Envoi::send($personne, new AvisHorsApplication($categorie, $sonTitre, $sonTexte, $lien, $nomEcole));
                $prevenues++;
            } catch (\Throwable $e) {
                report($e);
            }
        }

        return $prevenues;
    }

    private static function dansLaLangue(string|Closure $texte, string $langue): string
    {
        if (is_string($texte)) {
            return $texte;
        }
        $avant = App::getLocale();
        App::setLocale($langue);
        try {
            return (string) $texte();
        } finally {
            App::setLocale($avant);
        }
    }

    /**
     * Les comptes parents (valides dans cette école) rattachés à ces élèves.
     *
     * @param  iterable<int>  $eleveIds
     * @return Collection<int, Utilisateur>
     */
    public function parentsDe(iterable $eleveIds): Collection
    {
        $ids = DB::table('eleve_tuteurs as et')
            ->join('tuteurs as t', 't.id', '=', 'et.tuteur_id')
            ->where('et.etablissement_id', $this->ecole->id())
            ->whereIn('et.eleve_id', collect($eleveIds)->all())
            ->whereNotNull('t.utilisateur_id')
            ->whereNull('t.deleted_at')
            ->distinct()->pluck('t.utilisateur_id');

        return $this->valides($ids->all())->filter(fn (Utilisateur $u) => $this->droits->estMembreDe($u, (int) $this->ecole->id()))->values();
    }

    /**
     * Les membres de l'école qui ont ce droit (ex. « remboursements.approuver »),
     * sauf la personne qui vient d'agir.
     *
     * @return Collection<int, Utilisateur>
     */
    public function ayantLeDroit(string $code, ?Utilisateur $sauf = null): Collection
    {
        $ids = DB::table('etablissement_utilisateurs')->where('etablissement_id', $this->ecole->id())
            ->where('statut', 'actif')->whereIn('type_compte', ['administrateur', 'secretaire'])
            ->distinct()->pluck('utilisateur_id');

        return $this->valides($ids->all())
            ->filter(fn (Utilisateur $u) => $u->id !== $sauf?->id && $this->droits->aLaPermission($u, $code, (int) $this->ecole->id()))
            ->values();
    }

    /**
     * Les administrateurs (direction) de l'école : abonnement, paiement de l'école.
     * Pas de contrôle des droits ici : l'école peut être bloquée, ils doivent quand même être prévenus.
     *
     * @return Collection<int, Utilisateur>
     */
    public function administrateurs(): Collection
    {
        return $this->membres(['administrateur']);
    }

    /**
     * Les comptes actifs de l'école de ces types (« professeur », « secretaire »…).
     *
     * @param  list<string>  $types
     * @return Collection<int, Utilisateur>
     */
    public function membres(array $types): Collection
    {
        $ids = DB::table('etablissement_utilisateurs')->where('etablissement_id', $this->ecole->id())
            ->where('statut', 'actif')->whereIn('type_compte', $types)
            ->distinct()->pluck('utilisateur_id');

        return $this->valides($ids->all());
    }

    /** @return array<string, array{email: bool, push: bool}> */
    public static function preferences(Utilisateur $utilisateur): array
    {
        $enregistrees = $utilisateur->preferences_notifications ?? [];
        $resultat = [];
        foreach (self::PREFERENCES_PAR_DEFAUT as $categorie => $defaut) {
            foreach ($defaut as $canal => $valeur) {
                $resultat[$categorie][$canal] = (bool) ($enregistrees[$categorie][$canal] ?? $valeur);
            }
        }

        return $resultat;
    }

    /**
     * @param  list<int|string>  $ids
     * @return Collection<int, Utilisateur>
     */
    private function valides(array $ids): Collection
    {
        return Utilisateur::whereIn('id', $ids)->where('statut', 'actif')->get();
    }
}
