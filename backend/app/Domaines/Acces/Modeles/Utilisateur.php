<?php

namespace App\Domaines\Acces\Modeles;

use App\Domaines\Etablissement\Modeles\Etablissement;
use Database\Factories\UtilisateurFactory;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Illuminate\Support\Facades\DB;
use Laravel\Sanctum\HasApiTokens;

/**
 * Un compte de connexion. Le lien avec les écoles passe par etablissement_utilisateurs.
 *
 * est_super_admin n'est jamais modifiable par un formulaire (absent de $fillable) :
 * une école ne peut pas donner les droits de la plateforme (audit § 3.2).
 *
 * @property int $id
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
    use HasApiTokens, HasFactory, Notifiable, SoftDeletes;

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
            'password' => 'hashed',
            'est_super_admin' => 'boolean',
            'email_verified_at' => 'datetime',
            'derniere_connexion_at' => 'datetime',
            'mot_de_passe_change_le' => 'datetime',
            'two_factor_secret' => 'encrypted',
            'two_factor_recovery_codes' => 'encrypted',
            'two_factor_confirmed_at' => 'datetime',
            'bloque_jusqu_au' => 'datetime',
        ];
    }

    protected static function newFactory(): UtilisateurFactory
    {
        return UtilisateurFactory::new();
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

    /** L'utilisateur a-t-il un compte actif dans cette école (n'importe quel type) ? */
    public function estMembreDe(int $etablissementId): bool
    {
        return DB::table('etablissement_utilisateurs')
            ->where('utilisateur_id', $this->id)
            ->where('etablissement_id', $etablissementId)
            ->where('statut', 'actif')
            ->exists();
    }

    /**
     * Droits effectifs (audit § 3.2) : permissions de ses rôles dans cette école
     * + permissions données directement, à condition d'avoir un compte actif dans l'école.
     * Le Super Admin a toutes les permissions de portée « plateforme », et aucune
     * permission d'école sans y avoir un compte.
     */
    public function aLaPermission(string $code, ?int $etablissementId = null): bool
    {
        if (! $this->estActif()) {
            return false;
        }

        $permission = DB::table('permissions')->where('code', $code)->first(['id', 'portee']);

        if ($permission === null) {
            return false;
        }

        if ($permission->portee === 'plateforme') {
            return $this->est_super_admin;
        }

        if ($etablissementId === null || ! $this->estMembreDe($etablissementId)) {
            return false;
        }

        $directe = DB::table('utilisateur_permissions')
            ->where('utilisateur_id', $this->id)
            ->where('etablissement_id', $etablissementId)
            ->where('permission_id', $permission->id)
            ->exists();

        if ($directe) {
            return true;
        }

        return DB::table('utilisateur_roles as ur')
            ->join('role_permissions as rp', 'rp.role_id', '=', 'ur.role_id')
            ->where('ur.utilisateur_id', $this->id)
            ->where('ur.etablissement_id', $etablissementId)
            ->where('rp.permission_id', $permission->id)
            ->exists();
    }
}
