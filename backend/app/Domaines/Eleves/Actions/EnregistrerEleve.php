<?php

namespace App\Domaines\Eleves\Actions;

use App\Domaines\Eleves\Modeles\Eleve;
use App\Socle\Ecole\EcoleCourante;
use App\Socle\Temps\HeureLocale;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

/**
 * Ajoute ou modifie un élève de l'école courante, avec ses parents
 * (audit § 4.3, décisions 025, 066 et 070).
 *
 * - Matricule donné par l'école, ou fabriqué : préfixe de l'école (ses
 *   paramètres, sinon son code) + année + numéro qui se suit (CBE26-0001, CBE26-0002…), jamais réutilisé.
 * - Un élève qui a déjà une fiche (même nom, même prénom, même date de
 *   naissance) n'en reçoit pas une deuxième.
 * - Au moins un parent, un seul tuteur principal (le premier si aucun
 *   n'est désigné). Un parent déjà connu de l'école est repris par son
 *   téléphone (voir GererTuteurs).
 */
class EnregistrerEleve
{
    private const CHAMPS_FICHE = ['nom', 'prenom', 'sexe', 'date_naissance', 'lieu_naissance', 'nationalite', 'adresse', 'informations_medicales'];

    private const CHIFFRES_DU_NUMERO = 4;

    public function __construct(private EcoleCourante $ecole, private GererTuteurs $tuteurs) {}

    /**
     * @param  array<string, mixed>  $donnees  fiche + matricule facultatif + tuteurs
     * @return array{0: Eleve, 1: list<int>} l'élève et les parents repris
     */
    public function creer(array $donnees): array
    {
        $donnees = $this->nettoyer($donnees);
        $principal = $this->indexDuPrincipal($donnees['tuteurs']);

        return $this->traduireDoublons(fn () => DB::transaction(function () use ($donnees, $principal) {
            // Une création à la fois par école : le numéro du matricule ne se dédouble pas.
            $codeEcole = (string) DB::table('etablissements')->where('id', $this->ecole->id())->lockForUpdate()->value('code');
            $prefixeChoisi = DB::table('parametres_etablissements')->where('etablissement_id', $this->ecole->id())->value('prefixe_matricule');
            $this->verifierQuIlNExistePas($donnees);

            $eleve = new Eleve(array_intersect_key($donnees, array_flip(self::CHAMPS_FICHE)));
            $eleve->matricule = $donnees['matricule'] ?? $this->prochainMatricule($prefixeChoisi ?: $codeEcole);
            $eleve->statut = 'actif';
            $eleve->save();

            $repris = [];
            foreach ($donnees['tuteurs'] as $i => $parent) {
                [$tuteur, $dejaConnu] = $this->tuteurs->trouverOuCreer($parent, "tuteurs.{$i}.");

                if ($eleve->tuteurs()->whereKey($tuteur->id)->exists()) {
                    throw ValidationException::withMessages(["tuteurs.{$i}.telephone" => __(':nom_complet est donné deux fois.', ['nom_complet' => $tuteur->nomComplet()])]);
                }

                $this->tuteurs->attacher($eleve, $tuteur, $parent['lien'], $i === $principal, (bool) ($parent['acces_espace_parent'] ?? true));

                if ($dejaConnu) {
                    $repris[] = $tuteur->id;
                }
            }

            return [$eleve, $repris];
        }));
    }

    /** @param  array<string, mixed>  $donnees */
    public function modifier(Eleve $eleve, array $donnees): Eleve
    {
        $donnees = $this->nettoyer($donnees);

        return $this->traduireDoublons(fn () => DB::transaction(function () use ($eleve, $donnees) {
            $eleve->fill(array_intersect_key($donnees, array_flip(self::CHAMPS_FICHE)));

            if (isset($donnees['matricule'])) {
                $eleve->matricule = $donnees['matricule'];
            }

            if ($eleve->isDirty(['nom', 'prenom', 'date_naissance'])) {
                DB::table('etablissements')->where('id', $this->ecole->id())->lockForUpdate()->value('id');
                $this->verifierQuIlNExistePas([
                    'nom' => $eleve->nom, 'prenom' => $eleve->prenom,
                    'date_naissance' => $eleve->date_naissance->format('Y-m-d'),
                ], $eleve->id);
            }

            $eleve->save();

            return $eleve;
        }));
    }

    /**
     * Le premier parent coché « principal », sinon le premier de la liste.
     *
     * @param  list<array<string, mixed>>  $tuteurs
     */
    private function indexDuPrincipal(array $tuteurs): int
    {
        $principaux = array_keys(array_filter($tuteurs, fn (array $t) => (bool) ($t['est_principal'] ?? false)));

        if (count($principaux) > 1) {
            throw ValidationException::withMessages(['tuteurs' => __('Un seul tuteur principal par élève.')]);
        }

        return $principaux[0] ?? 0;
    }

    /** @param  array<string, mixed>  $donnees */
    private function verifierQuIlNExistePas(array $donnees, ?int $saufEleve = null): void
    {
        // La comparaison de MySQL ignore majuscules et accents : « Ngono » = « NGONO ».
        $existant = Eleve::where('nom', $donnees['nom'])
            ->where('prenom', $donnees['prenom'])
            ->whereDate('date_naissance', $donnees['date_naissance'])
            ->when($saufEleve !== null, fn ($requete) => $requete->whereKeyNot($saufEleve))
            ->first();

        if ($existant !== null) {
            throw new ConflictHttpException(
                __('Cet élève a déjà une fiche : :nom_complet, né(e) le :valeur, matricule :matricule.', ['nom_complet' => $existant->nomComplet(), 'valeur' => $existant->date_naissance->format('d/m/Y'), 'matricule' => $existant->matricule])
            );
        }
    }

    /**
     * CBE26-0007 : préfixe choisi par l'école dans ses paramètres (sinon son
     * code, 6 caractères au plus), année à Douala, numéro suivant.
     */
    private function prochainMatricule(string $codeEcole): string
    {
        $code = substr(preg_replace('/[^A-Z0-9]/', '', Str::upper(Str::ascii($codeEcole))) ?? '', 0, 6);
        $prefixe = ($code === '' ? 'EL' : $code).HeureLocale::maintenant()->format('y').'-';

        // Les élèves supprimés comptent aussi : un matricule n'est jamais redonné.
        $dernier = Eleve::withTrashed()
            ->where('matricule', 'like', $prefixe.'%')
            ->pluck('matricule')
            ->map(fn (string $m) => substr($m, strlen($prefixe)))
            ->filter(fn (string $numero) => ctype_digit($numero))
            ->map(fn (string $numero) => (int) $numero)
            ->max() ?? 0;

        return $prefixe.str_pad((string) ($dernier + 1), self::CHIFFRES_DU_NUMERO, '0', STR_PAD_LEFT);
    }

    /**
     * Noms sans espaces en trop (nom en majuscules), matricule en majuscules,
     * champs facultatifs vides → null.
     *
     * @param  array<string, mixed>  $donnees
     * @return array<string, mixed>
     */
    private function nettoyer(array $donnees): array
    {
        foreach (['nom', 'prenom', 'lieu_naissance', 'nationalite', 'adresse', 'matricule', 'informations_medicales'] as $champ) {
            if (array_key_exists($champ, $donnees) && $donnees[$champ] !== null) {
                $valeur = $champ === 'informations_medicales'
                    ? trim((string) $donnees[$champ])
                    : trim(preg_replace('/\s+/u', ' ', (string) $donnees[$champ]) ?? '');
                $donnees[$champ] = $valeur === '' ? null : $valeur;
            }
        }

        if (isset($donnees['nom'])) {
            $donnees['nom'] = Str::upper($donnees['nom']);
        }

        if (isset($donnees['matricule'])) {
            $donnees['matricule'] = Str::upper($donnees['matricule']);
        }

        return $donnees;
    }

    /**
     * @template T
     *
     * @param  callable(): T  $ecriture
     * @return T
     */
    private function traduireDoublons(callable $ecriture): mixed
    {
        try {
            return $this->tuteurs->traduireDoublons($ecriture);
        } catch (UniqueConstraintViolationException $erreur) {
            if (str_contains($erreur->getMessage(), 'uq_eleves_matricule')) {
                throw ValidationException::withMessages(['matricule' => __('Ce matricule est déjà utilisé dans l\'école.')]);
            }

            throw $erreur;
        }
    }
}
