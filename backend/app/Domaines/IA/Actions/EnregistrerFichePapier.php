<?php

namespace App\Domaines\IA\Actions;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Eleves\Actions\InscrireEleve;
use App\Domaines\IA\Modeles\IaDemande;
use App\Domaines\Journal\Journaliser;
use App\Domaines\Structure\Modeles\AnneeScolaire;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

/**
 * La secrétaire a relu la fiche et confirmé : ses lignes (pas celles de
 * l'IA) sont inscrites avec les règles normales. Tout ou rien, une seule
 * fois par fiche, et le journal garde sa signature.
 */
final class EnregistrerFichePapier
{
    public function __construct(private InscrireEleve $inscrire, private Journaliser $journal) {}

    /** @param  list<array{classe_id: int, eleve: array<string, mixed>}>  $lignes */
    public function executer(int $demandeId, array $lignes, Utilisateur $auteur): int
    {
        $this->refuserDoublons($lignes);

        return DB::transaction(function () use ($demandeId, $lignes, $auteur) {
            $demande = IaDemande::where('genre', 'fiche')->where('statut', 'reussie')
                ->where('utilisateur_id', $auteur->id)->lockForUpdate()->findOrFail($demandeId);

            if ($demande->validee_le !== null) {
                throw new ConflictHttpException(__('Cette fiche est déjà enregistrée : aucun élève n\'a été ajouté une deuxième fois.'));
            }

            $annee = AnneeScolaire::where('statut', 'active')->firstOrFail();
            $noms = [];
            foreach ($lignes as $i => $ligne) {
                $noms[] = $this->inscrire($ligne, $i, $annee->id, $auteur);
            }

            $demande->update(['validee_le' => now(), 'eleves_enregistres' => count($noms)]);
            $this->journal->ecrire($auteur, 'creation', 'Assistant IA', 'ia_demande', $demande->id,
                count($noms).' élève(s) inscrit(s) depuis une fiche papier, relue et validée par '.$auteur->nomComplet(), ['eleves' => $noms]);

            return count($noms);
            // 3 essais : une inscription faite au même instant peut bloquer la nôtre un court moment.
        }, 3);
    }

    /** @param  list<array{classe_id: int, eleve: array<string, mixed>}>  $lignes */
    private function refuserDoublons(array $lignes): void
    {
        $vus = [];
        foreach ($lignes as $i => ['eleve' => $e]) {
            $cle = Str::slug($e['nom'].' '.$e['prenom']).'|'.$e['date_naissance'];
            if (isset($vus[$cle])) {
                throw ValidationException::withMessages(["lignes.{$i}" => __('Cet élève est écrit deux fois sur la fiche. Décochez une des deux lignes.')]);
            }
            $vus[$cle] = true;
        }
    }

    /** @param  array{classe_id: int, eleve: array<string, mixed>}  $ligne */
    private function inscrire(array $ligne, int $i, int $anneeId, Utilisateur $auteur): string
    {
        try {
            [$inscription] = $this->inscrire->executer(['annee_scolaire_id' => $anneeId, 'classe_id' => $ligne['classe_id'], 'eleve' => $ligne['eleve']], $auteur);
        } catch (ValidationException $e) {
            throw ValidationException::withMessages(collect($e->errors())->mapWithKeys(fn (array $m, string $champ) => ["lignes.{$i}.{$champ}" => $m])->all());
        } catch (ConflictHttpException $e) {
            throw ValidationException::withMessages(["lignes.{$i}" => $e->getMessage()]);
        }

        return $inscription->eleve->nomComplet().' ('.$inscription->classe->nom.')';
    }
}
