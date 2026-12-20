<?php

namespace App\Domaines\Acces\Notifications;

use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Notifications\Notification;

/** Alerte au Super Admin : des essais ratés sur son compte (lot 9a, décision 101). */
class AlerteEssaisRates extends Notification
{
    /** $quoi : « mot de passe » ou « code de secours » */
    public function __construct(public int $essais, public string $ip, public string $quoi = 'mot de passe') {}

    /** @return list<string> */
    public function via(object $notifiable): array
    {
        return ['mail'];
    }

    public function toMail(object $notifiable): MailMessage
    {
        return (new MailMessage)
            ->subject('FRANCK SCHOOL : alerte, essais ratés sur votre compte')
            ->greeting('Bonjour,')
            ->line($this->quoi === 'code de secours'
                ? "Un code de secours faux vient d'être tapé ({$this->essais} cette heure-ci) : quelqu'un connaît peut-être votre mot de passe."
                : "{$this->essais} essais ratés sur votre compte de l'administration centrale ces 15 dernières minutes.")
            ->line('Dernière adresse IP : '.$this->ip.' — '.now()->timezone('Africa/Douala')->format('d/m/Y à H:i'))
            ->line('Si ce n\'est pas vous, rien n\'est ouvert : il faut aussi votre boîte e-mail ou un code de secours pour entrer. Par prudence, changez votre mot de passe.')
            ->salutation('FRANCK SCHOOL');
    }
}
