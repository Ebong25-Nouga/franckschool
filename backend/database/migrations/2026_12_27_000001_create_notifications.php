<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use NotificationChannels\WebPush\PushSubscription;

/*
 * Lot 6 : notifications (décision 089). Pas de SMS pour l'instant (gratuit d'abord).
 *
 * notifications — la cloche : une ligne par personne prévenue, avec son « lu ».
 *   Exemple : « ABENA Luc était absent ce matin » pour chacun de ses parents.
 * utilisateurs.preferences_notifications — ce que chacun veut recevoir hors de
 *   l'application, par catégorie : {"paiements": {"email": true, "push": true}, …}.
 * push_subscriptions — les téléphones et navigateurs qui ont dit « oui » aux
 *   notifications (table du paquet laravel-notification-channels/webpush).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('notifications', function (Blueprint $table) {
            $table->uuid('id')->primary();
            $table->foreignId('etablissement_id')->constrained('etablissements')->restrictOnDelete();
            $table->foreignId('utilisateur_id')->constrained('utilisateurs')->restrictOnDelete();
            $table->string('type', 40);
            $table->string('categorie', 20);
            $table->string('titre', 120);
            $table->string('texte', 500);
            $table->string('lien', 255)->nullable();
            $table->string('sujet_type', 60)->nullable();
            $table->unsignedBigInteger('sujet_id')->nullable();
            $table->timestamp('lue_le')->nullable();
            $table->timestamp('archivee_le')->nullable();
            $table->timestamp('created_at')->useCurrent();

            $table->index(['etablissement_id', 'utilisateur_id', 'archivee_le', 'lue_le'], 'notifications_cloche_idx');
            $table->index(['sujet_type', 'sujet_id']);
        });
        DB::statement("ALTER TABLE notifications ADD CONSTRAINT notifications_categorie_chk CHECK (categorie IN ('absences','notes','paiements','informations'))");

        Schema::table('utilisateurs', function (Blueprint $table) {
            $table->json('preferences_notifications')->nullable();
        });

        Schema::create('push_subscriptions', function (Blueprint $table) {
            $table->id();
            $table->morphs('subscribable', 'push_subscriptions_subscribable_morph_idx');
            $table->string('endpoint', PushSubscription::ENDPOINT_MAX_LENGTH)->charset('ascii')->unique();
            $table->string('public_key')->nullable();
            $table->string('auth_token')->nullable();
            $table->string('content_encoding')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('push_subscriptions');
        Schema::table('utilisateurs', fn (Blueprint $table) => $table->dropColumn('preferences_notifications'));
        Schema::dropIfExists('notifications');
    }
};
