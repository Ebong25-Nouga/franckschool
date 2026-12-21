<?php

namespace App\Domaines\Acces\Notifications;

use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/**
 * Alerte : des essais ratés sur un compte. Super Admin (lot 9a, décision 101) ou,
 * avec $ecole, personnel d'une école (lot 9b, décision 102).
 */
class AlerteEssaisRates extends Notification
{
    /** $quoi : « mot de passe » ou « code de secours » */
    public function __construct(public int $essais, public string $ip, public string $quoi = 'mot de passe', public ?string $ecole = null) {}

    /** @return list<string> */
    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        return (new MailMessage)
            ->subject(__('FRANCK SCHOOL : alerte, essais ratés sur votre compte'))
            ->greeting(__('Bonjour,'))
            ->line(match (true) {
                $this->quoi === 'code de secours' => "Un code de secours faux vient d'être tapé ({$this->essais} cette heure-ci) : quelqu'un connaît peut-être votre mot de passe.",
                $this->ecole !== null => "{$this->essais} mots de passe faux ont été tapés sur votre compte de {$this->ecole}. À la prochaine connexion, un code vous sera envoyé par e-mail en plus du mot de passe.",
                default => "{$this->essais} essais ratés sur votre compte de l'administration centrale ces 15 dernières minutes.",
            })
            ->line(__('Dernière adresse IP : :ip — :valeur', ['ip' => $this->ip, 'valeur' => now()->timezone('Africa/Douala')->format('d/m/Y à H:i')]))
            ->line($this->ecole !== null
                ? __('Si ce n\'est pas vous, rien n\'est ouvert : il faut aussi le code reçu dans votre boîte e-mail. Par prudence, changez votre mot de passe.')
                : __('Si ce n\'est pas vous, rien n\'est ouvert : il faut aussi votre boîte e-mail ou un code de secours pour entrer. Par prudence, changez votre mot de passe.'))
            ->salutation(__('FRANCK SCHOOL'));
    }
}
