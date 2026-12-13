<?php

/*
 * Commandes et tâches planifiées du projet (sauvegardes, rappels
 * d'abonnement…), ajoutées avec leurs lots.
 */

use Illuminate\Support\Facades\Schedule;

// Fin des dates de saisie des notes (décision 083) : 0 aux élèves sans note, relevés envoyés.
// Sur le serveur : une tâche cron « php artisan schedule:run » chaque minute.
Schedule::command('notes:fermer-saisie')->dailyAt('00:05')->timezone('Africa/Douala')->withoutOverlapping(10);
