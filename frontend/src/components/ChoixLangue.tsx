import { useAuth } from '../auth';
import { api, MODE_API } from '../lib/api';
import { choisirLangue, t, useLangue, type Langue } from '../lib/langue';
import { cn } from '../lib/utils';

const LANGUES: { code: Langue; nom: string }[] = [
  { code: 'fr', nom: 'Français' },
  { code: 'en', nom: 'Anglais' },
];

/**
 * Bouton « FR | EN » (lot 10), en haut de chaque page.
 * Connecté en mode serveur : le choix est aussi gardé dans le compte.
 */
export default function ChoixLangue({ sombre = false, className }: { sombre?: boolean; className?: string }) {
  const actuelle = useLangue();
  const { session } = useAuth();

  const choisir = (l: Langue) => {
    if (l === actuelle) return;
    choisirLangue(l);
    // Pas grave si l'envoi échoue : l'appareil garde le choix ; le compte sera mis à jour au prochain clic.
    if (MODE_API && session) void api('/compte/langue', 'PUT', { langue: l }).catch(() => undefined);
  };

  return (
    <div
      role="group"
      aria-label={t('Langue : français ou anglais')}
      className={cn('flex shrink-0 items-center rounded-[10px] p-0.5 text-xs font-bold', sombre ? 'bg-white/10' : 'bg-papier-2', className)}
    >
      {LANGUES.map(({ code, nom }) => (
        <button
          key={code}
          type="button"
          lang={code}
          aria-pressed={actuelle === code}
          aria-label={t(nom)}
          onClick={() => choisir(code)}
          className={cn(
            'min-h-9 min-w-9 cursor-pointer rounded-lg px-2 transition-colors',
            actuelle === code
              ? sombre
                ? 'bg-white text-brand-950'
                : 'bg-white text-encre shadow-feuille'
              : sombre
                ? 'text-white/75 hover:text-white'
                : 'text-encre-doux hover:text-encre',
          )}
        >
          {code.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
