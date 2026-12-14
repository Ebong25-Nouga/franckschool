<?php

namespace App\Domaines\Acces\Modeles;

use App\Domaines\Acces\DroitsEffectifs;
use App\Domaines\Etablissement\Modeles\Etablissement;
use App\Socle\Contacts\CastTelephone;
use App\Socle\Ecole\EcoleCourante;
use Database\Factories\UtilisateurFactory;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Laravel\Sanctum\HasApiTokens;
use LogicException;
use NotificationChannels\WebPush\HasPushSubscriptions;

/**
 * Un compte de connexion, rattaché à une seule école (etablissement_id), sauf le
 * Super Admin. Les accès (administrateur, secrétaire, professeur, parent) passent
 * par etablissement_utilisateurs, toujours dans l'école du compte.
 *
 * est_super_admin n'est jamais modifiable par un formulaire (absent de $fillable) :
 * une école ne peut pas donner les droits de la plateforme (audit § 3.2).
 *
 * @property int $id
 * @property int|null $etablissement_id
 * @property string $nom
 * @property string $prenom
 * @property string|null $email
 * @property string|null $telephone
 * @property bool $est_super_admin
 * @property string $statut
 */
class Utilisateur extends Authenticatable
{
    /** @use HasFactory<UtilisateurFactory> */
    use HasApiTokens, HasFactory, HasPushSubscriptions, Notifiable, SoftDeletes;

    protected $table = 'utilisateurs';

    protected $fillable = [
        'nom', 'prenom', 'email', 'telephone', 'password', 'statut', 'photo_chemin', 'telephone_secours',
    ];

    protected $hidden = [
        'password', 'remember_token', 'two_factor_secret', 'two_factor_recovery_codes',
    ];

    protected function casts(): array
    {
        return [
            'etablissement_id' => 'integer',
            'password' => 'hashed',
            'est_super_admin' => 'boolean',
            'email_verified_at' => 'datetime',
            'derniere_connexion_at' => 'datetime',
            'mot_de_passe_change_le' => 'datetime',
            'two_factor_secret' => 'encrypted',
            'two_factor_recovery_codes' => 'encrypted',
            'two_factor_confirmed_at' => 'datetime',
            'bloque_jusqu_au' => 'datetime',
            'preferences_notifications' => 'array',
            'telephone' => CastTelephone::class,
            'telephone_secours' => CastTelephone::class,
        ];
    }

    protected static function newFactory(): UtilisateurFactory
    {
        return UtilisateurFactory::new();
    }

    /**
     * Un compte par école (décision 066) : un nouveau compte prend l'école
     * courante ; le Super Admin n'en a aucune. L'école d'un compte ne change
     * jamais : une personne qui arrive dans une autre école y reçoit un
     * nouveau compte, et aucune école ne voit les comptes des autres.
     */
    protected static function booted(): void
    {
        static::creating(function (Utilisateur $utilisateur) {
            if ($utilisateur->est_super_admin) {
                if ($utilisateur->etablissement_id !== null) {
                    throw new LogicException('Le Super Admin n\'appartient à aucune école.');
                }

                return;
            }

            $ecoleCourante = app(EcoleCourante::class)->id();
            $utilisateur->etablissement_id ??= $ecoleCourante
                ?? throw new LogicException('Aucune école courante : impossible de créer un compte.');

            if ($ecoleCourante !== null && $utilisateur->etablissement_id !== $ecoleCourante) {
                throw new LogicException('Création refusée : ce compte appartiendrait à une autre école.');
            }
        });

        static::updating(function (Utilisateur $utilisateur) {
            if ($utilisateur->isDirty(['etablissement_id', 'est_super_admin'])) {
                throw new LogicException('L\'école d\'un compte et le rôle de Super Admin ne changent pas après la création.');
            }
        });
    }

    public function nomComplet(): string
    {
        return trim($this->prenom.' '.$this->nom);
    }

    /** @return BelongsToMany<Etablissement, $this> */
    public function etablissements(): BelongsToMany
    {
        return $this->belongsToMany(Etablissement::class, 'etablissement_utilisateurs', 'utilisateur_id', 'etablissement_id')
            ->withPivot(['type_compte', 'statut', 'date_debut', 'date_fin'])
            ->withTimestamps();
    }

    public function estActif(): bool
    {
        return $this->statut === 'actif';
    }

    /**
     * L'utilisateur a-t-il, en ce moment, un compte valide dans cette école ?
     * Mêmes règles que aLaPermission() : voir DroitsEffectifs.
     */
    public function estMembreDe(int $etablissementId): bool
    {
        return app(DroitsEffectifs::class)->estMembreDe($this, $etablissementId);
    }

    /**
     * Droits effectifs (audit § 3.2, constat R6) : permissions de ses rôles dans
     * cette école + permissions données directement, si son compte et l'école
     * sont valides. Le Super Admin a les permissions de portée « plateforme »,
     * et aucune permission d'école sans y avoir un compte. Calcul et règles :
     * DroitsEffectifs (2 requêtes par personne et par école, puis 0).
     */
    public function aLaPermission(string $code, ?int $etablissementId = null): bool
    {
        return app(DroitsEffectifs::class)->aLaPermission($this, $code, $etablissementId);
    }
}
