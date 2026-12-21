<?php

namespace App\Domaines\Bulletins\Actions;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Bulletins\Modeles\ModeleBulletin;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Socle\Ecole\EcoleCourante;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\ConflictHttpException;

/**
 * « Valider » (décision 081) : ce bulletin devient celui de SON école.
 * L'ancien bulletin validé de cette école passe à « remplace » (gardé).
 * Les autres écoles ne changent pas.
 */
final class ValiderBulletin
{
    public function __construct(private readonly EcoleCourante $ecole) {}

    public function valider(ModeleBulletin $modele, Utilisateur $par): ModeleBulletin
    {
        return $this->ecole->dans($modele->etablissement_id, fn () => DB::transaction(function () use ($modele, $par) {
            // Verrou sur l'école : deux « Valider » en même temps passent l'un après l'autre.
            Etablissement::query()->whereKey($modele->etablissement_id)->lockForUpdate()->first();
            $modele = ModeleBulletin::query()->findOrFail($modele->id);

            if ($modele->statut !== ModeleBulletin::A_VALIDER) {
                throw new ConflictHttpException(match ($modele->statut) {
                    ModeleBulletin::LECTURE_INCOMPLETE => 'Le serveur n\'a pas trouvé le nom et le tableau des matières sur ce bulletin : importez un fichier plus net.',
                    ModeleBulletin::VALIDE => 'Ce bulletin est déjà validé.',
                    default => 'Cette ancienne version ne peut plus être validée : importez le bulletin à nouveau.',
                });
            }

            $plusRecente = ModeleBulletin::query()->where('statut', ModeleBulletin::VALIDE)->where('version', '>', $modele->version)->exists();
            if ($plusRecente) {
                throw new ConflictHttpException(__('Une version plus récente de ce bulletin est déjà validée : importez le bulletin à nouveau.'));
            }

            ModeleBulletin::query()
                ->where('statut', ModeleBulletin::VALIDE)
                ->get()
                ->each(fn (ModeleBulletin $ancien) => $ancien->forceFill(['statut' => ModeleBulletin::REMPLACE])->save());

            $modele->forceFill([
                'statut' => ModeleBulletin::VALIDE,
                'valide_par' => $par->id,
                'valide_at' => now(),
            ])->save();

            return $modele;
        }));
    }
}
