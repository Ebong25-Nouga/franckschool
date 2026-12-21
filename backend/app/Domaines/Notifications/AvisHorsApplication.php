<?php

namespace App\Domaines\Notifications;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Domaines\Notifications\Actions\Notifier;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;
use NotificationChannels\WebPush\WebPushChannel;
use NotificationChannels\WebPush\WebPushMessage;

/**
 * Le même message que la cloche, envoyé hors de l'application (décision 089) :
 * e-mail et/ou notification sur le téléphone, selon les choix de la personne.
 * En arrière-plan (file d'attente) : 3 essais, à 1 puis 5 minutes d'écart.
 */
class AvisHorsApplication extends Notification implements ShouldQueue
{
    use Queueable;

    public int $tries = 3;

    /** @var list<int> */
    public array $backoff = [60, 300];

    public function __construct(
        public string $categorie,
        public string $titre,
        public string $texte,
        public ?string $lien,
        public string $ecole,
    ) {
        $this->afterCommit();
    }

    /** @return list<string> */
    public function via(Utilisateur $utilisateur): array
    {
        $choix = Notifier::preferences($utilisateur)[$this->categorie] ?? ['email' => false, 'push' => false];
        $canaux = [];
        if ($choix['email'] && $utilisateur->email) {
            $canaux[] = 'mail';
        }
        if ($choix['push'] && $utilisateur->pushSubscriptions()->exists()) {
            $canaux[] = WebPushChannel::class;
        }

        return $canaux;
    }

    public function toMail(Utilisateur $utilisateur): MailMessage
    {
        $message = (new MailMessage)
            ->subject("{$this->ecole} : {$this->titre}")
            ->greeting(__('Bonjour :prenom,', ['prenom' => $utilisateur->prenom]))
            ->line($this->texte);
        if ($this->lien !== null) {
            $message->line(__('Pour voir le détail :').' '.rtrim((string) config('app.frontend_url'), '/').$this->lien);
        }

        return $message->salutation(__(':ecole — FRANCK SCHOOL', ['ecole' => $this->ecole]));
    }

    public function toWebPush(Utilisateur $utilisateur, mixed $notification): WebPushMessage
    {
        return (new WebPushMessage)
            ->title($this->titre)
            ->body($this->texte)
            ->icon('/logo.svg')
            ->data(['lien' => $this->lien])
            ->options(['TTL' => 86400]);
    }
}
