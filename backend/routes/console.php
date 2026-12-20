<?php

/*
 * Commandes et tâches planifiées du projet (sauvegardes, rappels
 * d'abonnement…), ajoutées avec leurs lots.
 */

use App\Domaines\Notifications\Modeles\Notification;
use Illuminate\Support\Facades\Schedule;

// Fin des dates de saisie des notes (décision 083) : 0 aux élèves sans note, relevés envoyés.
// Sur le serveur : une tâche cron « php artisan schedule:run » chaque minute.
Schedule::command('notes:fermer-saisie')->dailyAt('00:05')->timezone('Africa/Douala')->withoutOverlapping(10);

// Cloche (décision 089) : les messages de plus de 12 mois sont effacés chaque nuit.
Schedule::command('model:prune', ['--model' => [Notification::class]])->dailyAt('01:15')->timezone('Africa/Douala')->withoutOverlapping(10);

// Abonnements (décision 094) : rappels avant la fin, jours en plus, puis blocage. Rien n'est supprimé.
Schedule::command('abonnements:echeances')->dailyAt('00:20')->timezone('Africa/Douala')->withoutOverlapping(10);

// Paiement en ligne (B70) : toutes les heures, on redemande à Nelsius les paiements restés sans réponse.
Schedule::command('paiements-en-ligne:verifier')->hourlyAt(7)->withoutOverlapping(30);
