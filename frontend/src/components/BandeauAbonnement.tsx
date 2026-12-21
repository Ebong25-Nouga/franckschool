import { localeDates } from '../lib/langue';
import { AlertTriangle, CalendarClock } from 'lucide-react';
import { Link } from 'react-router-dom';
import { MODE_API } from '@/lib/api';
import { cn } from '@/lib/utils';
import { t } from '@/lib/langue';

/** État de l'abonnement envoyé par le serveur avec le profil de la direction (décision 094). */
export interface EtatAbonnement {
  statut: string;
  est_essai: boolean;
  date_fin: string;
  fin_acces: string;
  jours_avant_fin: number;
  alerte: boolean;
}

const date = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(localeDates(), { day: 'numeric', month: 'long', year: 'numeric' });

/**
 * Bandeau de la direction : « Fin de l'abonnement dans 7 jours » avant la fin,
 * « Abonnement à payer » pendant les jours en plus. Ne bloque rien.
 */
export function BandeauAbonnement({ etat }: { etat?: EtatAbonnement | null }) {
  if (!etat?.alerte) return null;
  const aPayer = etat.statut === 'grace';
  const j = etat.jours_avant_fin;
  const quand = j === 0 ? 'aujourd’hui' : j === 1 ? 'demain' : `dans ${j} jours`;
  const Icone = aPayer ? AlertTriangle : CalendarClock;
  return (
    <div role="status" className={cn('mb-6 flex items-start gap-3 rounded-2xl border px-4 py-3.5 text-[14px]', aPayer ? 'border-stylo/30 bg-stylo-50 text-stylo-700' : 'border-orange-200 bg-orange-50 text-orange-800')}>
      <Icone className="mt-0.5 size-5 shrink-0" aria-hidden />
      <p>
        {aPayer ? (
          <>
            <b>{t('Abonnement à payer.')}</b> {t('Il est terminé depuis le')} {date(etat.date_fin)}{t('. Tout fonctionne encore jusqu’au')} <b>{date(etat.fin_acces)}</b> {t('; ensuite l’accès sera bloqué. Aucune donnée n’est supprimée.')}
          </>
        ) : (
          <>
            <b>{etat.est_essai ? t('Fin de l’essai gratuit') : t('Fin de l’abonnement')} {t(quand)}</b> {t('(le')} {date(etat.date_fin)}{t('). Pensez à le renouveler pour continuer sans coupure.')}
          </>
        )}
        {MODE_API && <> <Link to="/direction/abonnement" className="font-semibold underline underline-offset-2">{t('Renouveler en ligne')}</Link></>}
      </p>
    </div>
  );
}
