<?php

namespace App\Domaines\Plateforme\Actions;

use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Domaines\Notifications\Actions\Notifier;
use App\Domaines\Plateforme\Echeances;
use App\Domaines\Plateforme\Modeles\Abonnement;
use App\Domaines\Plateforme\Modeles\HistoriqueAbonnement;
use App\Domaines\Plateforme\Tarifs;
use App\Socle\Ecole\EcoleCourante;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * Chaque nuit, pour une école (décision 094) :
 *  - avant la fin : un rappel aux administrateurs à chaque seuil (15, 7, 1 jour…), une seule fois par seuil ;
 *  - après la fin, pendant les jours en plus (12 ou 6 mois) : « Abonnement à payer », tout marche ;
 *  - après les jours en plus : abonnement « expire », école bloquée. Rien n'est supprimé.
 * Relancer le même jour ne change rien.
 */
final class VerifierEcheances
{
    public function __construct(private EcoleCourante $ecole, private Notifier $notifier) {}

    /** @return string|null ce qui a été fait : 'rappel', 'grace', 'expire' ou null */
    public function executer(int $etablissementId, ?CarbonImmutable $jour = null): ?string
    {
        $jour ??= Echeances::aujourdhui();
        $reglages = Tarifs::reglages();

        return $this->ecole->dans($etablissementId, fn () => DB::transaction(function () use ($etablissementId, $jour, $reglages) {
            $ecole = Etablissement::lockForUpdate()->find($etablissementId);
            $courant = Echeances::courant($etablissementId);
            if ($ecole === null || $courant === null || ! in_array($courant->statut, ['essai', 'actif', 'grace'], true)) {
                return null;
            }
            $abonnement = Abonnement::with('plan:id,nom')->lockForUpdate()->find($courant->id);
            $jours = Echeances::joursAvantFin($abonnement, $jour);

            if ($jours >= 0) {
                return $this->rappeler($abonnement, $jours, $reglages);
            }

            $finAcces = Echeances::finAcces($abonnement, $reglages);
            if ($jour->lessThanOrEqualTo($finAcces)) {
                return $abonnement->statut === 'grace' ? null : $this->passerEnGrace($abonnement, $finAcces);
            }

            return $this->bloquer($ecole, $abonnement);
        }));
    }

    /** @param  array<string, mixed>  $reglages */
    private function rappeler(Abonnement $abonnement, int $jours, array $reglages): ?string
    {
        // Le seuil atteint le plus proche : à 5 jours de la fin avec [15, 7, 1], c'est 7.
        $seuils = array_filter(Echeances::rappels($abonnement->duree_mois, $reglages), fn (int $s) => $s >= $jours);
        if ($seuils === []) {
            return null;
        }
        $seuil = min($seuils);
        if ($abonnement->dernier_rappel_jours !== null && $seuil >= $abonnement->dernier_rappel_jours) {
            return null;
        }

        $abonnement->update(['dernier_rappel_jours' => $seuil]);
        $v = [
            'jours' => $jours,
            'date' => Echeances::fin($abonnement)->format('d/m/Y'),
            'formule' => $abonnement->plan->nom,
            'en_plus' => Echeances::joursEnPlus($abonnement->duree_mois, $reglages),
        ];
        $quand = fn () => match ($jours) {
            0 => __("aujourd'hui"),
            1 => __('demain'),
            default => __('dans :jours jours', $v),
        };
        $this->historique($abonnement, $abonnement->statut, 'rappel', 'Rappel : fin '.match ($jours) {
            0 => 'aujourd\'hui', 1 => 'demain', default => "dans {$jours} jours",
        });

        $this->prevenir($abonnement, 'abonnement_rappel',
            fn () => __("Fin de l'abonnement :quand", ['quand' => $quand()]),
            fn () => ($abonnement->est_essai ? __("L'essai gratuit se termine le :date.", $v) : __("L'abonnement :formule se termine le :date.", $v))
                .' '.($v['en_plus'] > 0 ? __('Après cette date, vous aurez encore :en_plus jours pour payer.', $v)
                    : __("Après cette date, l'accès sera bloqué jusqu'au paiement.")));

        return 'rappel';
    }

    private function passerEnGrace(Abonnement $abonnement, CarbonImmutable $finAcces): string
    {
        $ancien = $abonnement->statut;
        $abonnement->update(['statut' => 'grace']);
        $this->historique($abonnement, $ancien, 'grace', 'Abonnement à payer : tout marche jusqu\'au '.$finAcces->format('d/m/Y'));
        $v = ['fin' => Echeances::fin($abonnement)->format('d/m/Y'), 'acces' => $finAcces->format('d/m/Y')];
        $this->prevenir($abonnement, 'abonnement_a_payer', fn () => __('Abonnement à payer'),
            fn () => __("L'abonnement est terminé depuis le :fin. Tout marche encore jusqu'au :acces ; ensuite, l'accès sera bloqué.", $v));

        return 'grace';
    }

    private function bloquer(Etablissement $ecole, Abonnement $abonnement): string
    {
        $ancien = $abonnement->statut;
        $abonnement->update(['statut' => 'expire']);
        // Une école suspendue par la plateforme le reste : seule une école active passe en « expire ».
        if ($ecole->statut === 'actif') {
            $ecole->update(['statut' => 'expire']);
        }
        $this->historique($abonnement, $ancien, 'expire', 'Abonnement terminé : accès bloqué, rien n\'est supprimé');
        $this->prevenir($abonnement, 'abonnement_expire', fn () => __('Accès bloqué : abonnement terminé'),
            fn () => __("L'abonnement est terminé. L'accès à l'école est bloqué jusqu'au paiement. Rien n'est supprimé."));

        return 'expire';
    }

    private function historique(Abonnement $abonnement, string $ancien, string $nouveau, string $motif): void
    {
        HistoriqueAbonnement::create([
            'etablissement_id' => $abonnement->etablissement_id,
            'abonnement_id' => $abonnement->id,
            'ancien_plan_id' => $abonnement->plan_id,
            'nouveau_plan_id' => $abonnement->plan_id,
            'ancien_statut' => $ancien,
            'nouveau_statut' => $nouveau,
            'motif' => $motif,
            'effectue_par' => null,
        ]);
    }

    private function prevenir(Abonnement $abonnement, string $type, \Closure $titre, \Closure $texte): void
    {
        $this->notifier->envoyer($this->notifier->administrateurs(), $type, 'paiements', $titre, $texte, '/direction', $abonnement);
    }
}
