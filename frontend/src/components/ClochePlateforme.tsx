import clsx from 'clsx';
import { Bell, CheckCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { maintenant } from '../lib/horloge';
import { MOI, PRIORITES, ecrireNotifications, estLue, lireNotifications } from '../lib/notifications';
import { IconeCategorie, PastillePriorite, quandCourt } from '../pages/plateforme/Notifications';
import { MODE_API } from '../lib/api';
import { useServeur } from '../lib/serveur';
import type { TableauApi } from '../pages/plateforme/PlateformeServeur';
import { t } from '@/lib/langue';

/** Mode serveur : la cloche compte ce qui attend une action (demandes, paiements, remboursements, échéances). */
function ClocheATraiter() {
  const { donnees, recharger } = useServeur<TableauApi>('/plateforme/tableau');
  // Relu à chaque changement de page : après avoir traité un paiement, la pastille baisse.
  const { pathname } = useLocation();
  useEffect(() => recharger(), [pathname, recharger]);
  const n = donnees ? Object.values(donnees.a_traiter).reduce((a, b) => a + b, 0) : 0;
  return (
    <Link to="/plateforme/notifications" aria-label={donnees ? t('Notifications, {n} à traiter', { n }) : t('Notifications')} className="relative grid size-10 place-items-center rounded-[10px] text-encre-doux transition-colors hover:bg-papier-2 hover:text-encre">
      <Bell className="size-5" aria-hidden />
      {n > 0 && <span className="absolute right-1 top-1 grid min-w-[18px] place-items-center rounded-full bg-stylo px-1 text-[10px] font-bold leading-[18px] text-white ring-2 ring-white">{n}</span>}
    </Link>
  );
}

/** Cloche du Super Admin : les 5 dernières non lues, sans quitter la page en cours (maquette ②). */
export function ClochePlateforme() {
  return MODE_API ? <ClocheATraiter /> : <ClocheDemo />;
}

function ClocheDemo() {
  const [ouvert, setOuvert] = useState(false);
  const [liste, setListe] = useState(lireNotifications);
  const ref = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  // Le plus grave d'abord, puis le plus récent
  const nonLues = liste.filter((n) => !n.archiveeLe && !estLue(n)).sort((a, b) => PRIORITES[a.priorite].rang - PRIORITES[b.priorite].rang || b.creeLe.localeCompare(a.creeLe));

  useEffect(() => {
    const f = () => setListe(lireNotifications());
    window.addEventListener('fs:compteurs', f);
    return () => window.removeEventListener('fs:compteurs', f);
  }, []);
  useEffect(() => {
    if (!ouvert) return;
    setListe(lireNotifications());
    const f = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOuvert(false);
    const k = (e: KeyboardEvent) => e.key === 'Escape' && setOuvert(false);
    document.addEventListener('mousedown', f);
    document.addEventListener('keydown', k);
    return () => {
      document.removeEventListener('mousedown', f);
      document.removeEventListener('keydown', k);
    };
  }, [ouvert]);

  const toutLire = () => {
    const quand = maintenant().toISOString();
    const l = liste.map((n) => (n.archiveeLe || estLue(n) ? n : { ...n, lectures: [...n.lectures, { par: MOI, quand }], historique: [...n.historique, { quand, texte: 'Lue par vous' }] }));
    setListe(l);
    ecrireNotifications(l);
  };

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOuvert(!ouvert)}
        aria-expanded={ouvert}
        className="relative grid size-10 cursor-pointer place-items-center rounded-[10px] text-encre-doux transition-colors hover:bg-papier-2 hover:text-encre"
        aria-label={t('Notifications, {length} non lues', { length: nonLues.length })}
      >
        <Bell className="size-5" aria-hidden />
        {nonLues.length > 0 && <span className="absolute right-1 top-1 grid min-w-[18px] place-items-center rounded-full bg-stylo px-1 text-[10px] font-bold leading-[18px] text-white ring-2 ring-white">{nonLues.length}</span>}
      </button>
      {ouvert && (
        <div className="fixed inset-x-3 top-[68px] z-40 animate-pop overflow-hidden rounded-2xl bg-white shadow-leve sm:absolute sm:inset-x-auto sm:right-0 sm:top-12 sm:w-[400px]">
          <div className="flex items-center justify-between gap-3 border-b border-papier-ligne/70 px-4 py-3.5">
            <p className="flex items-center gap-2 font-display text-[17px] font-semibold">
              {t('Notifications')} {nonLues.length > 0 && <span className="rounded-full bg-stylo px-1.5 text-[11px] font-bold leading-5 text-white">{nonLues.length}</span>}
            </p>
            {nonLues.length > 0 && (
              <button onClick={toutLire} className="cursor-pointer text-[13px] font-semibold text-brand-700 hover:underline">{t('Tout marquer comme lu')}</button>
            )}
          </div>
          {nonLues.length === 0 ? (
            <div className="px-5 py-10 text-center text-sm text-encre-doux">
              <CheckCheck className="mx-auto mb-2 size-6 text-valide" aria-hidden />
              {t('Tout est lu.')}
            </div>
          ) : (
            <ul className="max-h-[min(60vh,460px)] divide-y divide-papier-ligne/70 overflow-y-auto">
              {nonLues.slice(0, 5).map((n) => (
                <li key={n.id}>
                  <button
                    onClick={() => {
                      setOuvert(false);
                      navigate(`/plateforme/notifications?id=${n.id}`);
                    }}
                    className={clsx('flex w-full cursor-pointer gap-3 px-4 py-3 text-left transition-colors hover:bg-papier')}
                  >
                    <IconeCategorie c={n.categorie} petite />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-start justify-between gap-2">
                        <span className="text-[13.5px] font-semibold leading-snug text-encre">{t(n.titre)}</span>
                        <PastillePriorite p={n.priorite} />
                      </span>
                      <span className="mt-0.5 line-clamp-2 text-[12.5px] leading-snug text-encre-doux">{t(n.message)}</span>
                      <span className="mt-1 block truncate text-[12px] text-encre-pale">{t(n.ecole)} · {quandCourt(n.creeLe)}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <Link to="/plateforme/notifications" onClick={() => setOuvert(false)} className="block border-t border-papier-ligne/70 px-4 py-3 text-center text-[13.5px] font-semibold text-brand-700 hover:bg-papier">
            {t('Voir toutes les notifications')}{nonLues.length > 5 ? ` (${nonLues.length})` : ''} →
          </Link>
        </div>
      )}
    </div>
  );
}
