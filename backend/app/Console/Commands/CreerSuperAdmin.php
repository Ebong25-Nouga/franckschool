<?php

namespace App\Console\Commands;

use App\Domaines\Acces\Modeles\Utilisateur;
use App\Http\Controllers\Compte\ConnexionPlateformeController;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Validator;
use Illuminate\Support\Str;
use Illuminate\Validation\Rules\Password;

/**
 * Crée le compte de l'administration centrale, une seule fois, à la mise en
 * ligne (lot 9a, décision 101). Le mot de passe est tapé caché, deux fois ; la
 * base ne garde que son empreinte. Affiche ensuite les 10 codes de secours,
 * une seule fois. Guide : docs/mise-en-ligne/creer-compte-proprietaire.md
 */
class CreerSuperAdmin extends Command
{
    protected $signature = 'franckschool:creer-super-admin';

    protected $description = 'Crée le compte de l\'administration centrale (une seule fois)';

    private const ESSAIS = 3;

    private const NOMBRE_CODES = 10;

    public function handle(): int
    {
        $this->newLine();
        $this->line(' FRANCK SCHOOL — Création du compte de l\'administration centrale');
        $this->newLine();

        if (Utilisateur::withTrashed()->where('est_super_admin', true)->exists()) {
            $this->error(' Un compte existe déjà. Rien n\'a été fait.');

            return self::FAILURE;
        }

        $email = $this->demanderEmail();
        if ($email === null) {
            return self::FAILURE;
        }

        $motDePasse = $this->demanderMotDePasse();
        if ($motDePasse === null) {
            return self::FAILURE;
        }

        $codes = $this->codesDeSecours();
        $compte = Utilisateur::make([
            'nom' => 'Propriétaire',
            'prenom' => '',
            'email' => $email,
            'password' => $motDePasse,
            'statut' => 'actif',
        ]);
        $compte->forceFill([
            'est_super_admin' => true,
            'email_verified_at' => now(),
            'two_factor_recovery_codes' => json_encode(array_map(
                fn (string $code) => Hash::make(str_replace('-', '', $code)),
                $codes,
            )),
        ])->save();

        $this->newLine();
        $this->info(' Compte créé.');
        $this->newLine();
        $this->line(' Vos '.self::NOMBRE_CODES.' codes de secours (chacun sert une seule fois) :');
        foreach (array_chunk($codes, 5) as $ligne) {
            $this->line('   '.implode('   ', $ligne));
        }
        $this->newLine();
        $this->warn(' Notez-les sur papier et gardez-les chez vous. Ils ne seront plus jamais affichés.');
        $this->newLine();

        $adresse = ConnexionPlateformeController::adresseAdmin();
        if ($adresse === null) {
            $this->warn(' L\'adresse secrète n\'est pas encore réglée : ajoutez FRANCKSCHOOL_ADRESSE_ADMIN dans le fichier .env (voir le guide).');
        } else {
            $this->line(' Votre adresse de connexion : '.rtrim((string) config('app.frontend_url'), '/').'/'.$adresse);
        }

        return self::SUCCESS;
    }

    private function demanderEmail(): ?string
    {
        for ($i = 1; $i <= self::ESSAIS; $i++) {
            $email = Str::lower(trim((string) $this->ask('E-mail')));
            $validation = Validator::make(
                ['email' => $email],
                // La fin « .cm », « .com »… est exigée : sans elle, l'e-mail de vérification n'arriverait jamais.
                ['email' => ['required', 'string', 'email:rfc', 'regex:/@[^@\s]+\.[a-z]{2,}$/', 'max:150', 'unique:utilisateurs,email']],
                [
                    'email.required' => 'Tapez votre e-mail.',
                    'email.email' => 'Cet e-mail n\'est pas bien écrit (exemple : nom@exemple.cm).',
                    'email.regex' => 'Cet e-mail n\'est pas bien écrit (exemple : nom@exemple.cm).',
                    'email.max' => 'Cet e-mail est trop long.',
                    'email.unique' => 'Cet e-mail est déjà utilisé par un autre compte.',
                ],
            );
            if ($validation->fails()) {
                $this->error(' '.$validation->errors()->first('email'));

                continue;
            }
            // Une faute de frappe ici et l'e-mail « Est-ce bien vous ? » n'arriverait jamais.
            if (Str::lower(trim((string) $this->ask('Retapez l\'e-mail'))) !== $email) {
                $this->error(' Les deux e-mails ne sont pas pareils. Recommencez.');

                continue;
            }

            return $email;
        }

        return $this->tropDEssais();
    }

    private function demanderMotDePasse(): ?string
    {
        $this->line(' Mot de passe : au moins 12 caractères, avec des lettres, des chiffres et un caractère spécial.');
        $this->line(' Rien ne s\'affiche pendant que vous tapez : c\'est normal.');

        for ($i = 1; $i <= self::ESSAIS; $i++) {
            $motDePasse = (string) $this->secret('Mot de passe');
            $validation = Validator::make(
                ['mot_de_passe' => $motDePasse],
                ['mot_de_passe' => ['required', 'string', 'max:200', Password::min(12)->letters()->numbers()->symbols()]],
            );
            if ($validation->fails()) {
                $this->error(' Mot de passe trop faible : au moins 12 caractères, avec des lettres, des chiffres et un caractère spécial.');

                continue;
            }
            if ((string) $this->secret('Retapez le mot de passe') !== $motDePasse) {
                $this->error(' Les deux mots de passe ne sont pas pareils. Recommencez.');

                continue;
            }

            return $motDePasse;
        }

        return $this->tropDEssais();
    }

    private function tropDEssais(): null
    {
        $this->error(' Trop d\'essais. Rien n\'a été fait : relancez la commande.');

        return null;
    }

    /** @return list<string> 10 codes « 4827-1935 » différents, tirés au hasard */
    private function codesDeSecours(): array
    {
        $codes = [];
        while (count($codes) < self::NOMBRE_CODES) {
            $codes[sprintf('%04d-%04d', random_int(0, 9999), random_int(0, 9999))] = true;
        }

        return array_keys($codes);
    }
}
