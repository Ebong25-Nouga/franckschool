import { localeDates } from '../../lib/langue';
import clsx from 'clsx';
import { AlertOctagon, Download, ArrowRight, CalendarClock, Check, ChevronRight, Clock3, DatabaseBackup, FlaskConical, HardDrive, History, Loader2, Lock, MoreHorizontal, RotateCcw, ShieldCheck, SlidersHorizontal, Trash2, Undo2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Drawer, EmptyState, Feuille, IconButton, PageHeader, Panel, Segmented, Modal, useToast } from '../../components/kit';
import { maintenant } from '../../lib/horloge';
import { noterJournal } from '../../lib/journal';
import { MOI } from '../../lib/notifications';
import { avecValeur, ecrireParametres, lireParametres } from '../../lib/parametres';
import {
  EMPLACEMENT, PORTEES, annulable, dernierTest, restaurationEnCours, trierRestaurations, MOIS_MENSUELLES, QUOTA_MO, TYPES, appliquerConservation, besoinMo, derniereReussie, derniereTerminee, espace, expiration, lancer, liberable, lireSauvegardes, prochaine, supprimer, trierRecentes,
  type Restauration, type Sauvegarde, type TypeSauvegarde,
} from '../../lib/sauvegardes';
import { HistoriqueTelechargements, ModalTelechargement } from './TelechargementSauvegarde';
import { t } from '@/lib/langue';

/**
 * Sauvegardes (cahier Super Admin, section 24 ; maquette validée le 03/12).
 * En haut : l'état (dernière réussie, prochaine, espace hors serveur, dernier test de restauration) et,
 * seulement en cas d'échec, un bandeau avec les deux solutions. Dessous : la liste de toutes les sauvegardes.
 */

type Resultat = 'toutes' | 'reussie' | 'echouee';
type Periode = '7' | '30' | '365';
const PAR_PAGE = 10;
const COULEURS: Record<TypeSauvegarde, string> = { automatique: 'bg-brand-700', mensuelle: 'bg-[#8B5CF6]', manuelle: 'bg-brand-300' };
const TEINTES: Record<TypeSauvegarde, string> = { automatique: 'bg-papier-2 text-encre-doux', mensuelle: 'bg-[#F1EAFE] text-[#6B3FC9]', manuelle: 'bg-brand-50 text-brand-700' };
const DUREES: [number, string][] = [[7, '7 jours'], [14, '14 jours'], [30, '30 jours'], [60, '60 jours'], [90, '90 jours']];

const hm = (iso: string | Date) => new Date(iso).toLocaleTimeString(localeDates(), { hour: '2-digit', minute: '2-digit' });
const jjmm = (d: Date) => d.toLocaleDateString(localeDates(), { day: '2-digit', month: '2-digit' });
const jjmmaaaa = (d: Date) => d.toLocaleDateString(localeDates());
function ecart(iso: string) {
  const a = new Date(iso);
  a.setHours(0, 0, 0, 0);
  const b = maintenant();
  b.setHours(0, 0, 0, 0);
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}
function jour(iso: string) {
  const e = ecart(iso);
  if (e === 0) return 'Aujourd’hui';
  if (e === 1) return 'Hier';
  const d = new Date(iso);
  const j = d.toLocaleDateString(localeDates(), { weekday: 'short' }).replace('.', '');
  return `${j.charAt(0).toUpperCase()}${j.slice(1)}. ${jjmm(d)}${d.getFullYear() !== maintenant().getFullYear() ? `/${String(d.getFullYear()).slice(2)}` : ''}`;
}
function depuis(iso: string) {
  const h = Math.floor((maintenant().getTime() - new Date(iso).getTime()) / 3600000);
  return h < 1 ? 'il y a moins d’1 h' : h < 48 ? `il y a ${h} h` : `il y a ${Math.floor(h / 24)} jours`;
}
const taille = (mo?: number) => (mo === undefined ? '—' : mo >= 1024 ? `${(mo / 1024).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Go` : `${mo} Mo`);
const go = (mo: number) => (mo / 1024).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
function duree(s: Sauvegarde) {
  if (!s.fin) return '—';
  const tv = Math.round((new Date(s.fin).getTime() - new Date(s.debut).getTime()) / 1000);
  const m = Math.floor(tv / 60);
  return m ? `${m} min ${String(tv % 60).padStart(2, '0')} s` : `${tv} s`;
}
function contenu(s: Sauvegarde) {
  if (s.statut === 'en_cours') return 'Base + fichiers · en cours de copie';
  const base = `Base + ${s.fichiers} nouveaux fichiers`;
  return s.motif ? `Base + fichiers · ${s.motif.charAt(0).toLowerCase()}${s.motif.slice(1)}` : base;
}
function effacement(s: Sauvegarde) {
  if (s.effaceeLe) return `Effacée le ${jjmmaaaa(new Date(s.effaceeLe))}`;
  if (s.statut !== 'reussie') return '—';
  const x = expiration(s);
  return x ? jjmmaaaa(x) : 'Gardée jusqu’à suppression';
}

export default function Sauvegardes() {
  const toast = useToast();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const onglet = params.get('onglet') === 'restaurations' ? 'restaurations' : 'sauvegardes';
  const [etat, setEtat] = useState(lireSauvegardes);
  const [resultat, setResultat] = useState<Resultat>('toutes');
  const [type, setType] = useState<'tous' | TypeSauvegarde>('tous');
  const [periode, setPeriode] = useState<Periode>('30');
  const [nombre, setNombre] = useState(PAR_PAGE);
  const [feuille, setFeuille] = useState(false);
  const [fiche, setFiche] = useState<string | null>(() => params.get('fiche'));
  // Lien arrivé par une notification (« Télécharger ») : ouvre directement la fenêtre du lien
  const [telech, setTelech] = useState<{ id: string; lien?: string } | null>(() => {
    const f = params.get('fiche');
    const l = params.get('lien');
    return f && l ? { id: f, lien: l } : null;
  });
  useEffect(() => {
    if (!params.get('fiche') && !params.get('lien')) return;
    const p = new URLSearchParams(params);
    p.delete('fiche');
    p.delete('lien');
    setParams(p, { replace: true });
    if (telech) setFiche(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [lancement, setLancement] = useState(false);
  const [conservation, setConservation] = useState<null | { manque?: number }>(null);
  const attente = useRef<string | null>(null);

  useEffect(() => {
    const f = () => {
      const e = lireSauvegardes();
      setEtat(e);
      const id = attente.current;
      const s = id && e.liste.find((x) => x.id === id);
      if (s && s.statut !== 'en_cours') {
        attente.current = null;
        toast(s.statut === 'reussie' ? t('Sauvegarde {id} réussie : {v2}, chiffrée et copiée chez {EMPLACEMENT}.', { id: s.id, v2: taille(s.tailleMo), EMPLACEMENT }) : t('La sauvegarde {id} a échoué : {v2}.', { id: s.id, v2: String(s.erreur?.toLowerCase()) }));
      }
    };
    window.addEventListener('fs:sauvegardes', f);
    return () => window.removeEventListener('fs:sauvegardes', f);
  }, [toast]);

  const liste = etat.liste;
  const es = espace(liste);
  const besoin = besoinMo(liste);
  const enCours = liste.some((s) => s.statut === 'en_cours');
  const derniere = derniereTerminee(liste);
  const reussie = derniereReussie(liste);
  const echec = derniere?.statut === 'echouee' ? derniere : undefined;
  const heuresDepuis = reussie ? (maintenant().getTime() - new Date(reussie.debut).getTime()) / 3600000 : 999;
  const tonDerniere = heuresDepuis > 48 ? 'text-stylo' : echec || heuresDepuis > 26 ? 'text-orange' : 'text-encre';
  const proch = prochaine();
  const test = dernierTest(etat.restaurations);
  const testLe = new Date(test?.debut ?? 0);
  const prochainTest = new Date(testLe);
  prochainTest.setDate(prochainTest.getDate() + 30);
  const testEnRetard = prochainTest.getTime() < maintenant().getTime();

  const lancerAvecVerif = (o: { motif?: string; garderToujours?: boolean; relanceDe?: string }) => {
    if (enCours) return toast(t('Une sauvegarde est déjà en cours.'));
    if (es.libre < besoin) {
      setLancement(false);
      setConservation({ manque: besoin - es.libre });
      return;
    }
    const s = lancer(o);
    attente.current = s.id;
    setLancement(false);
    toast(o.relanceDe ? t('Relance lancée ({id}). Résultat dans quelques secondes.', { id: s.id }) : t('Sauvegarde {id} lancée. Résultat dans quelques secondes.', { id: s.id }));
  };

  // Filtres
  const limite = maintenant().getTime() - Number(periode) * 86400000;
  const triees = useMemo(() => trierRecentes(liste), [liste]);
  const dansPeriode = triees.filter((s) => new Date(s.debut).getTime() >= limite || s.statut === 'en_cours');
  const visibles = dansPeriode.filter((s) => (resultat === 'toutes' || s.statut === resultat) && (type === 'tous' || s.type === type));
  const nbEchouees = dansPeriode.filter((s) => s.statut === 'echouee').length;
  const affichees = visibles.slice(0, nombre);
  const libPeriode: Record<Periode, string> = { '7': '7 derniers jours', '30': '30 derniers jours', '365': '12 derniers mois' };
  const libResultat: Record<Resultat, string> = { toutes: 'Toutes', reussie: 'Réussies', echouee: 'Échouées' };
  const filtresActifs = (resultat !== 'toutes' ? 1 : 0) + (type !== 'tous' ? 1 : 0);
  const effacer = () => {
    setResultat('toutes');
    setType('tous');
    setNombre(PAR_PAGE);
  };
  const ficheS = fiche ? liste.find((s) => s.id === fiche) : undefined;
  const telechS = telech ? liste.find((s) => s.id === telech.id && s.statut === 'reussie' && !s.effaceeLe) : undefined;

  return (
    <div>
      <PageHeader
        title={t('Sauvegardes')}
        lead={
          <>
            <span className="sm:hidden">{t('Copie chiffrée chaque nuit, hors du serveur')}</span>
            <span className="hidden sm:inline">{t('Une copie chiffrée de toutes les données, chaque nuit, chez')} {t(EMPLACEMENT)} {t('(hors du serveur).')}</span>
          </>
        }
        actions={
          <div className="hidden flex-wrap gap-2 sm:flex">
            <Button variant="secondary" icon={SlidersHorizontal} onClick={() => setConservation({})}>{t('Durées de conservation')}</Button>
            <Button icon={enCours ? Loader2 : DatabaseBackup} disabled={enCours} className={clsx(enCours && '[&>svg]:animate-spin')} onClick={() => (es.libre < besoin ? setConservation({ manque: besoin - es.libre }) : setLancement(true))}>
              {enCours ? t('Sauvegarde en cours…') : t('Sauvegarder maintenant')}
            </Button>
          </div>
        }
      />
      <Button icon={enCours ? Loader2 : DatabaseBackup} disabled={enCours} size="lg" className={clsx('-mt-3 mb-4 w-full sm:hidden', enCours && '[&>svg]:animate-spin')} onClick={() => (es.libre < besoin ? setConservation({ manque: besoin - es.libre }) : setLancement(true))}>
        {enCours ? t('Sauvegarde en cours…') : t('Sauvegarder maintenant')}
      </Button>

      {echec && (
        <div role="alert" className="mb-4 flex flex-col gap-3 rounded-2xl bg-stylo-50 px-4 py-3.5 text-sm text-stylo-700 ring-1 ring-inset ring-stylo/20 md:flex-row md:items-center">
          <span className="flex min-w-0 flex-1 gap-2.5">
            <AlertOctagon className="mt-0.5 size-[18px] shrink-0" aria-hidden />
            <span>
              <b>{t('La sauvegarde')} {ecart(echec.debut) === 0 ? (new Date(echec.debut).getHours() < 6 ? t('de cette nuit') : t('de {v1}', { v1: hm(echec.debut) })) : t('du {v1}', { v1: jjmm(new Date(echec.debut)) })} {t('a échoué')}{es.libre < besoin ? t(' : l’espace de stockage est plein ({pourcent} %).', { pourcent: es.pourcent }) : '.'}</b>{' '}
              <span className="hidden sm:inline">{t('Les données saisies depuis')} {reussie ? `${jour(reussie.debut).toLowerCase()} ${hm(reussie.debut)}` : t('le début')} {t('ne sont pas encore protégées.')}</span>
            </span>
          </span>
          <span className="flex flex-col-reverse gap-2 sm:flex-row sm:flex-wrap md:shrink-0">
            {es.libre < besoin && <Button variant="secondary" size="sm" onClick={() => setConservation({ manque: besoin - es.libre })}>{t('Réduire la conservation')}</Button>}
            <Button size="sm" icon={enCours ? Loader2 : RotateCcw} disabled={enCours} className={clsx(enCours && '[&>svg]:animate-spin')} onClick={() => lancerAvecVerif({ relanceDe: echec.id })}>{enCours ? t('En cours…') : t('Relancer maintenant')}</Button>
          </span>
        </div>
      )}

      {/* L'état en 4 chiffres */}
      <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-4 xl:gap-4">
        <Panel className="min-w-0 p-3.5 sm:p-4">
          <p className="text-[12.5px] font-medium text-encre-doux sm:text-[13px]"><span className="sm:hidden">{t('Dernière réussie')}</span><span className="hidden sm:inline">{t('Dernière sauvegarde réussie')}</span></p>
          <p className={clsx('mt-1 text-[19px] font-bold leading-tight tracking-[-0.02em] sm:text-[23px]', tonDerniere)}>{reussie ? `${jour(reussie.debut)} ${ecart(reussie.debut) < 2 ? 'à ' : ''}${hm(reussie.debut)}` : t('Aucune')}</p>
          {reussie && (
            <p className="mt-1 text-[12.5px] text-encre-doux">
              {depuis(reussie.debut)}<span className="hidden sm:inline"> · {taille(reussie.tailleMo)} · <span className="font-semibold text-valide-700"><Lock className="mb-0.5 inline size-3" aria-hidden /> {t('chiffrée')}</span></span>
            </p>
          )}
        </Panel>
        <Panel className="min-w-0 p-3.5 sm:p-4">
          <p className="text-[12.5px] font-medium text-encre-doux sm:text-[13px]"><span className="sm:hidden">{t('Prochaine')}</span><span className="hidden sm:inline">{t('Prochaine sauvegarde')}</span></p>
          <p className="mt-1 text-[19px] font-bold leading-tight tracking-[-0.02em] sm:text-[23px]">
            {ecart(proch.toISOString()) === 0 || maintenant().getHours() >= 18 ? t('Cette nuit') : t('Demain')}<span className="hidden sm:inline"> {t('à')} {hm(proch)}</span>
          </p>
          <p className="mt-1 text-[12.5px] text-encre-doux"><span className="sm:hidden">{t('à')} {hm(proch)}</span><span className="hidden sm:inline">{t('Automatique · base + nouveaux fichiers')}</span></p>
        </Panel>
        <Panel className="col-span-2 min-w-0 p-3.5 sm:p-4 md:col-span-1">
          <p className="text-[12.5px] font-medium text-encre-doux sm:text-[13px]">{t('Espace de stockage (hors serveur)')}</p>
          <p className="mt-1 flex items-baseline gap-1.5">
            <b className={clsx('text-[19px] font-bold leading-tight tracking-[-0.02em] sm:text-[23px]', es.pourcent >= 95 ? 'text-stylo' : es.pourcent >= 80 ? 'text-orange' : 'text-encre')}>{go(es.total)}</b>
            <span className="text-[13px] font-semibold text-encre-doux">/ {QUOTA_MO / 1024} {t('Go gratuits ·')} {es.pourcent} %</span>
          </p>
          <div className="mt-2.5 flex h-2 overflow-hidden rounded-full bg-papier-2" role="img" aria-label={t('{pourcent} % utilisés', { pourcent: es.pourcent })}>
            {(['automatique', 'mensuelle', 'manuelle'] as TypeSauvegarde[]).map((tv) => <span key={tv} className={COULEURS[tv]} style={{ width: `${(es[tv] / QUOTA_MO) * 100}%` }} />)}
          </div>
          <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 text-[11.5px] text-encre-doux">
            {([['automatique', 'Quotidiennes'], ['mensuelle', 'Mensuelles'], ['manuelle', 'Manuelles']] as [TypeSauvegarde, string][]).map(([tv, l]) => (
              <li key={tv} className="flex items-center gap-1"><span className={clsx('size-2 rounded-sm', COULEURS[tv])} aria-hidden />{t(l)} <span className="chiffres">{go(es[tv])}</span></li>
            ))}
          </ul>
        </Panel>
        <Panel className="col-span-2 min-w-0 p-3.5 sm:p-4 md:col-span-1">
          <p className="text-[12.5px] font-medium text-encre-doux sm:text-[13px]">{t('Dernier test de restauration')}</p>
          <p className="mt-1 flex items-baseline justify-between gap-2">
            <span className="text-[19px] font-bold leading-tight tracking-[-0.02em] sm:text-[23px]">{test ? jjmmaaaa(testLe) : t('Jamais')}</span>
            {reussie && <Link to={`/plateforme/sauvegardes/restaurer?id=${reussie.id}&portee=verification`} className="shrink-0 text-[12.5px] font-semibold text-brand-700 hover:underline">{t('Tester')}</Link>}
          </p>
          <p className="mt-1 text-[12.5px] text-encre-doux">
            {test?.statut === 'echouee' ? <b className="text-stylo-700">{t('Échoué')}</b> : t('Réussi')} · {testEnRetard ? <b className="text-orange">{t('prochain en retard (')}{jjmm(prochainTest)})</b> : <>{t('prochain avant le')} <b className="text-encre">{jjmm(prochainTest)}</b></>}
          </p>
        </Panel>
      </div>

      {restaurationEnCours(etat.restaurations) && (
        <Link to={`/plateforme/sauvegardes/restauration?id=${restaurationEnCours(etat.restaurations)!.id}`} className="mb-4 flex items-center gap-3 rounded-2xl bg-encre px-4 py-3 text-sm text-white hover:bg-brand-900">
          <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden />
          <span className="min-w-0 flex-1"><b>{t('Restauration en cours')}</b> · {restaurationEnCours(etat.restaurations)!.ecole ?? t(PORTEES[restaurationEnCours(etat.restaurations)!.portee])}</span>
          <span className="shrink-0 font-semibold underline underline-offset-2">{t('Suivre')}</span>
        </Link>
      )}

      <div className="mb-3 flex gap-6 border-b border-papier-ligne" role="tablist" aria-label={t('Affichage')}>
        {(['sauvegardes', 'restaurations'] as const).map((o) => (
          <button key={o} role="tab" aria-selected={onglet === o} onClick={() => setParams((p) => { if (o === 'restaurations') p.set('onglet', o); else p.delete('onglet'); return p; })} className={clsx('-mb-px inline-flex min-h-11 cursor-pointer items-center gap-1.5 border-b-2 text-[14.5px] font-semibold', onglet === o ? 'border-brand-700 text-brand-700' : 'border-transparent text-encre-doux hover:text-encre')}>
            {o === 'sauvegardes' ? t('Sauvegardes') : t('Restaurations')}
            <span className="rounded-full bg-papier-2 px-1.5 text-[11.5px] text-encre-doux chiffres">{o === 'sauvegardes' ? liste.length : etat.restaurations.length}</span>
          </button>
        ))}
      </div>

      {onglet === 'restaurations' ? (
        <ListeRestaurations l={trierRestaurations(etat.restaurations)} sauvegardes={liste} onOuvrir={(r) => navigate(`/plateforme/sauvegardes/restauration?id=${r.id}`)} />
      ) : (
      <Panel className="min-w-0 overflow-hidden">
        <div className="hidden flex-wrap items-center gap-2 border-b border-papier-ligne/70 px-4 py-3 sm:flex sm:px-5">
          <Segmented<Resultat> label={t('Résultat')} value={resultat} onChange={(v) => { setResultat(v); setNombre(PAR_PAGE); }} options={[{ value: 'toutes', label: 'Toutes' }, { value: 'reussie', label: 'Réussies' }, { value: 'echouee', label: 'Échouées', count: nbEchouees || undefined }]} />
          <div className="hidden xl:block">
            <Segmented<'tous' | TypeSauvegarde> label={t('Type')} value={type} onChange={(v) => { setType(v); setNombre(PAR_PAGE); }} options={[{ value: 'tous', label: 'Tous types' }, { value: 'automatique', label: 'Automatiques' }, { value: 'mensuelle', label: 'Mensuelles' }, { value: 'manuelle', label: 'Manuelles' }]} />
          </div>
          <select aria-label={t('Type')} value={type} onChange={(e) => { setType(e.target.value as typeof type); setNombre(PAR_PAGE); }} className="field-input h-10 min-h-0 w-auto py-0 text-[13.5px] xl:hidden">
            <option value="tous">{t('Tous types')}</option>
            {(Object.keys(TYPES) as TypeSauvegarde[]).map((tv) => <option key={tv} value={tv}>{t(TYPES[tv])}{t('s')}</option>)}
          </select>
          <select aria-label={t('Période')} value={periode} onChange={(e) => { setPeriode(e.target.value as Periode); setNombre(PAR_PAGE); }} className="field-input ml-auto h-10 min-h-0 w-auto py-0 text-[13.5px]">
            {(Object.keys(libPeriode) as Periode[]).map((p) => <option key={p} value={p}>{t(libPeriode[p])}</option>)}
          </select>
        </div>
        <div className="flex gap-2 border-b border-papier-ligne/70 p-3 sm:hidden">
          <Button variant="secondary" size="sm" icon={SlidersHorizontal} className="min-w-0 flex-1" onClick={() => setFeuille(true)}>
            {t('Filtres ·')} {t(libResultat[resultat])}{type !== 'tous' ? ` · ${TYPES[type]}s` : ''}
          </Button>
          <Button variant="secondary" size="sm" icon={Clock3} onClick={() => setConservation({})} aria-label={t('Durées de conservation')}>{t('Durées')}</Button>
        </div>

        {visibles.length === 0 ? (
          <EmptyState icon={DatabaseBackup} title={t('Aucune sauvegarde')} text="Aucune sauvegarde ne correspond à ces filtres sur cette période." action={<Button variant="secondary" size="sm" onClick={() => { effacer(); setPeriode('365'); }}>{t('Tout afficher')}</Button>} />
        ) : (
          <>
            {/* Grand écran : tableau */}
            <div className="hidden xl:block">
              <table className="w-full text-left text-[13.5px]">
                <caption className="sr-only">{t('Liste des sauvegardes')}</caption>
                <thead className="border-b border-papier-ligne/70 bg-papier/50 text-[12px] font-semibold text-encre-doux">
                  <tr>
                    <th className="px-5 py-2.5 font-semibold">{t('Date')}</th>
                    <th className="px-3 py-2.5 font-semibold">{t('Type')}</th>
                    <th className="px-3 py-2.5 font-semibold">{t('Contenu')}</th>
                    <th className="px-3 py-2.5 text-right font-semibold">{t('Taille')}</th>
                    <th className="px-3 py-2.5 font-semibold">{t('Durée')}</th>
                    <th className="px-3 py-2.5 font-semibold">{t('Emplacement')}</th>
                    <th className="px-3 py-2.5 font-semibold">{t('Résultat')}</th>
                    <th className="px-3 py-2.5 font-semibold">{t('Effacée le')}</th>
                    <th className="px-5 py-2.5"><span className="sr-only">{t('Actions')}</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-papier-ligne/70">
                  {affichees.map((s) => {
                    const ko = s.statut === 'echouee';
                    const eff = !!s.effaceeLe;
                    return (
                      <tr key={s.id} className={clsx(ko && 'bg-stylo-50/40', eff && 'text-encre-pale')}>
                        <td className="whitespace-nowrap px-5 py-3"><b className={clsx('block', ko ? 'text-stylo-700' : eff ? 'text-encre-doux' : 'text-encre')}>{jour(s.debut)}</b><span className="text-[12.5px] text-encre-pale">{hm(s.debut)}</span></td>
                        <td className="px-3 py-3"><Type tv={s.type} securite={!!s.securite} /></td>
                        <td className="max-w-[260px] px-3 py-3">
                          <span className={clsx('block', ko && 'text-stylo-700')}>{contenu(s)}</span>
                          {(s.erreur || s.lancePar || s.note) && <span className={clsx('block text-[12.5px]', ko ? 'text-stylo-700' : 'text-encre-pale')}>{s.erreur ?? (s.note ?? t('Lancée par {lancePar}', { lancePar: String(s.lancePar) }))}</span>}
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-right font-bold chiffres">{ko ? '—' : taille(s.tailleMo)}</td>
                        <td className={clsx('whitespace-nowrap px-3 py-3 chiffres', ko && 'text-stylo-700')}>{duree(s)}</td>
                        <td className="whitespace-nowrap px-3 py-3"><Emplacement s={s} /></td>
                        <td className="px-3 py-3"><Statut s={s} /></td>
                        <td className="px-3 py-3 text-[13px]">{effacement(s)}</td>
                        <td className="px-5 py-3 text-right">
                          {ko && s.id === echec?.id ? (
                            <Button variant="secondary" size="sm" disabled={enCours} onClick={() => lancerAvecVerif({ relanceDe: s.id })}>{t('Relancer')}</Button>
                          ) : (
                            <IconButton icon={MoreHorizontal} label={t('Détails de {id}', { id: s.id })} onClick={() => setFiche(s.id)} />
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {/* Téléphone et tablette : cartes */}
            <ul className="grid gap-2.5 p-3 sm:p-4 md:grid-cols-2 xl:hidden">
              {affichees.map((s) => {
                const ko = s.statut === 'echouee';
                return (
                  <li key={s.id}>
                    <button type="button" onClick={() => setFiche(s.id)} className={clsx('flex w-full cursor-pointer flex-col gap-2 rounded-2xl p-3.5 text-left ring-1 ring-inset transition-colors', ko ? 'bg-stylo-50/60 ring-stylo/25' : 'bg-white ring-papier-ligne hover:ring-brand-300', s.effaceeLe && 'opacity-60')}>
                      <span className="flex items-start justify-between gap-2">
                        <span className="min-w-0">
                          <b className="block text-[14.5px]">{jour(s.debut)} · {hm(s.debut)}</b>
                          <span className="mt-0.5 block text-[12.5px] leading-snug text-encre-doux">{contenu(s)}</span>
                        </span>
                        <Statut s={s} />
                      </span>
                      <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[12.5px] text-encre-doux">
                        <Type tv={s.type} securite={!!s.securite} />
                        {ko ? (
                          <span className="font-medium text-stylo-700">{t('Espace insuffisant')}</span>
                        ) : s.statut === 'en_cours' ? (
                          <span>{t('Copie en cours…')}</span>
                        ) : s.effaceeLe ? (
                          <span>{t('Effacée le')} {jjmm(new Date(s.effaceeLe))}</span>
                        ) : (
                          <span className="chiffres"><b className="text-[13.5px] text-encre">{taille(s.tailleMo)}</b> · {duree(s)} · <Lock className="mb-0.5 inline size-3 text-valide-700" aria-label={t('chiffrée')} /></span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-papier-ligne/70 px-4 py-3 text-[13px] text-encre-doux sm:px-5">
          <span>
            {visibles.length} {t('sauvegarde')}{visibles.length > 1 ? 's' : ''} {t('sur')} {libPeriode[periode].replace(' derniers', '').replace(' dernier', '')}
            {' · '}{visibles.filter((s) => s.statut === 'reussie').length} {t('réussie')}{visibles.filter((s) => s.statut === 'reussie').length > 1 ? 's' : ''}, {visibles.filter((s) => s.statut === 'echouee').length} {t('échouée')}{visibles.filter((s) => s.statut === 'echouee').length > 1 ? 's' : ''}
          </span>
          {visibles.length > nombre && <button type="button" onClick={() => setNombre((n) => n + PAR_PAGE)} className="cursor-pointer font-semibold text-brand-700 hover:underline">{t('Voir')} {Math.min(PAR_PAGE, visibles.length - nombre)} {t('de plus')}</button>}
        </div>
      </Panel>
      )}

      {feuille && (
        <Feuille
          titre={t('Filtres')}
          onClose={() => setFeuille(false)}
          pied={
            <div className="flex gap-2">
              <Button variant="secondary" className="flex-1" onClick={effacer}>{t('Effacer')}</Button>
              <Button className="flex-[2]" onClick={() => setFeuille(false)}>{t('Voir')} {visibles.length} {t('sauvegarde')}{visibles.length > 1 ? 's' : ''}</Button>
            </div>
          }
        >
          <div className="space-y-5 px-4 pb-4 pt-2">
            <Groupe legende="Résultat" valeur={resultat} onChange={(v) => { setResultat(v); setNombre(PAR_PAGE); }} options={(Object.keys(libResultat) as Resultat[]).map((r) => [r, `${libResultat[r]}${r === 'echouee' && nbEchouees ? ` · ${nbEchouees}` : ''}`])} />
            <Groupe legende="Type" valeur={type} onChange={(v) => { setType(v); setNombre(PAR_PAGE); }} options={[['tous', 'Tous'], ...(Object.keys(TYPES) as TypeSauvegarde[]).map((tv) => [tv, `${TYPES[tv]}s`] as [TypeSauvegarde, string])]} />
            <Groupe legende="Période" valeur={periode} onChange={(v) => { setPeriode(v); setNombre(PAR_PAGE); }} options={(Object.keys(libPeriode) as Periode[]).map((p) => [p, libPeriode[p]])} />
            {filtresActifs > 0 && <p className="text-[12.5px] text-encre-doux">{filtresActifs} {t('filtre')}{filtresActifs > 1 ? 's' : ''} {t('actif')}{filtresActifs > 1 ? 's' : ''}.</p>}
          </div>
        </Feuille>
      )}

      {lancement && <Lancement besoin={besoin} libre={es.libre} onClose={() => setLancement(false)} onLancer={(motif, garder) => lancerAvecVerif({ motif, garderToujours: garder })} />}
      {conservation && (
        <Conservation
          manque={conservation.manque}
          onClose={() => setConservation(null)}
          onFait={(n, jours, libereMo) => {
            setConservation(null);
            setEtat(lireSauvegardes());
            toast(n ? t('Conservation : {jours} jours. {n} sauvegarde{v3}, {v4} libérés.', { jours, n, v3: n > 1 ? 's effacées' : ' effacée', v4: taille(libereMo) }) : t('Conservation : {jours} jours.', { jours }));
          }}
        />
      )}
      {ficheS && <Fiche s={ficheS} relancable={ficheS.id === echec?.id && !enCours} onClose={() => setFiche(null)} onRelancer={() => { setFiche(null); lancerAvecVerif({ relanceDe: ficheS.id }); }} onSupprime={() => { setFiche(null); setEtat(lireSauvegardes()); toast(t('Sauvegarde supprimée. L’espace est libéré.')); }} onTelecharger={() => { setFiche(null); setTelech({ id: ficheS.id }); }} />}
      {telechS && <ModalTelechargement s={telechS} lienId={telech?.lien} onClose={() => { setTelech(null); setFiche(telechS.id); }} />}
    </div>
  );
}

function Type({ tv, securite }: { tv: TypeSauvegarde; securite?: boolean }) {
  if (securite) return <span className="inline-flex whitespace-nowrap rounded-md bg-valide-50 px-2 py-0.5 text-[12px] font-semibold text-valide-700">{t('Sécurité')}</span>;
  return <span className={clsx('inline-flex whitespace-nowrap rounded-md px-2 py-0.5 text-[12px] font-semibold', TEINTES[tv])}>{t(TYPES[tv])}</span>;
}
function Statut({ s }: { s: Sauvegarde }) {
  if (s.statut === 'en_cours') return <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-brand-50 px-2.5 py-0.5 text-[12px] font-semibold text-brand-700"><Loader2 className="size-3 animate-spin" aria-hidden /> {t('En cours')}</span>;
  if (s.statut === 'echouee') return <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-stylo-50 px-2.5 py-0.5 text-[12px] font-semibold text-stylo-700"><X className="size-3" aria-hidden /> {t('Échouée')}</span>;
  if (s.effaceeLe) return <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-papier-2 px-2.5 py-0.5 text-[12px] font-semibold text-encre-doux">{t('Effacée')}</span>;
  return <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-valide-50 px-2.5 py-0.5 text-[12px] font-semibold text-valide-700"><Check className="size-3" aria-hidden /> {t('Réussie')}</span>;
}
function Emplacement({ s }: { s: Sauvegarde }) {
  if (s.statut === 'echouee') return <span className="text-[12.5px] text-encre-pale">{t('Non envoyée')}</span>;
  if (s.statut === 'en_cours') return <span className="text-[12.5px] text-encre-pale">{t('Envoi…')}</span>;
  if (s.effaceeLe) return <span className="text-[12.5px] text-encre-pale">{t('Effacée')}</span>;
  return (
    <span>
      <span className="flex items-center gap-1 text-[12.5px] font-semibold text-valide-700"><Lock className="size-3" aria-hidden /> {t('Chiffrée')}</span>
      <span className="text-[12px] text-encre-pale">{t(EMPLACEMENT)}</span>
    </span>
  );
}

function Groupe<T extends string>({ legende, valeur, onChange, options }: { legende: string; valeur: T; onChange: (v: T) => void; options: [T, string][] }) {
  return (
    <fieldset>
      <legend className="field-label">{t(legende)}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map(([v, l]) => (
          <button key={v} type="button" aria-pressed={valeur === v} onClick={() => onChange(v)} className={clsx('inline-flex min-h-9 cursor-pointer items-center whitespace-nowrap rounded-full px-3.5 text-[13px] font-semibold', valeur === v ? 'bg-encre text-white' : 'bg-white text-encre-doux ring-1 ring-inset ring-papier-ligne')}>
            {t(l)}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/* =========================================================
 * Lancer une sauvegarde manuelle
 * ======================================================= */
function Lancement({ besoin, libre, onClose, onLancer }: { besoin: number; libre: number; onClose: () => void; onLancer: (motif: string, garder: boolean) => void }) {
  const [motif, setMotif] = useState('');
  const [garder, setGarder] = useState(true);
  const [essai, setEssai] = useState(false);
  const ok = motif.trim().length >= 5;
  return (
    <Modal
      title={t('Sauvegarder maintenant')}
      lead="Une copie complète, chiffrée, envoyée hors du serveur. Utile avant une mise à jour ou une grosse opération."
      onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>{t('Annuler')}</Button><Button icon={DatabaseBackup} onClick={() => { setEssai(true); if (ok) onLancer(motif.trim(), garder); }}>{t('Lancer la sauvegarde')}</Button></>}
    >
      <label className="block">
        <span className="field-label">{t('Motif')} <span className="text-stylo">*</span></span>
        <input value={motif} onChange={(e) => setMotif(e.target.value)} className="field-input" placeholder={t('Ex. : Avant la mise à jour 2.5')} />
        {essai && !ok && <span className="mt-1 block text-[12.5px] font-medium text-stylo-700">{t('Indiquez pourquoi (5 caractères minimum).')}</span>}
      </label>
      <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl bg-papier/70 p-3.5">
        <input type="checkbox" checked={garder} onChange={(e) => setGarder(e.target.checked)} className="mt-0.5 size-4 accent-brand-700" />
        <span className="text-[13.5px]">
          <b className="block">{t('Garder jusqu’à ce que je la supprime')}</b>
          <span className="text-encre-doux">{t('Sinon, elle est effacée comme les sauvegardes quotidiennes, après la durée de conservation.')}</span>
        </span>
      </label>
      <dl className="mt-4 grid grid-cols-2 gap-3 text-[13px]">
        <div className="rounded-xl p-3 ring-1 ring-inset ring-papier-ligne"><dt className="text-encre-doux">{t('Taille estimée')}</dt><dd className="mt-0.5 font-bold chiffres">{taille(besoin)}</dd></div>
        <div className="rounded-xl p-3 ring-1 ring-inset ring-papier-ligne"><dt className="text-encre-doux">{t('Espace libre')}</dt><dd className="mt-0.5 font-bold chiffres">{taille(libre)}</dd></div>
      </dl>
      <p className="mt-3 text-[12.5px] text-encre-doux">{t('Durée habituelle : 4 à 5 minutes. Les écoles peuvent continuer à travailler pendant la copie.')}</p>
    </Modal>
  );
}

/* =========================================================
 * Durées de conservation (changement sensible)
 * ======================================================= */
function Conservation({ manque, onClose, onFait }: { manque?: number; onClose: () => void; onFait: (n: number, jours: number, libereMo: number) => void }) {
  const p = lireParametres();
  const actuel = p.conservation.sauvegardes;
  const etat = lireSauvegardes();
  const es = espace(etat.liste);
  const [jours, setJours] = useState(manque ? DUREES.map((d) => d[0]).reverse().find((j) => j < actuel && liberable(etat.liste, j).mo >= manque) ?? 7 : actuel);
  const [motif, setMotif] = useState('');
  const [mdp, setMdp] = useState('');
  const [essai, setEssai] = useState(false);
  const lib = liberable(etat.liste, jours);
  const apres = es.total - lib.mo;
  const pctApres = Math.round((apres / QUOTA_MO) * 100);
  const change = jours !== actuel;
  const valider = () => {
    if (!change) return onClose();
    setEssai(true);
    if (motif.trim().length < 5 || mdp.length < 6) return;
    const q = maintenant().toISOString();
    ecrireParametres({ ...avecValeur(p, 'conservation.sauvegardes', jours), modifieLe: q, modifiePar: MOI });
    const eff = appliquerConservation(jours);
    noterJournal({
      ecole: 'Toute la plateforme', categorie: 'parametre', action: 'Paramètre modifié', sensible: true,
      detail: `Conservation des sauvegardes : ${actuel} jours → ${jours} jours`,
      infos: [['Avant', `${actuel} jours`], ['Après', `${jours} jours`], ['Motif', motif.trim()], ['Sauvegardes effacées', String(eff.length)], ['Espace libéré', taille(eff.reduce((tv, s) => tv + (s.tailleMo ?? 0), 0))]],
    });
    onFait(eff.length, jours, eff.reduce((tv, s) => tv + (s.tailleMo ?? 0), 0));
  };
  return (
    <Modal
      title={t('Durées de conservation')}
      lead="Au-delà, les sauvegardes sont effacées automatiquement chaque nuit."
      onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>{t('Annuler')}</Button><Button icon={change ? ShieldCheck : undefined} onClick={valider}>{change ? t('Confirmer') : t('Fermer')}</Button></>}
    >
      {manque !== undefined && (
        <p className="mb-4 flex gap-2 rounded-xl bg-stylo-50 px-3.5 py-3 text-[13.5px] text-stylo-700">
          <HardDrive className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{t('Il manque')} <b>{taille(manque)}</b> {t('pour la prochaine sauvegarde. Réduisez la conservation des sauvegardes quotidiennes, ou passez à une offre payante (environ 6 $ par To et par mois).')}</span>
        </p>
      )}
      <fieldset>
        <legend className="field-label">{t('Sauvegardes quotidiennes')} <span className="ml-1 rounded-md bg-stylo-50 px-1.5 text-[11px] font-bold text-stylo-700">{t('Sensible')}</span></legend>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {DUREES.map(([j, l]) => (
            <button key={j} type="button" aria-pressed={jours === j} onClick={() => setJours(j)} className={clsx('min-h-11 cursor-pointer rounded-xl px-2 text-[13.5px] font-semibold ring-1 ring-inset', jours === j ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white ring-papier-ligne hover:ring-brand-300')}>
              {t(l)}
              {j === actuel && <span className={clsx('block text-[11px] font-medium', jours === j ? 'text-white/75' : 'text-encre-pale')}>{t('actuel')}</span>}
            </button>
          ))}
        </div>
      </fieldset>
      <p className="mt-3 flex items-center gap-2 text-[13px] text-encre-doux"><CalendarClock className="size-4 shrink-0" aria-hidden /> {t('Copie du 1er de chaque mois : gardée')} {MOIS_MENSUELLES} {t('mois. Sauvegardes manuelles : gardées jusqu’à suppression.')}</p>

      <div className={clsx('mt-4 rounded-xl p-3.5 text-[13.5px]', !change ? 'bg-papier/70' : lib.nombre ? 'bg-orange-50' : 'bg-brand-50')}>
        {!change ? (
          <span>{t('Espace utilisé :')} <b>{go(es.total)} {t('Go')}</b> {t('sur')} {QUOTA_MO / 1024} {t('Go (')}{es.pourcent} %).</span>
        ) : jours < actuel ? (
          <span>
            <b>{lib.nombre} {t('sauvegarde')}{lib.nombre > 1 ? 's' : ''} {t('quotidienne')}{lib.nombre > 1 ? 's' : ''}</b> {t('de plus de')} {jours} {t('jours')} {lib.nombre > 1 ? t('seront effacées') : t('sera effacée')} {t('tout de suite :')} <b>{taille(lib.mo)}</b> {t('libérés.')}
            {' '}{t('Espace après :')} <b className={pctApres >= 95 ? 'text-stylo-700' : 'text-valide-700'}>{go(apres)} {t('Go (')}{pctApres} %)</b>.
            {manque !== undefined && lib.mo < manque && <span className="mt-1 block font-semibold text-stylo-700">{t('Pas assez : choisissez une durée plus courte.')}</span>}
          </span>
        ) : (
          <span>{t('Les sauvegardes déjà effacées ne reviennent pas. À')} {jours} {t('jours, il faudra environ')} <b>{go((jours * besoinMo(etat.liste)) + es.mensuelle + es.manuelle)} {t('Go')}</b> : {(jours * besoinMo(etat.liste)) + es.mensuelle + es.manuelle > QUOTA_MO ? <b className="text-stylo-700">{t('plus que l’offre gratuite.')}</b> : t('dans l’offre gratuite.')}</span>
        )}
      </div>

      {change && (
        <>
          <label className="mt-4 block">
            <span className="field-label">{t('Motif')} <span className="text-stylo">*</span></span>
            <input value={motif} onChange={(e) => setMotif(e.target.value)} className="field-input" placeholder={t('Ex. : Espace de stockage plein')} />
            {essai && motif.trim().length < 5 && <span className="mt-1 block text-[12.5px] font-medium text-stylo-700">{t('Motif obligatoire (5 caractères minimum).')}</span>}
          </label>
          <label className="mt-3 block">
            <span className="field-label">{t('Votre mot de passe')} <span className="text-stylo">*</span></span>
            <input type="password" autoComplete="current-password" value={mdp} onChange={(e) => setMdp(e.target.value)} className="field-input" />
            {essai && mdp.length < 6 && <span className="mt-1 block text-[12.5px] font-medium text-stylo-700">{t('Mot de passe obligatoire.')}</span>}
          </label>
          <p className="mt-2 text-[12.5px] text-encre-doux">{t('Enregistré au journal avec votre nom et l’heure. Démonstration : tout mot de passe de 6 caractères ou plus est accepté. Aussi réglable dans')} <Link to="/plateforme/parametres?rubrique=conservation" className="font-semibold text-brand-700 underline underline-offset-2">{t('Paramètres')}</Link>.</p>
        </>
      )}
    </Modal>
  );
}

/* =========================================================
 * Fiche d'une sauvegarde
 * ======================================================= */
function Fiche({ s, relancable, onClose, onRelancer, onSupprime, onTelecharger }: { s: Sauvegarde; relancable: boolean; onClose: () => void; onRelancer: () => void; onSupprime: () => void; onTelecharger: () => void }) {
  const [suppr, setSuppr] = useState(false);
  const [motif, setMotif] = useState('');
  const [mdp, setMdp] = useState('');
  const [essai, setEssai] = useState(false);
  const peutSupprimer = s.type === 'manuelle' && s.statut === 'reussie' && !s.effaceeLe && !s.securite;
  const restaurable = s.statut === 'reussie' && !s.effaceeLe;
  const lignes: [string, ReactNode][] = [
    ['Numéro', <span className="font-mono">{t(s.id)}</span>],
    ['Type', TYPES[s.type]],
    ['Début', `${jour(s.debut)} à ${hm(s.debut)}`],
    ['Durée', duree(s)],
    ['Contenu', contenu(s)],
    ['Taille', taille(s.tailleMo)],
    ['Emplacement', s.statut === 'reussie' && !s.effaceeLe ? `${EMPLACEMENT} · chiffrée (AES-256)` : s.effaceeLe ? 'Effacée du stockage' : 'Non envoyée'],
    ...(s.empreinte ? [['Empreinte', <span className="break-all font-mono text-[12px]">{t(s.empreinte)}</span>] as [string, ReactNode]] : []),
    ...(s.lancePar ? [['Lancée par', s.lancePar] as [string, ReactNode]] : [['Lancée par', 'Tâche automatique de 03:00'] as [string, ReactNode]]),
    ...(s.relanceDe ? [['Relance de', s.relanceDe] as [string, ReactNode]] : []),
    ['Effacement', s.effaceeLe ? `Effacée le ${jjmmaaaa(new Date(s.effaceeLe))}${s.effaceePar ? ` · ${s.effaceePar}` : ''}` : effacement(s)],
  ];
  return (
    <Drawer onClose={onClose} label={t('Sauvegarde {id}', { id: s.id })}>
      <header className="flex items-start justify-between gap-3 border-b border-papier-ligne/70 px-5 py-4 sm:px-6">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5"><Statut s={s} /><Type tv={s.type} securite={!!s.securite} /></div>
          <h2 className="mt-2 text-[20px] font-bold leading-tight tracking-[-0.02em]">{t('Sauvegarde')} {s.type === 'manuelle' ? t('manuelle') : t('de {v1}', { v1: hm(s.debut) })}</h2>
          <p className="mt-1 text-[13px] text-encre-doux">{jour(s.debut)} · {t(s.id)}</p>
        </div>
        <IconButton icon={X} label={t('Fermer')} onClick={onClose} />
      </header>
      <div className="flex-1 overflow-y-auto px-5 py-5 sm:px-6">
        {s.erreur && <p className="mb-4 rounded-xl bg-stylo-50 px-3.5 py-3 text-[13.5px] font-medium text-stylo-700">{t(s.erreur)}.</p>}
        {s.motif && <p className="mb-4 rounded-xl bg-brand-50 px-3.5 py-3 text-[13.5px]"><span className="text-encre-doux">{t('Motif :')}</span> <b>{t(s.motif)}</b></p>}
        <dl className="divide-y divide-papier-ligne/70 text-[13.5px]">
          {lignes.map(([l, v]) => (
            <div key={l} className="flex gap-4 py-2.5"><dt className="w-28 shrink-0 text-encre-doux">{t(l)}</dt><dd className="min-w-0 flex-1 font-medium">{v}</dd></div>
          ))}
        </dl>
        {s.statut === 'reussie' && <HistoriqueTelechargements sauvegardeId={s.id} onReprendre={onTelecharger} />}
        {s.securite && <p className="mt-4 rounded-xl bg-valide-50 px-3.5 py-3 text-[13px] text-valide-700">{t('Copie de sécurité faite avant la restauration')} {t(s.securite)}{s.ecole ? ` (${s.ecole})` : ''}{t('. Gardée')} {7} {t('jours pour pouvoir revenir en arrière.')}</p>}

        {suppr && (
          <div className="mt-5 rounded-2xl p-4 ring-1 ring-inset ring-stylo/25">
            <p className="text-[14px] font-semibold text-stylo-700">{t('Supprimer définitivement cette copie (')}{taille(s.tailleMo)}) ?</p>
            <label className="mt-3 block">
              <span className="field-label">{t('Motif')} <span className="text-stylo">*</span></span>
              <input value={motif} onChange={(e) => setMotif(e.target.value)} className="field-input" placeholder={t('Ex. : Mise à jour validée, copie inutile')} />
              {essai && motif.trim().length < 5 && <span className="mt-1 block text-[12.5px] font-medium text-stylo-700">{t('Motif obligatoire (5 caractères minimum).')}</span>}
            </label>
            <label className="mt-3 block">
              <span className="field-label">{t('Votre mot de passe')} <span className="text-stylo">*</span></span>
              <input type="password" autoComplete="current-password" value={mdp} onChange={(e) => setMdp(e.target.value)} className="field-input" />
              {essai && mdp.length < 6 && <span className="mt-1 block text-[12.5px] font-medium text-stylo-700">{t('Mot de passe obligatoire.')}</span>}
            </label>
          </div>
        )}
      </div>
      {(relancable || peutSupprimer || restaurable) && (
        <footer className="flex flex-wrap justify-end gap-2 border-t border-papier-ligne/70 bg-papier/60 px-5 py-4 sm:px-6">
          {relancable && <Button icon={RotateCcw} onClick={onRelancer}>{t('Relancer maintenant')}</Button>}
          {peutSupprimer && !suppr && <Button variant="secondary" icon={Trash2} onClick={() => setSuppr(true)}>{t('Supprimer')}</Button>}
          {restaurable && !suppr && <Button variant="secondary" icon={Download} onClick={onTelecharger}>{t('Télécharger…')}</Button>}
          {restaurable && !suppr && (
            <Link to={`/plateforme/sauvegardes/restaurer?id=${s.id}`} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] bg-brand-700 px-4 text-sm font-semibold text-white shadow-encre hover:bg-brand-800">
              <History className="size-4" aria-hidden /> {t('Restaurer…')}
            </Link>
          )}
          {peutSupprimer && suppr && (
            <>
              <Button variant="secondary" onClick={() => setSuppr(false)}>{t('Annuler')}</Button>
              <Button variant="danger" icon={Trash2} onClick={() => { setEssai(true); if (motif.trim().length >= 5 && mdp.length >= 6) { supprimer(s.id, motif.trim()); onSupprime(); } }}>{t('Supprimer')}</Button>
            </>
          )}
        </footer>
      )}
      {!relancable && !peutSupprimer && !restaurable && (
        <footer className="flex items-center gap-2 border-t border-papier-ligne/70 bg-papier/60 px-5 py-3 text-[12.5px] text-encre-doux sm:px-6">
          <ChevronRight className="size-3.5" aria-hidden /> {t('Les sauvegardes automatiques s’effacent seules à la fin de leur durée.')}
        </footer>
      )}
    </Drawer>
  );
}

/* =========================================================
 * Onglet « Restaurations »
 * ======================================================= */
const quand = (iso: string) => `${jour(iso)}`;
function StatutR({ r }: { r: Restauration }) {
  if (r.annuleeLe) return <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-papier-2 px-2.5 py-0.5 text-[12px] font-semibold text-encre-doux"><Undo2 className="size-3" aria-hidden /> {t('Annulée')}</span>;
  if (r.statut === 'en_cours') return <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-brand-50 px-2.5 py-0.5 text-[12px] font-semibold text-brand-700"><Loader2 className="size-3 animate-spin" aria-hidden /> {t('En cours')}</span>;
  if (r.statut === 'echouee') return <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-stylo-50 px-2.5 py-0.5 text-[12px] font-semibold text-stylo-700"><X className="size-3" aria-hidden /> {t('Échouée')}</span>;
  return <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-valide-50 px-2.5 py-0.5 text-[12px] font-semibold text-valide-700"><Check className="size-3" aria-hidden /> {t('Réussie')}</span>;
}
const dureeR = (r: Restauration) => {
  if (!r.fin) return '';
  const tv = Math.round((new Date(r.fin).getTime() - new Date(r.debut).getTime()) / 1000);
  return `${Math.floor(tv / 60)} min ${String(tv % 60).padStart(2, '0')} s`;
};
const quoiR = (r: Restauration) => (r.portee === 'ecole' ? r.ecole : r.portee === 'tout' ? 'Toutes les écoles' : 'Serveur de test');

function ListeRestaurations({ l, sauvegardes, onOuvrir }: { l: Restauration[]; sauvegardes: Sauvegarde[]; onOuvrir: (r: Restauration) => void }) {
  if (!l.length) return <Panel><EmptyState icon={History} title={t('Aucune restauration')} text="Les restaurations et les tests de restauration apparaîtront ici." /></Panel>;
  return (
    <Panel className="min-w-0 overflow-hidden">
      <div className="hidden lg:block">
        <table className="w-full text-left text-[13.5px]">
          <caption className="sr-only">{t('Historique des restaurations')}</caption>
          <thead className="border-b border-papier-ligne/70 bg-papier/50 text-[12px] text-encre-doux">
            <tr><th className="px-5 py-2.5 font-semibold">{t('Date')}</th><th className="px-3 py-2.5 font-semibold">{t('Quoi')}</th><th className="px-3 py-2.5 font-semibold">{t('Depuis')}</th><th className="px-3 py-2.5 font-semibold">{t('Motif')}</th><th className="px-3 py-2.5 font-semibold">{t('Résultat')}</th><th className="px-5 py-2.5"><span className="sr-only">{t('Actions')}</span></th></tr>
          </thead>
          <tbody className="divide-y divide-papier-ligne/70">
            {l.map((r) => (
              <tr key={r.id} onClick={() => onOuvrir(r)} className="cursor-pointer hover:bg-papier/60">
                <td className="whitespace-nowrap px-5 py-3"><b className="block">{quand(r.debut)}</b><span className="text-[12.5px] text-encre-pale">{hm(r.debut)} · {t(r.par)}</span></td>
                <td className="px-3 py-3"><span className="block">{t(PORTEES[r.portee])}</span><span className="text-[12.5px] text-encre-pale">{quoiR(r)}</span></td>
                <td className="whitespace-nowrap px-3 py-3"><span className="block font-mono text-[13px]">{t(r.sauvegardeId)}</span><span className="text-[12.5px] text-encre-pale">{jour(r.sauvegardeLe).toLowerCase()} {hm(r.sauvegardeLe)}</span></td>
                <td className="max-w-[280px] px-3 py-3">{t(r.motif)}</td>
                <td className="px-3 py-3"><StatutR r={r} /><span className={clsx('mt-0.5 block text-[12.5px]', r.statut === 'echouee' ? 'text-stylo-700' : 'text-encre-pale')}>{r.statut === 'echouee' ? r.erreur?.split(' :')[0] : r.annuleeLe ? t('le {v1}', { v1: jjmm(new Date(r.annuleeLe)) }) : dureeR(r)}</span></td>
                <td className="px-5 py-3 text-right">{annulable(r, sauvegardes) ? <span className="text-[13px] font-semibold text-brand-700">{t('Annulable')}</span> : <ArrowRight className="ml-auto size-4 text-encre-pale" aria-hidden />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="grid gap-2.5 p-3 sm:p-4 md:grid-cols-2 lg:hidden">
        {l.map((r) => (
          <li key={r.id}>
            <button type="button" onClick={() => onOuvrir(r)} className="flex w-full cursor-pointer flex-col gap-1.5 rounded-2xl bg-white p-3.5 text-left ring-1 ring-inset ring-papier-ligne hover:ring-brand-300">
              <span className="flex items-start justify-between gap-2"><b className="text-[14.5px]">{quand(r.debut)} · {hm(r.debut)}</b><StatutR r={r} /></span>
              <span className="flex items-center gap-1.5 text-[13px]">{r.portee === 'verification' ? <FlaskConical className="size-3.5 text-encre-pale" aria-hidden /> : <History className="size-3.5 text-encre-pale" aria-hidden />}<span className="font-semibold">{quoiR(r)}</span><span className="text-encre-pale">{t('· depuis')} {t(r.sauvegardeId)}</span></span>
              <span className="line-clamp-2 text-[12.5px] text-encre-doux">{t(r.motif)}{r.statut === 'echouee' && r.erreur ? ` · ${r.erreur.split(' :')[0]}` : ''}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="border-t border-papier-ligne/70 px-4 py-3 text-[12.5px] text-encre-doux sm:px-5">{t('Une restauration peut être annulée pendant')} {7} {t('jours grâce à sa copie de sécurité.')}</p>
    </Panel>
  );
}
