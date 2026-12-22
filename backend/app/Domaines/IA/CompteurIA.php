<?php

namespace App\Domaines\IA;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\IA\Modeles\IaAcces;
use App\Domaines\IA\Modeles\IaDemande;
use App\Socle\Ecole\EcoleCourante;
use App\Socle\Http\ErreurExpliquee;
use App\Socle\Temps\HeureLocale;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Throwable;

/**
 * Nombre de demandes d'une école, partagé par toutes ses secrétaires
 * (15 par jour au départ). Une demande ratée n'est jamais comptée.
 */
final class CompteurIA
{
    /** Une demande « en cours » plus vieille que cela s'est arrêtée en route : elle ne compte plus. */
    private const MINUTES_EN_COURS = 5;

    /** Ratées non comptées dans le quota, mais Google peut les facturer : pas plus de 20 par jour et par école. */
    private const ECHECS_MAX_PAR_JOUR = 20;

    public function __construct(private EcoleCourante $ecole) {}

    /** @return array{ouvert: bool, quota: int, periode: string, restantes: int} */
    public function etat(): array
    {
        $acces = IaAcces::where('etablissement_id', $this->ecole->id())->first();
        $ouvert = $acces !== null && $acces->actif && ClientGemini::configure() && ReglagesIA::active();

        return [
            'ouvert' => $ouvert,
            'quota' => $acces->quota ?? IaAcces::QUOTA_PAR_DEFAUT,
            'periode' => $acces->periode ?? 'jour',
            'restantes' => $ouvert ? max(0, $acces->quota - $this->utilisees($acces)) : 0,
        ];
    }

    /**
     * Réserve une demande, fait le travail, puis la compte ou la rend.
     *
     * @template T
     *
     * @param  callable(): array{0: ReponseGemini, 1: T}  $travail
     * @return array{0: IaDemande, 1: T}
     */
    public function compter(Utilisateur $auteur, string $genre, callable $travail): array
    {
        $demande = $this->reserver($auteur, $genre);

        try {
            [$reponse, $resultat] = $travail();
        } catch (Throwable $erreur) {
            $demande->update(['statut' => 'echouee']);

            throw $erreur;
        }

        $demande->update(['statut' => 'reussie', 'jetons_entree' => $reponse->jetonsEntree, 'jetons_sortie' => $reponse->jetonsSortie]);

        return [$demande, $resultat];
    }

    private function reserver(Utilisateur $auteur, string $genre): IaDemande
    {
        return DB::transaction(function () use ($auteur, $genre) {
            // Verrou : deux secrétaires au même instant ne dépassent pas le quota.
            $acces = IaAcces::where('etablissement_id', $this->ecole->id())->lockForUpdate()->first();

            if ($acces === null || ! $acces->actif || ! ClientGemini::configure() || ! ReglagesIA::active()) {
                throw new HttpException(403, __('L\'assistant IA n\'est pas encore disponible dans votre école.'));
            }

            if ($this->utilisees($acces) >= $acces->quota) {
                throw new ErreurExpliquee(429, $acces->periode === 'semaine'
                    ? __('Votre école a utilisé toutes ses demandes de la semaine. Le compteur repart lundi.')
                    : __('Votre école a utilisé toutes ses demandes d\'aujourd\'hui. Le compteur repart demain.'));
            }

            if (IaDemande::where('statut', 'echouee')->where('created_at', '>=', self::debut('jour'))->count() >= self::ECHECS_MAX_PAR_JOUR) {
                throw new ErreurExpliquee(429, __('L\'assistant a échoué trop de fois aujourd\'hui dans votre école. Réessayez demain ou prévenez Franck School.'));
            }

            return IaDemande::create(['utilisateur_id' => $auteur->id, 'genre' => $genre, 'statut' => 'en_cours', 'modele' => (string) config('gemini.modele')]);
        });
    }

    private function utilisees(IaAcces $acces): int
    {
        return IaDemande::where('created_at', '>=', self::debut($acces->periode))
            ->where(fn ($q) => $q->where('statut', 'reussie')
                ->orWhere(fn ($e) => $e->where('statut', 'en_cours')->where('created_at', '>=', now()->subMinutes(self::MINUTES_EN_COURS))))
            ->count();
    }

    /** Début du jour ou de la semaine (lundi), heure de Douala, en UTC. */
    public static function debut(string $periode): CarbonImmutable
    {
        $maintenant = HeureLocale::maintenant();

        return ($periode === 'semaine' ? $maintenant->startOfWeek(CarbonImmutable::MONDAY) : $maintenant->startOfDay())->utc();
    }
}
