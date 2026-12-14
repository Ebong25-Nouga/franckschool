<?php

namespace App\Domaines\Caisse\Modeles;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Structure\Modeles\AnneeScolaire;
use App\Domaines\Structure\Modeles\Niveau;
use App\Socle\Ecole\AppartientAUneEcole;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/**
 * Le prix de l'année pour un niveau (audit § 4.5, décision 084) :
 * « 4e · 2026-2027 · 150 000 FCFA », en tranches (EcheancePaiement).
 * Fixé et changé seulement par l'administration (droit « frais.gerer »),
 * toujours par FixerFrais (journal et somme des tranches vérifiée).
 *
 * @property int $id
 * @property int $etablissement_id
 * @property int $annee_scolaire_id
 * @property int $niveau_id
 * @property string $type
 * @property string $libelle
 * @property int $montant_total
 * @property int|null $modifie_par
 * @property-read Niveau $niveau
 * @property-read Collection<int, EcheancePaiement> $echeances
 */
class FraisScolaire extends Model
{
    use AppartientAUneEcole;

    protected $table = 'frais_scolaires';

    protected $fillable = ['annee_scolaire_id', 'niveau_id', 'type', 'libelle', 'montant_total'];

    protected function casts(): array
    {
        return [
            'annee_scolaire_id' => 'integer',
            'niveau_id' => 'integer',
            'montant_total' => 'integer',
            'modifie_par' => 'integer',
        ];
    }

    /** @return HasMany<EcheancePaiement, $this> */
    public function echeances(): HasMany
    {
        return $this->hasMany(EcheancePaiement::class)->orderBy('numero_tranche');
    }

    /** @return BelongsTo<Niveau, $this> */
    public function niveau(): BelongsTo
    {
        return $this->belongsTo(Niveau::class);
    }

    /** @return BelongsTo<AnneeScolaire, $this> */
    public function annee(): BelongsTo
    {
        return $this->belongsTo(AnneeScolaire::class, 'annee_scolaire_id');
    }

    /** @return BelongsTo<Utilisateur, $this> */
    public function auteur(): BelongsTo
    {
        return $this->belongsTo(Utilisateur::class, 'modifie_par')->withTrashed();
    }

    /** @return list<array{numero: int, libelle: string, montant: int, date_limite: string}> */
    public function tranches(): array
    {
        return $this->echeances->map(fn (EcheancePaiement $e) => [
            'numero' => $e->numero_tranche, 'libelle' => $e->libelle,
            'montant' => $e->montant, 'date_limite' => $e->date_limite->toDateString(),
        ])->values()->all();
    }
}
