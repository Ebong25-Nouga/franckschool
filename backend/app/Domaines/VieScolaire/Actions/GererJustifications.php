<?php

namespace App\Domaines\VieScolaire\Actions;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Eleves\Actions\GererPhotoEleve;
use App\Domaines\Eleves\Modeles\Tuteur;
use App\Domaines\Notifications\Actions\PrevenirEcole;
use App\Domaines\VieScolaire\Modeles\AbsenceRetard;
use App\Domaines\VieScolaire\Modeles\JustificationAbsence;
use App\Socle\Fichiers\RangementFichiers;
use finfo;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use RuntimeException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;
use Throwable;

/**
 * Justifications d'absence (audit § 4.16, B40).
 *
 * Exemple : Mme NGONO envoie « Maladie » + certificat.pdf pour l'absence de
 * Marie lundi ; l'absence passe « en attente ». La secrétaire accepte :
 * l'absence devient « justifiée ». Si elle refuse, elle dit pourquoi et
 * l'absence redevient « non justifiée » ; le parent peut en renvoyer une.
 */
class GererJustifications
{
    public function __construct(private PrevenirEcole $prevenir) {}

    public const CATEGORIE = 'justificatifs';

    /** Une photo de certificat n'a pas besoin de plus : au-delà, refus (image piégée). */
    public const PIXELS_MAX = 25_000_000;

    public const LIBELLES_MOTIF = [
        'maladie' => 'Maladie', 'rendez_vous_medical' => 'Rendez-vous médical',
        'raison_familiale' => 'Raison familiale', 'transport' => 'Problème de transport', 'autre' => 'Autre',
    ];

    /**
     * Le parent (compte) de l'élève absent, avec l'accès à l'espace parent.
     * Sinon 404 : on ne dit pas qu'une absence existe à quelqu'un d'autre.
     */
    public function tuteurDe(AbsenceRetard $absence, Utilisateur $parent): Tuteur
    {
        $tuteur = $absence->inscription->eleve->tuteurs()
            ->where('tuteurs.utilisateur_id', $parent->id)
            ->wherePivot('acces_espace_parent', true)->first();

        return $tuteur ?? throw new NotFoundHttpException;
    }

    /** Type réel du fichier, lu dans son contenu : jpg, png, webp ou pdf ; sinon null. */
    public static function extensionReelle(UploadedFile $fichier): ?string
    {
        $chemin = $fichier->getRealPath();

        if ($chemin === false) {
            return null;
        }

        $type = (new finfo(FILEINFO_MIME_TYPE))->file($chemin);

        if ($type === 'application/pdf') {
            return str_starts_with((string) file_get_contents($chemin, false, null, 0, 5), '%PDF-') ? 'pdf' : null;
        }

        if (! in_array($type, ['image/jpeg', 'image/png', 'image/webp'], true)) {
            return null;
        }

        $taille = @getimagesize($chemin);

        if ($taille === false || $taille[0] * $taille[1] > self::PIXELS_MAX) {
            return null;
        }

        return GererPhotoEleve::extensionReelle($fichier);
    }

    public function envoyer(AbsenceRetard $absence, Utilisateur $parent, string $motif, ?string $message, ?UploadedFile $piece): JustificationAbsence
    {
        $tuteur = $this->tuteurDe($absence, $parent);
        $this->verifierAnnee($absence);
        // Contrôle rapide avant d'écrire le fichier ; refait sous verrou ensuite.
        $this->verifierAJustifier($absence);

        $chemin = $piece === null ? null : $this->ecrirePiece($absence->etablissement_id, $piece);

        try {
            return DB::transaction(function () use ($absence, $tuteur, $motif, $message, $piece, $chemin) {
                $absence = AbsenceRetard::whereKey($absence->id)->lockForUpdate()->firstOrFail();
                $this->verifierAJustifier($absence);

                $justification = new JustificationAbsence([
                    'absence_id' => $absence->id, 'tuteur_id' => $tuteur->id, 'motif' => $motif, 'message' => $message,
                ]);
                $justification->piece_jointe_chemin = $chemin;
                $justification->piece_jointe_nom = $piece === null ? null : self::nomPropre($piece);
                $justification->piece_jointe_taille = $piece?->getSize();
                $justification->save();

                $absence->statut = 'en_attente';
                $absence->save();
                $this->prevenir->justificationRecue($justification, $absence);

                return $justification;
            });
        } catch (Throwable $erreur) {
            if ($chemin !== null) {
                Storage::disk(RangementFichiers::DISQUE_PRIVE)->delete($chemin);
            }

            throw $erreur;
        }
    }

    public function accepter(JustificationAbsence $justification, Utilisateur $auteur): JustificationAbsence
    {
        return $this->traiter($justification, $auteur, function (JustificationAbsence $j, AbsenceRetard $absence) use ($auteur) {
            $j->statut = 'acceptee';
            $absence->statut = 'justifiee';
            $absence->motif = trim(self::LIBELLES_MOTIF[$j->motif].($j->message ? ' : '.$j->message : ''));
            $absence->traite_par = $auteur->id;
        });
    }

    public function refuser(JustificationAbsence $justification, string $motifRefus, Utilisateur $auteur): JustificationAbsence
    {
        return $this->traiter($justification, $auteur, function (JustificationAbsence $j, AbsenceRetard $absence) use ($motifRefus, $auteur) {
            $j->statut = 'refusee';
            $j->motif_refus = $motifRefus;
            $absence->statut = 'non_justifiee';
            $absence->traite_par = $auteur->id;
        });
    }

    /** @param  callable(JustificationAbsence, AbsenceRetard): void  $decision */
    private function traiter(JustificationAbsence $justification, Utilisateur $auteur, callable $decision): JustificationAbsence
    {
        return DB::transaction(function () use ($justification, $auteur, $decision) {
            $j = JustificationAbsence::whereKey($justification->id)->lockForUpdate()->firstOrFail();

            if ($j->statut !== 'en_attente') {
                throw new ConflictHttpException(__('Cette justification a déjà reçu une réponse.'));
            }

            $absence = AbsenceRetard::withTrashed()->whereKey($j->absence_id)->lockForUpdate()->firstOrFail();
            $this->verifierAnnee($absence);
            $decision($j, $absence);
            $j->traitee_par = $auteur->id;
            $j->traitee_le = now();
            $j->save();
            $absence->save();
            $this->prevenir->justificationTraitee($j, $absence);

            return $j;
        });
    }

    private function verifierAJustifier(AbsenceRetard $absence): void
    {
        if ($absence->statut === 'justifiee') {
            throw new ConflictHttpException(__('Cette absence est déjà justifiée.'));
        }

        if ($absence->statut === 'en_attente') {
            throw new ConflictHttpException(__('Une justification attend déjà la réponse de l\'école.'));
        }
    }

    private function verifierAnnee(AbsenceRetard $absence): void
    {
        $annee = $absence->inscription->classe->annee;

        if (! $annee->estModifiable()) {
            throw new ConflictHttpException(__('L\'année :libelle est archivée : ses absences ne changent plus.', ['libelle' => $annee->libelle]));
        }
    }

    private function ecrirePiece(int $etablissementId, UploadedFile $piece): string
    {
        return self::rangerPiece($etablissementId, $piece, self::CATEGORIE);
    }

    /**
     * Range une photo (réencodée, sans données cachées) ou un PDF dans le dossier
     * privé de l'école. Sert aussi aux factures des dépenses (catégorie « depenses »).
     */
    public static function rangerPiece(int $etablissementId, UploadedFile $piece, string $categorie): string
    {
        $extension = self::extensionReelle($piece)
            ?? throw new RuntimeException('Le justificatif doit être une image ou un PDF.');
        $contenu = $extension === 'pdf'
            ? (string) file_get_contents((string) $piece->getRealPath())
            : GererPhotoEleve::reencoder($piece, $extension);
        $chemin = RangementFichiers::nouveauChemin($etablissementId, $categorie, $extension);

        if (! Storage::disk(RangementFichiers::DISQUE_PRIVE)->put($chemin, $contenu)) {
            throw new RuntimeException("Le justificatif n'a pas pu être enregistré.");
        }

        return $chemin;
    }

    /** « certificat médical.pdf » : sans chemin ni caractère de contrôle, 150 caractères au plus. */
    public static function nomPropre(UploadedFile $piece): string
    {
        $nom = preg_replace('/[\x00-\x1F\x7F\/\\\\]+/u', '', basename($piece->getClientOriginalName())) ?? '';

        return mb_substr($nom !== '' ? $nom : 'justificatif', 0, 150);
    }
}
