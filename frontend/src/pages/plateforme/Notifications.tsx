import { localeDates } from '../../lib/langue';
import clsx from 'clsx';
import { Archive, ArchiveRestore, ArrowRight, BellOff, CheckCheck, ChevronRight, Inbox, MailOpen, Mail, RefreshCw, ServerCrash, Settings2, ShieldAlert, SlidersHorizontal, Sparkles, Wallet, X, type LucideIcon } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Drawer, EmptyState, Feuille, IconButton, PageHeader, Panel, Segmented, useToast } from '../../components/kit';
import { maintenant } from '../../lib/horloge';
import { noterJournal } from '../../lib/journal';
import { CANAUX, CATEGORIES, MOI, PRIORITES, ecrireNotifications, estLue, lireNotifications, type CategorieNotif, type Notif, type Priorite } from '../../lib/notifications';
import { t } from '@/lib/langue';

/**
 * Notifications globales (cahier Super Admin, section 22 ; maquette validée le 03/12).
 * Classées par jour, filtrées par catégorie, statut et priorité ; chacune mène à l'action à faire
 * et se ferme d'elle-même quand l'action est faite ailleurs. Jamais supprimées : lues, puis archivées.
 */

// eslint-disable-next-line react-refresh/only-export-components
export const ICONES: Record<CategorieNotif, { icon: LucideIcon; teinte: string }> = {
  financier: { icon: Wallet, teinte: 'bg-valide-50 text-valide-700' },
  securite: { icon: ShieldAlert, teinte: 'bg-stylo-50 text-stylo-700' },
  technique: { icon: ServerCrash, teinte: 'bg-papier-2 text-encre' },
  ia: { icon: Sparkles, teinte: 'bg-[#F1EAFE] text-[#6B3FC9]' },
  commercial: { icon: Inbox, teinte: 'bg-brand-50 text-brand-700' },
  systeme: { icon: RefreshCw, teinte: 'bg-orange-50 text-orange' },
};
const TEINTE_PRIO: Record<Priorite, string> = {
  critique: 'bg-stylo text-white',
  haute: 'bg-orange-50 text-orange',
  normale: 'bg-brand-50 text-brand-800',
  info: 'bg-papier-2 text-encre-doux',
};

export function PastillePriorite({ p }: { p: Priorite }) {
  return <span className={clsx('inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11.5px] font-bold leading-[18px]', TEINTE_PRIO[p])}>{t(PRIORITES[p].label)}</span>;
}
export function IconeCategorie({ c, petite }: { c: CategorieNotif; petite?: boolean }) {
  const I = ICONES[c];
  return (
    <span className={clsx('grid shrink-0 place-items-center rounded-xl', I.teinte, petite ? 'size-9' : 'size-10')} aria-hidden>
      <I.icon className={petite ? 'size-4' : 'size-[18px]'} />
    </span>
  );
}

const heure = (iso: string) => new Date(iso).toLocaleTimeString(localeDates(), { hour: '2-digit', minute: '2-digit' });
const jjmm = (iso: string) => new Date(iso).toLocaleDateString(localeDates(), { day: '2-digit', month: '2-digit' });
function cleJour(iso: string) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}
function ecartJours(iso: string) {
  const a = new Date(iso);
  a.setHours(0, 0, 0, 0);
  const b = maintenant();
  b.setHours(0, 0, 0, 0);
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}
function libelleJour(iso: string) {
  const e = ecartJours(iso);
  const nom = new Date(iso).toLocaleDateString(localeDates(), { weekday: 'long', day: 'numeric', month: 'long' });
  return e === 0 ? `Aujourd’hui · ${nom}` : e === 1 ? `Hier · ${nom}` : nom.charAt(0).toUpperCase() + nom.slice(1);
}
/** « 08:47 » aujourd'hui, « hier 17:15 », sinon « 01/12 · 16:41 ». */
// eslint-disable-next-line react-refresh/only-export-components
export function quandCourt(iso: string) {
  const e = ecartJours(iso);
  return e === 0 ? heure(iso) : e === 1 ? `hier ${heure(iso)}` : `${jjmm(iso)} · ${heure(iso)}`;
}
const minuscule = (t?: string) => (t ? t.charAt(0).toLowerCase() + t.slice(1) : '');
const dateHeure = (iso: string) => `${jjmm(iso)} ${heure(iso)}`;

type Statut = 'non_lues' | 'toutes' | 'archivees';

export default function Notifications() {
  const toast = useToast();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [liste, setListe] = useState<Notif[]>(lireNotifications);
  const [cat, setCat] = useState<'toutes' | CategorieNotif>('toutes');
  const [statut, setStatut] = useState<Statut>('non_lues');
  const [prio, setPrio] = useState<'toutes' | Priorite>('toutes');
  const [ecole, setEcole] = useState('toutes');
  const [feuille, setFeuille] = useState(false);
  const ficheId = params.get('id');
  const fiche = liste.find((n) => n.id === ficheId) ?? null;

  // Relit le stockage quand une autre partie de l'application change les notifications (cloche, paiements…)
  useEffect(() => {
    const f = () => setListe(lireNotifications());
    window.addEventListener('fs:compteurs', f);
    return () => window.removeEventListener('fs:compteurs', f);
  }, []);

  const enregistrer = (l: Notif[]) => {
    setListe(l);
    ecrireNotifications(l);
  };
  const maj = (id: string, f: (n: Notif) => Notif) => enregistrer(liste.map((n) => (n.id === id ? f(n) : n)));
  const lire = (n: Notif): Notif => (estLue(n) ? n : { ...n, lectures: [...n.lectures, { par: MOI, quand: maintenant().toISOString() }], historique: [...n.historique, { quand: maintenant().toISOString(), texte: 'Lue par vous' }] });

  const ouvrir = (n: Notif) => {
    if (!estLue(n)) maj(n.id, lire);
    setParams((p) => {
      p.set('id', n.id);
      return p;
    });
  };
  const fermerFiche = () =>
    setParams((p) => {
      p.delete('id');
      return p;
    });
  // Ouverte depuis la cloche : la marquer lue
  useEffect(() => {
    if (fiche && !estLue(fiche)) maj(fiche.id, lire);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ficheId]);

  const actives = liste.filter((n) => !n.archiveeLe);
  const nonLues = actives.filter((n) => !estLue(n));
  const toutLire = () => {
    if (!nonLues.length) return toast(t('Tout est déjà lu.'));
    enregistrer(liste.map((n) => (n.archiveeLe ? n : lire(n))));
    toast(nonLues.length > 1 ? t('{length} notifications marquées comme lues.', { length: nonLues.length }) : t('1 notification marquée comme lue.'));
  };
  const basculerLu = (n: Notif) => {
    if (estLue(n)) {
      maj(n.id, (x) => ({ ...x, lectures: x.lectures.filter((l) => l.par !== MOI), historique: [...x.historique, { quand: maintenant().toISOString(), texte: 'Marquée non lue' }] }));
      fermerFiche();
      toast(t('Marquée comme non lue.'));
    } else maj(n.id, lire);
  };
  const basculerArchive = (n: Notif) => {
    const quand = maintenant().toISOString();
    if (n.archiveeLe) {
      maj(n.id, (x) => ({ ...x, archiveeLe: undefined, historique: [...x.historique, { quand, texte: 'Sortie des archives' }] }));
      toast(t('Notification sortie des archives.'));
    } else {
      maj(n.id, (x) => ({ ...lire(x), archiveeLe: quand, historique: [...lire(x).historique, { quand, texte: 'Archivée par vous' }] }));
      noterJournal({ ecole: n.ecole, categorie: 'parametre', action: 'Notification archivée', detail: `${n.id} · ${n.titre}` });
      fermerFiche();
      toast(t('Notification archivée. Retrouvez-la dans « Archivées ».'));
    }
  };

  // Filtres
  const base = liste.filter((n) => (statut === 'archivees' ? !!n.archiveeLe : !n.archiveeLe && (statut === 'toutes' || !estLue(n))));
  const parCat = (c: CategorieNotif) => base.filter((n) => n.categorie === c).length;
  const visibles = base.filter((n) => (cat === 'toutes' || n.categorie === cat) && (prio === 'toutes' || n.priorite === prio) && (ecole === 'toutes' || n.ecole === ecole));
  const ecoles = useMemo(() => [...new Set(liste.map((n) => n.ecole))].sort((a, b) => a.localeCompare(b)), [liste]);
  const groupes = useMemo(() => {
    const g: { cle: string; libelle: string; items: Notif[] }[] = [];
    for (const n of visibles) {
      const k = cleJour(n.creeLe);
      const dernier = g[g.length - 1];
      if (dernier?.cle === k) dernier.items.push(n);
      else g.push({ cle: k, libelle: libelleJour(n.creeLe), items: [n] });
    }
    // Dans une même journée : le plus grave d'abord, puis le plus récent
    for (const x of g) x.items.sort((a, b) => PRIORITES[a.priorite].rang - PRIORITES[b.priorite].rang || b.creeLe.localeCompare(a.creeLe));
    return g;
  }, [visibles]);
  const filtresActifs = (prio !== 'toutes' ? 1 : 0) + (ecole !== 'toutes' ? 1 : 0) + (statut !== 'non_lues' ? 1 : 0);
  const effacer = () => {
    setPrio('toutes');
    setEcole('toutes');
    setStatut('non_lues');
    setCat('toutes');
  };

  // Envois externes des 7 derniers jours
  const depuis = maintenant().getTime() - 7 * 86400000;
  const envois = liste.flatMap((n) => n.envois.map((e) => ({ ...e, n }))).filter((e) => e.canal !== 'application' && new Date(e.quand).getTime() >= depuis);
  const echecs = envois.filter((e) => e.statut === 'echoue');
  const critiques = nonLues.filter((n) => n.priorite === 'critique').length;

  const libStatut = { non_lues: 'Non lues', toutes: 'Toutes', archivees: 'Archivées' };

  return (
    <div>
      <PageHeader
        title={t('Notifications')}
        lead={
          <>
            <span className="sm:hidden">{nonLues.length ? t('{length} non lue{v2}{v3}', { length: nonLues.length, v2: nonLues.length > 1 ? 's' : '', v3: critiques ? t(' · {n} critique{v2}', { n: critiques, v2: critiques > 1 ? 's' : '' }) : '' }) : t('Tout est lu')}</span>
            <span className="hidden sm:inline">{t('Ce qui demande votre attention sur la plateforme : écoles, paiements, sécurité, technique et IA.')}</span>
          </>
        }
        actions={
          <div className="hidden flex-wrap gap-2 sm:flex">
            <Link to="/plateforme/parametres?rubrique=notifications" className="inline-flex min-h-11 items-center gap-2 rounded-[10px] bg-white px-4 text-sm font-semibold text-encre ring-1 ring-inset ring-papier-ligne hover:bg-brand-50/40 hover:ring-brand-300">
              <Settings2 className="size-4" aria-hidden /> {t('Préférences d’envoi')}
            </Link>
            <Button icon={CheckCheck} onClick={toutLire}>{t('Tout marquer comme lu')}</Button>
          </div>
        }
      />

      {echecs.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl bg-stylo-50 px-4 py-3 text-sm text-stylo-700 ring-1 ring-inset ring-stylo/20 xl:hidden">
          <BellOff className="size-4 shrink-0" aria-hidden />
          <span className="min-w-0 flex-1">
            <b>{echecs.length} {t('envoi')}{echecs.length > 1 ? 's' : ''} {t('non parti')}{echecs.length > 1 ? 's' : ''}</b> : {minuscule(echecs[0].erreur)}.
          </span>
          <Link to="/plateforme/parametres?rubrique=integrations" className="font-semibold underline underline-offset-2">{t('Voir l’intégration')}</Link>
        </div>
      )}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <Panel className="min-w-0 overflow-hidden">
          {/* Catégories : défilent horizontalement sur petit écran */}
          <div className="border-b border-papier-ligne/70 px-4 pb-3 pt-4 sm:px-5">
            <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0 [scrollbar-width:none]" role="group" aria-label={t('Catégories')}>
              <Puce active={cat === 'toutes'} onClick={() => setCat('toutes')} label={t('Toutes')} n={base.length} />
              {(Object.keys(CATEGORIES) as CategorieNotif[]).map((c) => {
                const I = ICONES[c].icon;
                return <Puce key={c} active={cat === c} onClick={() => setCat(c)} label={t(CATEGORIES[c].label)} n={parCat(c)} icon={I} />;
              })}
            </div>
            <div className="mt-3 hidden flex-wrap items-center gap-2 sm:flex">
              <Segmented<Statut> label={t('Statut')} value={statut} onChange={setStatut} options={[{ value: 'non_lues', label: 'Non lues', count: nonLues.length }, { value: 'toutes', label: 'Toutes' }, { value: 'archivees', label: 'Archivées' }]} />
              <div className="ml-auto flex min-w-0 flex-1 flex-wrap justify-end gap-2">
                <select aria-label={t('Priorité')} value={prio} onChange={(e) => setPrio(e.target.value as typeof prio)} className="field-input h-10 min-h-0 w-auto min-w-0 max-w-[180px] flex-1 py-0 text-[13.5px]">
                  <option value="toutes">{t('Toutes priorités')}</option>
                  {(Object.keys(PRIORITES) as Priorite[]).map((p) => <option key={p} value={p}>{t(PRIORITES[p].label)}</option>)}
                </select>
                <select aria-label={t('École')} value={ecole} onChange={(e) => setEcole(e.target.value)} className="field-input h-10 min-h-0 w-auto min-w-0 max-w-[230px] flex-1 py-0 text-[13.5px]">
                  <option value="toutes">{t('Toutes les écoles')}</option>
                  {ecoles.map((e) => <option key={e} value={e}>{t(e)}</option>)}
                </select>
              </div>
            </div>
            <div className="mt-3 flex gap-2 sm:hidden">
              <Button variant="secondary" size="sm" icon={SlidersHorizontal} className="flex-1" onClick={() => setFeuille(true)}>
                {t('Filtres ·')} {t(libStatut[statut])}{filtresActifs > 1 ? ` +${filtresActifs - (statut !== 'non_lues' ? 1 : 0)}` : ''}
              </Button>
              <Button variant="secondary" size="sm" icon={CheckCheck} onClick={toutLire}>{t('Tout lire')}</Button>
            </div>
          </div>

          {visibles.length === 0 ? (
            <EmptyState
              icon={statut === 'archivees' ? Archive : CheckCheck}
              title={statut === 'non_lues' && cat === 'toutes' && prio === 'toutes' && ecole === 'toutes' ? t('Tout est lu') : t('Aucune notification')}
              text={statut === 'non_lues' ? 'Rien de nouveau ici. Les notifications lues restent dans « Toutes ».' : 'Aucune notification ne correspond à ces filtres.'}
              action={filtresActifs || cat !== 'toutes' ? <Button variant="secondary" size="sm" onClick={effacer}>{t('Effacer les filtres')}</Button> : statut === 'non_lues' ? <Button variant="secondary" size="sm" onClick={() => setStatut('toutes')}>{t('Voir toutes')}</Button> : undefined}
            />
          ) : (
            groupes.map((g) => (
              <section key={g.cle} aria-label={t(g.libelle)}>
                <h2 className="bg-papier/50 px-4 pb-1.5 pt-3.5 text-[11.5px] font-bold uppercase tracking-[0.06em] text-encre-pale sm:px-5">{t(g.libelle)}</h2>
                <ul className="divide-y divide-papier-ligne/70 border-t border-papier-ligne/70">
                  {g.items.map((n) => <Ligne key={n.id} n={n} onOuvrir={() => ouvrir(n)} onAction={() => n.action && navigate(n.action.lien)} />)}
                </ul>
              </section>
            ))
          )}
        </Panel>

        <aside className="hidden space-y-4 xl:block" aria-label={t('Résumé')}>
          <Panel className="p-5">
            <h2 className="text-[15px] font-semibold">{t('À traiter en priorité')}</h2>
            <p className="mt-0.5 text-[12.5px] text-encre-doux">{t('Non lues, de la plus grave à la moins grave')}</p>
            <ul className="mt-3 divide-y divide-papier-ligne/70">
              {(Object.keys(PRIORITES) as Priorite[]).map((p) => (
                <li key={p}>
                  <button onClick={() => { setStatut('non_lues'); setPrio(prio === p ? 'toutes' : p); }} className={clsx('flex w-full cursor-pointer items-center justify-between rounded-lg px-1.5 py-2 text-sm hover:bg-papier', prio === p && 'bg-brand-50/60')}>
                    <PastillePriorite p={p} />
                    <b className="chiffres">{nonLues.filter((n) => n.priorite === p).length}</b>
                  </button>
                </li>
              ))}
            </ul>
          </Panel>
          <Panel className="p-5">
            <h2 className="text-[15px] font-semibold">{t('Envois externes')}</h2>
            <p className="mt-0.5 text-[12.5px] text-encre-doux">{t('7 derniers jours')}</p>
            <dl className="mt-3 divide-y divide-papier-ligne/70 text-sm">
              <div className="flex justify-between py-2"><dt>{t('E-mails envoyés')}</dt><dd className="font-bold chiffres">{envois.filter((e) => e.canal === 'email' && e.statut === 'envoye').length}</dd></div>
              <div className="flex justify-between py-2"><dt>{t('SMS envoyés')}</dt><dd className="font-bold chiffres">{envois.filter((e) => e.canal === 'sms' && e.statut === 'envoye').length}</dd></div>
              <div className={clsx('flex justify-between py-2', echecs.length && 'text-stylo-700')}><dt>{t('Échecs d’envoi')}</dt><dd className="font-bold chiffres">{echecs.length}</dd></div>
            </dl>
            {echecs.length > 0 && (
              <p className="mt-2 text-[12.5px] leading-snug text-encre-doux">
                {t('Le SMS de')} {heure(echecs[0].quand)} {t('n’est pas parti :')} {minuscule(echecs[0].erreur)}.{' '}
                <Link to="/plateforme/parametres?rubrique=integrations" className="font-semibold text-brand-700 underline underline-offset-2">{t('Voir l’intégration')}</Link>
              </p>
            )}
          </Panel>
          <Link to="/plateforme/parametres?rubrique=notifications" className="flex items-center gap-2 rounded-xl px-2 py-1 text-[13px] font-semibold text-brand-700 hover:underline">
            <Settings2 className="size-4" aria-hidden /> {t('Choisir qui reçoit quoi, et par où')}
          </Link>
        </aside>
      </div>

      {feuille && (
        <Feuille
          titre={t('Filtres')}
          onClose={() => setFeuille(false)}
          pied={
            <div className="flex gap-2">
              <Button variant="secondary" className="flex-1" onClick={effacer}>{t('Effacer')}</Button>
              <Button className="flex-[2]" onClick={() => setFeuille(false)}>{t('Voir')} {visibles.length} {t('notification')}{visibles.length > 1 ? 's' : ''}</Button>
            </div>
          }
        >
          <div className="space-y-5 px-4 pb-4 pt-2">
            <fieldset>
              <legend className="field-label">{t('Statut')}</legend>
              <div className="flex flex-wrap gap-2">
                {(Object.keys(libStatut) as Statut[]).map((s) => <Puce key={s} active={statut === s} onClick={() => setStatut(s)} label={t(libStatut[s])} />)}
              </div>
            </fieldset>
            <fieldset>
              <legend className="field-label">{t('Priorité')}</legend>
              <div className="flex flex-wrap gap-2">
                <Puce active={prio === 'toutes'} onClick={() => setPrio('toutes')} label={t('Toutes')} />
                {(Object.keys(PRIORITES) as Priorite[]).map((p) => <Puce key={p} active={prio === p} onClick={() => setPrio(p)} label={t(PRIORITES[p].label)} />)}
              </div>
            </fieldset>
            <label className="block">
              <span className="field-label">{t('École')}</span>
              <select value={ecole} onChange={(e) => setEcole(e.target.value)} className="field-input">
                <option value="toutes">{t('Toutes les écoles')}</option>
                {ecoles.map((e) => <option key={e} value={e}>{t(e)}</option>)}
              </select>
            </label>
          </div>
        </Feuille>
      )}

      {fiche && <Fiche n={fiche} onClose={fermerFiche} onLu={() => basculerLu(fiche)} onArchive={() => basculerArchive(fiche)} onAction={() => fiche.action && navigate(fiche.action.lien)} />}
    </div>
  );
}

function Puce({ active, onClick, label, n, icon: I }: { active: boolean; onClick: () => void; label: string; n?: number; icon?: LucideIcon }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={clsx(
        'inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 text-[13px] font-semibold transition-colors',
        active ? 'bg-encre text-white' : 'bg-white text-encre-doux ring-1 ring-inset ring-papier-ligne hover:text-encre hover:ring-brand-300',
      )}
    >
      {I && <I className="size-3.5" aria-hidden />}
      {t(label)}
      {n !== undefined && n > 0 && <span className={clsx('text-[11.5px] chiffres', active ? 'text-white/75' : 'text-encre-pale')}>{n}</span>}
    </button>
  );
}

function Canaux({ n }: { n: Notif }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      {n.envois.map((e) => (
        <span key={e.canal} title={e.statut === 'echoue' ? t('{v1} non envoyé : {erreur}', { v1: CANAUX[e.canal], erreur: String(e.erreur) }) : t('{v1} envoyé', { v1: CANAUX[e.canal] })} className={clsx('rounded-md px-1.5 text-[11px] font-medium leading-[18px]', e.statut === 'echoue' ? 'bg-stylo-50 text-stylo-700 line-through decoration-1' : 'bg-papier-2 text-encre-doux')}>
          {t(CANAUX[e.canal])}
        </span>
      ))}
    </span>
  );
}

function Ligne({ n, onOuvrir, onAction }: { n: Notif; onOuvrir: () => void; onAction: () => void }) {
  const nl = !estLue(n);
  return (
    <li className={clsx('relative flex items-start gap-3 px-4 py-3.5 transition-colors hover:bg-papier/70 sm:px-5', nl && 'bg-brand-50/35')}>
      {nl && <span className="absolute left-1.5 top-[30px] size-[7px] rounded-full bg-brand-600 sm:left-2" aria-hidden />}
      <button type="button" onClick={onOuvrir} className="flex min-w-0 flex-1 cursor-pointer items-start gap-3 text-left" aria-label={t('{v1}{titre}, {ecole}, priorité {label}', { v1: nl ? 'Non lue. ' : '', titre: n.titre, ecole: n.ecole, label: PRIORITES[n.priorite].label })}>
        <IconeCategorie c={n.categorie} />
        <span className="min-w-0 flex-1">
          <span className="flex items-start justify-between gap-2">
            <span className={clsx('text-[14.5px] leading-snug text-encre', nl ? 'font-bold' : 'font-semibold')}>{t(n.titre)}</span>
            <span className="sm:hidden"><PastillePriorite p={n.priorite} /></span>
          </span>
          <span className="mt-0.5 line-clamp-2 text-[13.5px] leading-snug text-encre-doux sm:line-clamp-none">{t(n.message)}</span>
          <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-encre-pale">
            <span className="max-w-full truncate">{t(n.ecole)}</span>
            <span aria-hidden>·</span>
            <span className="whitespace-nowrap">{quandCourt(n.creeLe)}</span>
            <span className="hidden sm:inline-flex"><Canaux n={n} /></span>
            {n.traitee && <span className="font-semibold text-valide-700">✓ {t(n.traitee.resultat)}</span>}
          </span>
        </span>
      </button>
      <div className="hidden shrink-0 flex-col items-end gap-2 sm:flex">
        <PastillePriorite p={n.priorite} />
        {n.action && !n.traitee && !n.archiveeLe && (
          <Button variant="secondary" size="sm" iconRight={ArrowRight} onClick={onAction}>
            {t(n.action.label)}
          </Button>
        )}
      </div>
      <ChevronRight className="mt-3 size-4 shrink-0 text-encre-pale sm:hidden" aria-hidden />
    </li>
  );
}

function Fiche({ n, onClose, onLu, onArchive, onAction }: { n: Notif; onClose: () => void; onLu: () => void; onArchive: () => void; onAction: () => void }) {
  const lue = estLue(n);
  const ico = ICONES[n.categorie];
  return (
    <Drawer onClose={onClose} label={t(n.titre)}>
      <header className="flex items-start justify-between gap-3 border-b border-papier-ligne/70 px-5 py-4 sm:px-6">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <PastillePriorite p={n.priorite} />
            <span className={clsx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-bold leading-[18px]', ico.teinte)}>
              <ico.icon className="size-3" aria-hidden /> {t(CATEGORIES[n.categorie].label)}
            </span>
            {n.archiveeLe && <span className="rounded-full bg-papier-2 px-2 py-0.5 text-[11.5px] font-bold leading-[18px] text-encre-doux">{t('Archivée')}</span>}
          </div>
          <h2 className="mt-2 text-[20px] font-bold leading-tight tracking-[-0.02em]">{t(n.titre)}</h2>
          <p className="mt-1 text-[13px] text-encre-doux">{t(libelleJour(n.creeLe).split(' · ')[0])} {t('à')} {heure(n.creeLe)} · {t(n.id)}</p>
        </div>
        <IconButton icon={X} label={t('Fermer')} onClick={onClose} />
      </header>

      <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5 text-sm sm:px-6">
        <div>
          <p className="text-[12.5px] font-semibold text-encre-doux">{t(n.ecole)}</p>
          <p className="mt-1 text-[14.5px] leading-relaxed text-encre">{t(n.message)}</p>
        </div>

        {n.sujet && (
          <section>
            <h3 className="mb-2 text-[13.5px] font-bold">{t('Concerne')}</h3>
            <div className="flex items-center gap-3 rounded-xl px-3 py-2.5 ring-1 ring-inset ring-papier-ligne">
              <IconeCategorie c={n.categorie} petite />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{t(n.sujet.libelle)}</span>
                {n.sujet.detail && <span className="block truncate text-[12.5px] text-encre-doux">{n.traitee ? t(n.traitee.resultat) : t(n.sujet.detail)}</span>}
              </span>
              {n.action && (
                <Link to={n.action.lien} className="hidden shrink-0 items-center gap-1 rounded-lg px-2 py-1.5 text-[13px] font-semibold text-brand-700 hover:bg-brand-50 sm:inline-flex">
                  {t('Ouvrir')} <ArrowRight className="size-3.5" aria-hidden />
                </Link>
              )}
            </div>
          </section>
        )}

        <section>
          <h3 className="mb-2 text-[13.5px] font-bold">{t('Envoyée à')}</h3>
          <dl className="space-y-1.5">
            {n.envois.map((e) => (
              <div key={e.canal} className="grid grid-cols-[88px_1fr] gap-2">
                <dt className="text-encre-doux">{e.canal === 'application' ? t('Application') : t(CANAUX[e.canal])}</dt>
                <dd className={clsx('min-w-0 font-semibold', e.statut === 'echoue' ? 'text-stylo-700' : e.canal === 'application' ? 'text-encre' : 'text-valide-700')}>
                  {e.canal === 'application' ? t(e.destinataire) : e.statut === 'echoue' ? t('✕ {erreur} · {tentatives} essais', { erreur: String(e.erreur), tentatives: e.tentatives }) : `✓ ${e.destinataire} · ${heure(e.quand)}`}
                  {e.statut === 'echoue' && (
                    <Link to="/plateforme/parametres?rubrique=integrations" className="mt-0.5 block text-[12.5px] font-semibold text-brand-700 underline underline-offset-2">{t('Recharger le crédit SMS')}</Link>
                  )}
                </dd>
              </div>
            ))}
            {!n.envois.some((e) => e.canal === 'sms') && (
              <div className="grid grid-cols-[88px_1fr] gap-2"><dt className="text-encre-doux">{t('SMS')}</dt><dd className="text-encre-pale">{t('Non prévu pour cette catégorie et cette priorité')}</dd></div>
            )}
          </dl>
        </section>

        <section>
          <h3 className="mb-2 text-[13.5px] font-bold">{t('Historique')}</h3>
          <ol className="space-y-1.5">
            {n.historique.map((h, i) => (
              <li key={i} className="grid grid-cols-[88px_1fr] gap-2">
                <span className="text-encre-pale chiffres">{dateHeure(h.quand)}</span>
                <span>{t(h.texte)}</span>
              </li>
            ))}
          </ol>
        </section>

        {n.traitee ? (
          <p className="rounded-xl bg-valide-50 px-3.5 py-3 text-[13.5px] text-valide-700">
            <b>{t('Fermée :')}</b> {n.traitee.resultat.toLowerCase()} {n.traitee.par === MOI ? t('par vous') : t('par {par}', { par: n.traitee.par })} {t('le')} {dateHeure(n.traitee.quand)}.
          </p>
        ) : n.action ? (
          <p className="rounded-xl bg-brand-50 px-3.5 py-3 text-[13.5px] text-encre">{t('Elle se fermera d’elle-même quand l’action sera faite (')}{n.action.label.toLowerCase()}).</p>
        ) : null}
      </div>

      <footer className="flex flex-wrap gap-2 border-t border-papier-ligne/70 px-5 py-3.5 sm:px-6">
        <Button variant="secondary" icon={lue ? Mail : MailOpen} onClick={onLu} aria-label={lue ? t('Marquer non lue') : t('Marquer lue')} className="max-sm:w-11 max-sm:px-0"><span className="hidden sm:inline">{lue ? t('Marquer non lue') : t('Marquer lue')}</span></Button>
        <Button variant="secondary" icon={n.archiveeLe ? ArchiveRestore : Archive} onClick={onArchive} aria-label={n.archiveeLe ? t('Désarchiver') : t('Archiver')} className="max-sm:w-11 max-sm:px-0"><span className="hidden sm:inline">{n.archiveeLe ? t('Désarchiver') : t('Archiver')}</span></Button>
        {n.action && !n.traitee && (
          <Button iconRight={ArrowRight} onClick={onAction} className="min-w-0 flex-1 sm:ml-auto sm:flex-none">
            <span className="truncate">{t(n.action.label)}</span>
          </Button>
        )}
      </footer>
    </Drawer>
  );
}
