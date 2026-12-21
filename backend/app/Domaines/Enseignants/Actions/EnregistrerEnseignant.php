<?php

namespace App\Domaines\Enseignants\Actions;

use App\Domaines\Acces\Actions\AjouterMembre;
use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Enseignants\Modeles\Professeur;
use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Domaines\Structure\Modeles\Classe;
use App\Socle\Contacts\Telephone;
use App\Socle\Ecole\EcoleCourante;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

/**
 * Ajoute ou modifie un enseignant de l'école courante (décisions 016 et 066).
 *
 * - Un enseignant = un compte de l'école + sa fiche (civilité, contrat, heures).
 * - Si le téléphone ou l'e-mail est déjà celui d'un compte de CETTE école
 *   (un parent par exemple), ce compte reçoit l'accès « professeur » : une
 *   personne garde un seul compte dans une école. Les autres écoles ne sont
 *   jamais regardées.
 * - Le compte créé n'a pas encore de mot de passe connu : le code provisoire
 *   arrive avec la connexion (lot 9).
 * - Un enseignant qui assure encore des matières ou une classe principale de
 *   l'année ne peut pas être désactivé.
 */
class EnregistrerEnseignant
{
    private const CHAMPS_COMPTE = ['nom', 'prenom', 'telephone', 'email'];

    public function __construct(private EcoleCourante $ecole, private AjouterMembre $ajouterMembre) {}

    /**
     * @param  array<string, mixed>  $donnees
     * @return array{0: Professeur, 1: bool} la fiche et « compte déjà existant ? »
     */
    public function creer(array $donnees, ?Utilisateur $auteur = null): array
    {
        $donnees = $this->nettoyer($donnees);

        return $this->traduireDoublons(fn () => DB::transaction(function () use ($donnees, $auteur) {
            $compte = $this->compteExistant($donnees);
            $existant = $compte !== null;

            if ($compte === null) {
                $compte = Utilisateur::create([
                    ...array_intersect_key($donnees, array_flip(self::CHAMPS_COMPTE)),
                    // Aucun mot de passe connu tant que le code provisoire n'est pas envoyé (lot 9).
                    'password' => Str::password(48),
                    'statut' => 'actif',
                ]);
            } else {
                $this->completerContacts($compte, $donnees);
            }

            $this->ajouterMembre->executer($compte, 'professeur', $auteur);

            $professeur = new Professeur(array_diff_key($donnees, array_flip(self::CHAMPS_COMPTE)));
            $professeur->utilisateur_id = $compte->id;
            $professeur->statut = 'actif';
            $professeur->save();

            return [$professeur->load('compte'), $existant];
        }));
    }

    /** @param  array<string, mixed>  $donnees */
    public function modifier(Professeur $professeur, array $donnees): Professeur
    {
        $donnees = $this->nettoyer($donnees);

        if (($donnees['statut'] ?? null) === 'inactif' && $professeur->estActif()) {
            $this->verifierQuIlPeutPartir($professeur);
        }

        return $this->traduireDoublons(fn () => DB::transaction(function () use ($professeur, $donnees) {
            $compte = $professeur->compte;
            $compte->fill(array_intersect_key($donnees, array_flip(self::CHAMPS_COMPTE)));

            if ($compte->telephone === null && $compte->email === null) {
                throw ValidationException::withMessages(['telephone' => __('Gardez au moins un téléphone ou un e-mail pour la connexion.')]);
            }

            $compte->save();
            $professeur->update(array_diff_key($donnees, array_flip(self::CHAMPS_COMPTE)));

            return $professeur->load('compte');
        }));
    }

    /**
     * Noms sans espaces en trop, e-mail en minuscules, téléphone sous la forme
     * +237…, champs facultatifs vides → null.
     *
     * @param  array<string, mixed>  $donnees
     * @return array<string, mixed>
     */
    private function nettoyer(array $donnees): array
    {
        foreach (['nom', 'prenom', 'specialite', 'matricule'] as $champ) {
            if (array_key_exists($champ, $donnees) && $donnees[$champ] !== null) {
                $valeur = trim(preg_replace('/\s+/u', ' ', (string) $donnees[$champ]) ?? '');
                $donnees[$champ] = $valeur === '' && in_array($champ, ['specialite', 'matricule'], true) ? null : $valeur;
            }
        }

        if (array_key_exists('email', $donnees)) {
            $email = Str::lower(trim((string) $donnees['email']));
            $donnees['email'] = $email === '' ? null : $email;
        }

        if (array_key_exists('telephone', $donnees)) {
            $donnees['telephone'] = Telephone::normaliser($donnees['telephone'] === null ? null : (string) $donnees['telephone']);
        }

        return $donnees;
    }

    /**
     * Compte de l'école courante qui a déjà ce téléphone ou cet e-mail.
     *
     * @param  array<string, mixed>  $donnees
     */
    private function compteExistant(array $donnees): ?Utilisateur
    {
        $dansLEcole = fn () => Utilisateur::where('etablissement_id', $this->ecole->id())->lockForUpdate();

        $parTelephone = isset($donnees['telephone']) ? $dansLEcole()->where('telephone', $donnees['telephone'])->first() : null;
        $parEmail = isset($donnees['email']) ? $dansLEcole()->where('email', $donnees['email'])->first() : null;

        if ($parTelephone !== null && $parEmail !== null && $parTelephone->id !== $parEmail->id) {
            throw ValidationException::withMessages([
                'email' => __('Ce téléphone et cet e-mail appartiennent à deux personnes différentes de l\'école.'),
            ]);
        }

        $compte = $parTelephone ?? $parEmail;

        if ($compte !== null && Professeur::where('utilisateur_id', $compte->id)->exists()) {
            $champ = $parTelephone !== null ? 'telephone' : 'email';
            throw ValidationException::withMessages([$champ => __(':nom_complet fait déjà partie des enseignants.', ['nom_complet' => $compte->nomComplet()])]);
        }

        return $compte;
    }

    /**
     * Le compte existant reçoit le téléphone ou l'e-mail qu'il n'avait pas ;
     * ce qu'il avait déjà n'est jamais remplacé en silence.
     *
     * @param  array<string, mixed>  $donnees
     */
    private function completerContacts(Utilisateur $compte, array $donnees): void
    {
        foreach (['telephone', 'email'] as $champ) {
            if ($compte->{$champ} === null && isset($donnees[$champ])) {
                $compte->{$champ} = $donnees[$champ];
            }
        }

        $compte->save();
    }

    private function verifierQuIlPeutPartir(Professeur $professeur): void
    {
        $matieres = $professeur->affectationsEnCours()->count();
        $classePrincipale = Classe::where('professeur_principal_id', $professeur->id)
            ->whereHas('annee', fn ($annee) => $annee->whereIn('statut', AnneeScolaire::STATUTS_MODIFIABLES))
            ->value('nom');

        if ($matieres > 0 || $classePrincipale !== null) {
            $raisons = array_filter([
                $matieres > 0 ? "{$matieres} matière(s) encore assurée(s)" : null,
                $classePrincipale !== null ? "professeur principal de la {$classePrincipale}" : null,
            ]);

            throw new ConflictHttpException(__('Impossible de désactiver cet enseignant : :valeur. Confiez-les d\'abord à un autre enseignant.', ['valeur' => implode(', ', $raisons)]));
        }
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
            return $ecriture();
        } catch (UniqueConstraintViolationException $erreur) {
            [$champ, $message] = match (true) {
                str_contains($erreur->getMessage(), 'uq_professeurs_matricule') => ['matricule', __('Ce matricule est déjà utilisé dans l\'école.')],
                // Le message contient aussi la requête SQL : on cherche le NOM de l'index.
                str_contains($erreur->getMessage(), 'uq_utilisateurs_ecole_email_actif') => ['email', __('Cet e-mail est déjà celui d\'une autre personne de l\'école.')],
                str_contains($erreur->getMessage(), 'uq_utilisateurs_ecole_telephone_actif') => ['telephone', __('Ce téléphone est déjà celui d\'une autre personne de l\'école.')],
                default => ['telephone', __('Cette personne fait déjà partie des enseignants.')],
            };

            throw ValidationException::withMessages([$champ => $message]);
        }
    }
}
