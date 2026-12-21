<?php

namespace App\Domaines\Eleves\Actions;

use App\Domaines\Acces\DroitsEffectifs;
use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Eleves\Modeles\Eleve;
use App\Domaines\Eleves\Modeles\Tuteur;
use App\Socle\Contacts\Telephone;
use App\Socle\Ecole\EcoleCourante;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

/**
 * Parents et tuteurs d'un élève (décisions 022 à 024, 066 et 070).
 *
 * - Un parent est reconnu par son téléphone dans l'école : la maman de trois
 *   enfants n'a qu'une fiche. Une fiche reprise n'est jamais écrasée : on
 *   complète seulement ce qui manquait.
 * - Si ce téléphone est déjà celui d'un compte de l'école (un enseignant qui
 *   est aussi parent), la fiche est rattachée à ce compte : une personne,
 *   un compte par école.
 * - Un élève garde toujours un parent, et toujours un seul tuteur principal.
 */
class GererTuteurs
{
    public const CHAMPS_FICHE = ['nom', 'prenom', 'telephone', 'telephone_secondaire', 'email', 'profession', 'adresse'];

    private const CHAMPS_FACULTATIFS = ['prenom', 'telephone_secondaire', 'email', 'profession', 'adresse'];

    public function __construct(private EcoleCourante $ecole, private DroitsEffectifs $droits) {}

    /**
     * Fiche choisie (tuteur_id), fiche du même téléphone, ou nouvelle fiche.
     * À appeler dans une transaction.
     *
     * @param  array<string, mixed>  $donnees
     * @return array{0: Tuteur, 1: bool} la fiche et « fiche déjà existante ? »
     */
    public function trouverOuCreer(array $donnees, string $prefixeErreur = ''): array
    {
        if (isset($donnees['tuteur_id'])) {
            $tuteur = Tuteur::find($donnees['tuteur_id'])
                ?? throw ValidationException::withMessages([$prefixeErreur.'tuteur_id' => __('Ce parent n\'existe pas dans votre école.')]);

            return [$tuteur, true];
        }

        $fiche = $this->nettoyer(array_intersect_key($donnees, array_flip(self::CHAMPS_FICHE)));
        $existant = Tuteur::where('telephone', $fiche['telephone'])->lockForUpdate()->first();

        if ($existant !== null) {
            $this->completer($existant, $fiche);

            return [$existant, true];
        }

        $tuteur = new Tuteur($fiche);
        $tuteur->utilisateur_id = $this->compteLibre($fiche['telephone']);
        $tuteur->save();

        return [$tuteur, false];
    }

    /**
     * @param  array<string, mixed>  $donnees  tuteur_id ou fiche + lien, est_principal, acces_espace_parent
     * @return array{0: Tuteur, 1: bool}
     */
    public function lier(Eleve $eleve, array $donnees): array
    {
        return $this->traduireDoublons(fn () => DB::transaction(function () use ($eleve, $donnees) {
            $this->verrouiller($eleve);
            [$tuteur, $repris] = $this->trouverOuCreer($donnees);

            if ($eleve->tuteurs()->whereKey($tuteur->id)->exists()) {
                throw ValidationException::withMessages([
                    isset($donnees['tuteur_id']) ? 'tuteur_id' : 'telephone' => __(':nom_complet est déjà un parent de cet élève.', ['nom_complet' => $tuteur->nomComplet()]),
                ]);
            }

            $principal = (bool) ($donnees['est_principal'] ?? ! $eleve->tuteurs()->exists());
            $this->attacher($eleve, $tuteur, $donnees['lien'], $principal, (bool) ($donnees['acces_espace_parent'] ?? true));

            return [$tuteur, $repris];
        }));
    }

    /** Attache un parent ; s'il devient principal, l'ancien principal ne l'est plus. */
    public function attacher(Eleve $eleve, Tuteur $tuteur, string $lien, bool $principal, bool $acces): void
    {
        if ($principal) {
            $this->retirerLePrincipal($eleve);
        }

        $eleve->tuteurs()->attach($tuteur->id, [
            'etablissement_id' => $this->ecole->id(),
            'lien' => $lien,
            'est_principal' => $principal,
            'acces_espace_parent' => $acces,
        ]);
    }

    /** @param  array<string, mixed>  $donnees  lien, est_principal, acces_espace_parent */
    public function modifierLien(Eleve $eleve, Tuteur $tuteur, array $donnees): void
    {
        DB::transaction(function () use ($eleve, $tuteur, $donnees) {
            $this->verrouiller($eleve);
            $lien = $this->lienDe($eleve, $tuteur);

            if (array_key_exists('est_principal', $donnees) && ! $donnees['est_principal'] && $lien->lien->est_principal) {
                throw new ConflictHttpException(__('Un élève garde toujours un tuteur principal : choisissez d\'abord un autre parent comme principal.'));
            }

            if (($donnees['est_principal'] ?? false) && ! $lien->lien->est_principal) {
                $this->retirerLePrincipal($eleve);
            }

            $eleve->tuteurs()->updateExistingPivot($tuteur->id, array_intersect_key($donnees, array_flip(['lien', 'est_principal', 'acces_espace_parent'])));
        });
    }

    public function retirer(Eleve $eleve, Tuteur $tuteur): void
    {
        DB::transaction(function () use ($eleve, $tuteur) {
            $this->verrouiller($eleve);
            $lien = $this->lienDe($eleve, $tuteur);

            if ($eleve->tuteurs()->count() === 1) {
                throw new ConflictHttpException(__(':nom_complet est le seul parent de :nom_complet2 : ajoutez d\'abord un autre parent.', ['nom_complet' => $tuteur->nomComplet(), 'nom_complet2' => $eleve->nomComplet()]));
            }

            if ($lien->lien->est_principal) {
                throw new ConflictHttpException(__(':nom_complet est le tuteur principal de :nom_complet2 : choisissez d\'abord un autre parent comme principal.', ['nom_complet' => $tuteur->nomComplet(), 'nom_complet2' => $eleve->nomComplet()]));
            }

            $eleve->tuteurs()->detach($tuteur->id);
        });
    }

    /** @param  array<string, mixed>  $donnees */
    public function modifierFiche(Tuteur $tuteur, array $donnees): Tuteur
    {
        return $this->traduireDoublons(function () use ($tuteur, $donnees) {
            $tuteur->update($this->nettoyer(array_intersect_key($donnees, array_flip(self::CHAMPS_FICHE))));

            return $tuteur;
        });
    }

    /**
     * @template T
     *
     * @param  callable(): T  $ecriture
     * @return T
     */
    public function traduireDoublons(callable $ecriture): mixed
    {
        try {
            return $ecriture();
        } catch (UniqueConstraintViolationException $erreur) {
            // Le message contient aussi la requête SQL : on cherche le NOM de l'index.
            if (str_contains($erreur->getMessage(), 'uq_tuteurs_ecole_telephone_actif')) {
                throw ValidationException::withMessages(['telephone' => __('Ce téléphone est déjà celui d\'un autre parent de l\'école.')]);
            }

            throw $erreur;
        }
    }

    /**
     * Noms sans espaces en trop, e-mail en minuscules, téléphones sous la
     * forme +237…, champs facultatifs vides → null.
     *
     * @param  array<string, mixed>  $fiche
     * @return array<string, mixed>
     */
    private function nettoyer(array $fiche): array
    {
        foreach (['nom', 'prenom', 'profession', 'adresse'] as $champ) {
            if (array_key_exists($champ, $fiche) && $fiche[$champ] !== null) {
                $fiche[$champ] = trim(preg_replace('/\s+/u', ' ', (string) $fiche[$champ]) ?? '');
            }
        }

        if (array_key_exists('email', $fiche) && $fiche['email'] !== null) {
            $fiche['email'] = Str::lower(trim((string) $fiche['email']));
        }

        foreach (['telephone', 'telephone_secondaire'] as $champ) {
            if (array_key_exists($champ, $fiche)) {
                $fiche[$champ] = Telephone::normaliser($fiche[$champ] === null ? null : (string) $fiche[$champ]);
            }
        }

        foreach (self::CHAMPS_FACULTATIFS as $champ) {
            if (array_key_exists($champ, $fiche) && $fiche[$champ] === '') {
                $fiche[$champ] = null;
            }
        }

        return $fiche;
    }

    /**
     * La fiche reprise reçoit ce qui lui manquait ; ce qu'elle avait déjà
     * n'est jamais remplacé en silence.
     *
     * @param  array<string, mixed>  $fiche
     */
    private function completer(Tuteur $tuteur, array $fiche): void
    {
        foreach (self::CHAMPS_FACULTATIFS as $champ) {
            if ($tuteur->{$champ} === null && ($fiche[$champ] ?? null) !== null) {
                $tuteur->{$champ} = $fiche[$champ];
            }
        }

        $tuteur->save();
    }

    /** Compte de l'école qui a ce téléphone et n'est pas encore rattaché à une fiche de parent. */
    private function compteLibre(string $telephone): ?int
    {
        $compte = Utilisateur::where('etablissement_id', $this->ecole->id())->where('telephone', $telephone)->value('id');

        if ($compte === null || Tuteur::withTrashed()->where('utilisateur_id', $compte)->exists()) {
            return null;
        }

        // Lot 11 (faille 1.1) : sans le droit « parents », une secrétaire ne peut pas
        // rattacher un compte du personnel (le sien, par exemple) comme parent d'un élève.
        $types = DB::table('etablissement_utilisateurs')
            ->where('utilisateur_id', $compte)->where('etablissement_id', $this->ecole->id())
            ->pluck('type_compte')->all();
        if (array_diff($types, ['parent']) !== [] && ! $this->peutLierLePersonnel()) {
            return null;
        }

        return (int) $compte;
    }

    private function peutLierLePersonnel(): bool
    {
        $auteur = auth()->user();

        return $auteur instanceof Utilisateur
            && $this->droits->aLaPermission($auteur, 'parents', $this->ecole->id());
    }

    private function retirerLePrincipal(Eleve $eleve): void
    {
        $eleve->tuteurs()->newPivotStatement()
            ->where('eleve_id', $eleve->id)
            ->where('est_principal', true)
            ->update(['est_principal' => false, 'updated_at' => now()]);
    }

    private function lienDe(Eleve $eleve, Tuteur $tuteur): Tuteur
    {
        return $eleve->tuteurs()->whereKey($tuteur->id)->first()
            ?? throw ValidationException::withMessages(['tuteur_id' => __(':nom_complet n\'est pas un parent de cet élève.', ['nom_complet' => $tuteur->nomComplet()])]);
    }

    /** Deux secrétaires qui modifient les parents du même élève passent l'une après l'autre. */
    private function verrouiller(Eleve $eleve): void
    {
        Eleve::whereKey($eleve->id)->lockForUpdate()->value('id');
    }
}
