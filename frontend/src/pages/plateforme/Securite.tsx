import { localeDates } from '../../lib/langue';
import clsx from 'clsx';
import { Ban, CheckCircle2, Download, Filter, KeyRound, Lock, LogOut, Search, ShieldAlert, ShieldCheck, ShieldHalf, TriangleAlert, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button, Drawer, EmptyState, Feuille, Figure, IconButton, Modal, PageHeader, Panel, PanelHead, Pill, Segmented, useToast } from '../../components/kit';
import { maintenant } from '../../lib/horloge';
import { mesures } from '../../lib/supervision';
import {
  ACTIONS, DUREES, ETATS_EV, GRAVITES_EV, TYPES_EV, actives, agirSurCompte, bloquerIp, debloquerIp, doubleVerification, ecoles, legitimes, lireSecurite, marquerVerifie, marquerVu,
  masquerIp, protections, rappelerDouble, trierEvenements,
  type ActionCompte, type AdresseBloquee, type EtatEv, type EvenementSecurite, type GraviteEv, type TypeEvenement,
} from '../../lib/securite';
import { t } from '@/lib/langue';

/**
 * Centre de sécurité (cahier Super Admin, section 8 ; maquette validée le 03/12).
 * Rien ne s'efface : on ajoute un état, une note ou une action, tout est noté au journal.
 */
const heure = (iso: string) => new Date(iso).toLocaleTimeString(localeDates(), { hour: '2-digit', minute: '2-digit' });
function quand(iso: string) {
  const d = new Date(iso);
  const auj = maintenant();
  const hier = new Date(auj);
  hier.setDate(hier.getDate() - 1);
  if (d.toDateString() === auj.toDateString()) return `Aujourd’hui ${heure(iso)}`;
  if (d.toDateString() === hier.toDateString()) return `Hier ${heure(iso)}`;
  return `${d.toLocaleDateString(localeDates(), { day: '2-digit', month: '2-digit' })} ${heure(iso)}`;
}
function finBlocage(a: AdresseBloquee) {
  if (!a.fin) return 'toujours';
  const h = (new Date(a.fin).getTime() - maintenant().getTime()) / 3600000;
  if (h < 24) return `jusqu’à ${new Date(a.fin).toDateString() === maintenant().toDateString() ? '' : 'demain '}${heure(a.fin)}`;
  return `encore ${Math.ceil(h / 24)} j`;
}
const TON_G: Record<GraviteEv, 'stylo' | 'orange' | 'neutre'> = { critique: 'stylo', haute: 'orange', normale: 'neutre' };
const TON_E: Record<EtatEv, 'stylo' | 'valide' | 'neutre' | 'encre'> = { a_verifier: 'stylo', vu: 'encre', traite: 'valide', auto: 'neutre' };
const PERIODES = [{ v: 1, l: '24 heures' }, { v: 7, l: '7 jours' }, { v: 30, l: '30 jours' }, { v: 3650, l: 'Tout' }];
const mdpOk = (m: string) => m.length >= 6;
const motifOk = (m: string) => m.trim().length >= 5;

export default function Securite() {
  const toast = useToast();
  const [etat, setEtat] = useState(lireSecurite);
  useEffect(() => {
    const f = () => setEtat(lireSecurite());
    window.addEventListener('fs:compteurs', f);
    return () => window.removeEventListener('fs:compteurs', f);
  }, []);
  const [vue, setVue] = useState<'a_verifier' | 'tous'>(() => (lireSecurite().evenements.some((e) => e.etat === 'a_verifier') ? 'a_verifier' : 'tous'));
  const [q, setQ] = useState('');
  const [type, setType] = useState<TypeEvenement | ''>('');
  const [ecole, setEcole] = useState('');
  const [periode, setPeriode] = useState(7);
  const [nb, setNb] = useState(10);
  const [filtres, setFiltres] = useState(false);
  const [fiche, setFiche] = useState<string | null>(null);
  const [blocage, setBlocage] = useState<{ ip?: string; evenement?: string } | null>(null);
  const [debloquer, setDebloquer] = useState<AdresseBloquee | null>(null);

  const tous = trierEvenements(etat.evenements);
  const aVerifier = tous.filter((e) => e.etat === 'a_verifier');
  const limite = maintenant().getTime() - periode * 86400000;
  const tv = q.trim().toLowerCase();
  const liste = (vue === 'a_verifier' ? aVerifier : tous).filter(
    (e) =>
      (vue === 'a_verifier' || new Date(e.quand).getTime() >= limite) &&
      (!type || e.type === type) &&
      (!ecole || e.ecole === ecole) &&
      (!tv || [e.compte, e.nom, e.ip, e.appareil, e.lieu, e.titre, e.ecole, e.id].some((x) => x?.toLowerCase().includes(tv))),
  );
  const nbFiltres = [type, ecole, periode !== 7 && vue === 'tous'].filter(Boolean).length;
  const dv = doubleVerification();
  const ips = actives(etat.adresses);
  const prot = protections();
  const conseils = prot.filter((p) => !p.ok).length;
  // Démonstration : en production, compté dans historique_connexions
  const echecs24 = 17;
  const ev = fiche ? etat.evenements.find((e) => e.id === fiche) : undefined;
  const sessions = mesures(1).connectes;
  const ouvrir = (e: EvenementSecurite) => setFiche(e.id);

  const exporter = () => {
    const l = [['Numéro', 'Quand', 'Type', 'Gravité', 'État', 'Événement', 'Détail', 'Compte', 'École', 'Adresse IP', 'Lieu', 'Appareil']];
    liste.forEach((e) => l.push([e.id, new Date(e.quand).toLocaleString('fr-FR'), TYPES_EV[e.type], GRAVITES_EV[e.gravite], ETATS_EV[e.etat], e.titre, e.detail, e.compte, e.ecole, masquerIp(e.ip), e.lieu, e.appareil]));
    const csv = '﻿' + l.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `evenements-securite-${maintenant().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast(t('{length} événement{v2} exporté{v3}.', { length: liste.length, v2: liste.length > 1 ? 's' : '', v3: liste.length > 1 ? 's' : '' }));
  };

  const champsFiltres = (
    <>
      <label className="block min-w-0">
        <span className="field-label lg:sr-only">{t('Type')}</span>
        <select value={type} onChange={(e) => setType(e.target.value as TypeEvenement | '')} className="field-input min-h-10">
          <option value="">{t('Type : tous')}</option>
          {Object.entries(TYPES_EV).map(([k, v]) => <option key={k} value={k}>{t(v)}</option>)}
        </select>
      </label>
      <label className="block min-w-0">
        <span className="field-label lg:sr-only">{t('École')}</span>
        <select value={ecole} onChange={(e) => setEcole(e.target.value)} className="field-input min-h-10">
          <option value="">{t('École : toutes')}</option>
          {ecoles().map((x) => <option key={x} value={x}>{t(x)}</option>)}
        </select>
      </label>
      <label className="block min-w-0">
        <span className="field-label lg:sr-only">{t('Période')}</span>
        <select value={periode} onChange={(e) => setPeriode(Number(e.target.value))} disabled={vue === 'a_verifier'} className="field-input min-h-10">
          {PERIODES.map((p) => <option key={p.v} value={p.v}>{t(p.l)}</option>)}
        </select>
      </label>
    </>
  );

  return (
    <>
      <PageHeader
        title={t('Centre de sécurité')}
        lead="Ce qui menace les comptes et les données, et ce qu’on peut bloquer."
        actions={
          <>
            <Button variant="secondary" icon={Ban} onClick={() => setBlocage({})}>{t('Bloquer une adresse IP')}</Button>
            <Button variant="secondary" icon={Download} onClick={exporter}>{t('Exporter')}</Button>
          </>
        }
      />

      {aVerifier.length + (dv.total - dv.ok) > 0 ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl2 bg-orange-50 px-4 py-3.5 text-sm text-[#6B3A00] ring-1 ring-inset ring-orange/20 sm:px-5" role="status">
          <span className="relative flex size-3 shrink-0" aria-hidden><span className="absolute inset-0 animate-ping rounded-full bg-orange/40" /><span className="relative size-3 rounded-full bg-orange" /></span>
          <span className="min-w-0 flex-1">
            <b>{aVerifier.length ? t('{length} événement{v2} à vérifier.', { length: aVerifier.length, v2: aVerifier.length > 1 ? 's' : '' }) : t('Aucun événement à vérifier.')}</b>
            <span className="hidden sm:inline">
              {aVerifier.length > 0 && ` ${aVerifier.map((e) => `${e.titre.toLowerCase()} (${e.nom ?? e.compte})`).join(' · ')}.`}
              {dv.total > dv.ok && t(' {v1} compte{v2} à privilèges sans double vérification.', { v1: dv.total - dv.ok, v2: dv.total - dv.ok > 1 ? 's' : '' })}
            </span>
          </span>
          {aVerifier.length > 0 && <Button variant="secondary" size="sm" className="w-full sm:w-auto" onClick={() => { setVue('a_verifier'); document.getElementById('evenements')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>{t('Voir')}</Button>}
        </div>
      ) : (
        <div className="flex items-center gap-3 rounded-xl2 bg-valide-50 px-4 py-3.5 text-sm text-valide-700 ring-1 ring-inset ring-valide/20 sm:px-5" role="status">
          <CheckCircle2 className="size-5 shrink-0" aria-hidden /> <b>{t('Rien à vérifier.')}</b>
        </div>
      )}

      <div className="mt-5 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Panel className="p-4 sm:p-5"><Figure label={t('Connexions échouées (24 h)')} value={String(echecs24)} detail="dont 5 sur un seul compte" /></Panel>
        <Panel className="p-4 sm:p-5"><Figure label={t('Adresses IP bloquées')} value={String(ips.length)} detail={`${ips.filter((a) => a.auto).length} automatiquement`} /></Panel>
        <Panel className="p-4 sm:p-5"><Figure label={t('Double vérification')} value={`${dv.ok} / ${dv.total}`} tone={dv.ok === dv.total ? 'valide' : 'stylo'} detail={`comptes à privilèges · ${Math.round((dv.ok / dv.total) * 100)} %`} /></Panel>
        <Panel className="p-4 sm:p-5"><Figure label={t('Sessions ouvertes')} value={String(sessions)} detail="toutes écoles confondues" /></Panel>
      </div>

      <div className="mt-5 grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)] [&>*]:min-w-0">
        <Panel>
          <div id="evenements" className="scroll-mt-24" />
          <PanelHead
            icon={ShieldAlert}
            title={t('Événements de sécurité')}
            hint="Connexions suspectes, échecs répétés, changements de droits, anomalies"
            action={<Segmented label={t('Événements')} value={vue} onChange={(v) => { setVue(v); setNb(10); }} options={[{ value: 'a_verifier', label: 'À vérifier', count: aVerifier.length }, { value: 'tous', label: 'Tous' }]} />}
          />
          <div className="flex flex-wrap gap-2 px-5 pb-4 sm:px-6">
            <label className="relative min-w-0 flex-1 basis-56">
              <span className="sr-only">{t('Rechercher un événement')}</span>
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-encre-pale" aria-hidden />
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Personne, adresse IP, appareil…')} className="field-input min-h-10 pl-9" />
            </label>
            <div className="hidden gap-2 lg:flex [&>label]:w-[150px]">{champsFiltres}</div>
            <Button variant="secondary" icon={Filter} className="lg:hidden" onClick={() => setFiltres(true)}>
              <span className="sr-only sm:not-sr-only">{t('Filtres')}</span>{nbFiltres > 0 && <span className="rounded-full bg-brand-700 px-1.5 text-[11px] text-white">{nbFiltres}</span>}
            </Button>
          </div>
          {liste.length === 0 ? (
            <div className="border-t border-papier-ligne/70"><EmptyState icon={ShieldCheck} title={vue === 'a_verifier' && !tv && !type && !ecole ? t('Rien à vérifier') : t('Aucun événement')} text={vue === 'a_verifier' ? 'Tous les événements ont été vus ou traités.' : 'Aucun événement ne correspond à ces filtres.'} /></div>
          ) : (
            <ul className="divide-y divide-papier-ligne/70 border-t border-papier-ligne/70">
              {liste.slice(0, nb).map((e) => <LigneEvenement key={e.id} e={e} onOuvrir={() => ouvrir(e)} />)}
            </ul>
          )}
          <p className="flex flex-wrap items-center justify-between gap-2 border-t border-papier-ligne/70 px-5 py-3 text-[12.5px] text-encre-doux sm:px-6">
            <span>{Math.min(nb, liste.length)} {t('sur')} {liste.length} · {vue === 'a_verifier' ? t('à vérifier') : PERIODES.find((p) => p.v === periode)?.l.toLowerCase()}</span>
            {liste.length > nb && <Button variant="ghost" size="sm" onClick={() => setNb(nb + 10)}>{t('Voir plus')}</Button>}
          </p>
        </Panel>

        <div className="grid gap-5">
          <Panel>
            <PanelHead icon={Ban} title={t('Adresses IP bloquées')} hint="Automatiques ou à la main, avec une durée" action={<Button variant="secondary" size="sm" onClick={() => setBlocage({})}>{t('+ Bloquer')}</Button>} />
            <ul className="divide-y divide-papier-ligne/70 border-t border-papier-ligne/70">
              {ips.map((a) => (
                <li key={a.ip} className="flex items-center gap-3 px-5 py-3 sm:px-6">
                  <div className="min-w-0 flex-1">
                    <p className="font-mono text-[13.5px] font-semibold">{masquerIp(a.ip)}</p>
                    <p className="text-[12.5px] text-encre-doux">{a.auto ? t('Automatique') : t('Par {par}', { par: a.par })} · {t(a.motif)} · {t(a.lieu)} · {finBlocage(a)}</p>
                  </div>
                  <Button variant="secondary" size="sm" onClick={() => setDebloquer(a)} aria-label={t('Débloquer {v1}', { v1: masquerIp(a.ip) })}>{t('Débloquer')}</Button>
                </li>
              ))}
              {!ips.length && <li className="px-5 py-4 text-[13px] text-encre-doux sm:px-6">{t('Aucune adresse bloquée.')}</li>}
            </ul>
          </Panel>

          <Double dv={dv} rappels={etat.rappels} onRappel={(id, nom) => { rappelerDouble(id); toast(t('Rappel envoyé à {nom} par e-mail.', { nom })); }} />

          <Panel>
            <PanelHead icon={ShieldHalf} title={t('Protections')} hint={`Vérifiées chaque nuit${conseils ? ` · ${conseils} conseil${conseils > 1 ? 's' : ''}` : ''}`} />
            <ul className="divide-y divide-papier-ligne/70 border-t border-papier-ligne/70">
              {prot.map((p) => (
                <li key={p.titre} className="flex items-start gap-3 px-5 py-3 sm:px-6">
                  {p.ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-valide" aria-label={t('Correct')} /> : <TriangleAlert className="mt-0.5 size-4 shrink-0 text-orange" aria-label={t('À corriger')} />}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">{t(p.titre)}</p>
                    <p className="text-[12.5px] text-encre-doux">{t(p.detail)}</p>
                  </div>
                  {p.lien && <Link to={p.lien.to} className="inline-flex min-h-9 items-center rounded-[10px] bg-white px-3 text-[13px] font-semibold ring-1 ring-inset ring-papier-ligne hover:ring-brand-300">{t(p.lien.label)}</Link>}
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>

      {filtres && (
        <Feuille titre={t('Filtres')} onClose={() => setFiltres(false)} pied={<div className="flex gap-2"><Button variant="secondary" className="flex-1" onClick={() => { setType(''); setEcole(''); setPeriode(7); }}>{t('Effacer')}</Button><Button className="flex-1" onClick={() => setFiltres(false)}>{t('Voir')} {liste.length} {t('événement')}{liste.length > 1 ? 's' : ''}</Button></div>}>
          <div className="grid gap-4 px-4 py-3">{champsFiltres}</div>
        </Feuille>
      )}
      {ev && <FicheEvenement e={ev} onClose={() => setFiche(null)} onBloquerIp={() => setBlocage({ ip: ev.ip, evenement: ev.id })} bloquee={ips.some((a) => a.ip === ev.ip)} />}
      {blocage && <ModalBlocage ip={blocage.ip} evenement={blocage.evenement} onClose={() => setBlocage(null)} />}
      {debloquer && <ModalDeblocage a={debloquer} onClose={() => setDebloquer(null)} />}
    </>
  );
}

/* ------------------------------ Liste ------------------------------ */
function LigneEvenement({ e, onOuvrir }: { e: EvenementSecurite; onOuvrir: () => void }) {
  const grave = e.etat === 'a_verifier';
  return (
    <li>
      <button type="button" onClick={onOuvrir} className={clsx('grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-1 px-5 py-3.5 text-left hover:bg-papier/60 sm:px-6 md:grid-cols-[104px_minmax(0,1.3fr)_minmax(0,1fr)_auto]', grave && 'bg-stylo-50/50 hover:bg-stylo-50')}>
        <span className={clsx('hidden text-[13px] font-semibold chiffres md:block', grave && 'text-stylo-700')}>{quand(e.quand)}</span>
        <span className="min-w-0">
          <span className="block text-[11px] font-bold uppercase tracking-[0.04em] text-encre-pale">{t(TYPES_EV[e.type])}</span>
          <span className={clsx('block text-sm font-semibold', grave && 'text-stylo-700')}>{t(e.titre)}</span>
          <span className="block text-[12.5px] text-encre-doux">{t(e.detail)}</span>
          <span className="mt-0.5 block text-[12.5px] text-encre-doux md:hidden">{e.nom ?? t(e.compte)} · {t(e.ecole)} · {quand(e.quand)}</span>
        </span>
        <span className="hidden min-w-0 md:block">
          <span className="block truncate text-[13px] font-semibold">{e.compte === 'Inconnu' ? t('Inconnu') : e.nom ?? t(e.compte)}</span>
          <span className="block truncate text-[12.5px] text-encre-doux">{t(e.ecole)}</span>
          <span className="block truncate font-mono text-[12px] text-encre-pale">{masquerIp(e.ip)} · {t(e.lieu)}</span>
        </span>
        <span className="flex flex-col items-end gap-1.5">
          <Pill tone={TON_G[e.gravite]}>{t(GRAVITES_EV[e.gravite])}</Pill>
          <Pill tone={TON_E[e.etat]}>{t(ETATS_EV[e.etat])}</Pill>
        </span>
      </button>
    </li>
  );
}

function Double({ dv, rappels, onRappel }: { dv: ReturnType<typeof doubleVerification>; rappels: Record<string, string>; onRappel: (id: number, nom: string) => void }) {
  const barre = (ok: number, total: number) => (
    <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-papier-2" role="progressbar" aria-valuenow={Math.round((ok / total) * 100)} aria-valuemin={0} aria-valuemax={100}>
      <div className={clsx('h-full rounded-full', ok === total ? 'bg-valide' : 'bg-orange')} style={{ width: `${Math.max(3, (ok / total) * 100)}%` }} />
    </div>
  );
  return (
    <Panel>
      <PanelHead icon={KeyRound} title={t('Double vérification')} hint="Comptes à privilèges" action={<Pill tone={dv.ok === dv.total ? 'valide' : 'orange'}>{dv.ok} / {dv.total}</Pill>} />
      <div className="px-5 pb-4 sm:px-6">
        <div className="flex justify-between text-sm"><b>{t('Super Admins')}</b><span className={clsx('font-bold chiffres', dv.superOk ? 'text-valide-700' : 'text-stylo')}>{dv.superOk ? 1 : 0} / 1</span></div>
        {barre(dv.superOk ? 1 : 0, 1)}
        <div className="mt-3 flex justify-between text-sm"><b>{t('Administrateurs d’écoles')}</b><span className={clsx('font-bold chiffres', dv.adminsOk === dv.admins ? 'text-valide-700' : 'text-orange')}>{dv.adminsOk} / {dv.admins}</span></div>
        {barre(dv.adminsOk, dv.admins)}
        <ul className="mt-2 divide-y divide-papier-ligne/70">
          {dv.sans.map((a) => (
            <li key={a.id} className="flex items-center gap-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{t(a.nom)}</p>
                <p className="text-[12.5px] text-encre-doux">{t(a.ecole)} · {a.statut === 'invitation' ? t('compte pas encore activé') : a.statut === 'suspendu' ? t('compte suspendu') : rappels[a.id] ? t('rappel envoyé à {v1}', { v1: heure(rappels[a.id]) }) : t('pas encore activée')}</p>
              </div>
              {a.statut === 'actif' && <Button variant="secondary" size="sm" disabled={!!rappels[a.id]} onClick={() => onRappel(a.id, a.nom)}>{rappels[a.id] ? t('Rappelé') : t('Rappeler')}</Button>}
            </li>
          ))}
        </ul>
        <p className="mt-2 text-[12.5px] text-encre-doux">{t('Obligatoire (Paramètres › Sécurité) : demandée à leur prochaine connexion.')}</p>
      </div>
    </Panel>
  );
}

/* ------------------------------ Fiche ------------------------------ */
function Info({ titre, children }: { titre: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-2 text-sm">
      <dt className="shrink-0 text-encre-doux">{t(titre)}</dt>
      <dd className="min-w-0 text-right">{children}</dd>
    </div>
  );
}
function FicheEvenement({ e, onClose, onBloquerIp, bloquee }: { e: EvenementSecurite; onClose: () => void; onBloquerIp: () => void; bloquee: boolean }) {
  const toast = useToast();
  const [action, setAction] = useState<ActionCompte | 'verifie' | null>(null);
  const inconnu = e.compte === 'Inconnu';
  const moi = e.compte === 'super@franckschool.cm';
  const fini = e.etat === 'traite';
  return (
    <Drawer onClose={onClose} label={t('Événement {id}', { id: e.id })}>
      <header className="flex items-start justify-between gap-3 border-b border-papier-ligne/70 px-5 py-4">
        <div className="min-w-0">
          <p className="text-[12.5px] font-semibold text-encre-pale">{t(e.id)} · {t(TYPES_EV[e.type])}</p>
          <h2 className="text-lg font-bold leading-snug">{t(e.titre)}</h2>
          <div className="mt-2 flex flex-wrap gap-1.5"><Pill tone={TON_G[e.gravite]}>{t(GRAVITES_EV[e.gravite])}</Pill><Pill tone={TON_E[e.etat]}>{t(ETATS_EV[e.etat])}</Pill></div>
        </div>
        <IconButton icon={X} label={t('Fermer')} onClick={onClose} />
      </header>
      <div className="flex-1 overflow-y-auto px-5 py-4">
        <p className="text-sm text-encre-doux">{t(e.detail)}</p>
        <dl className="mt-3 divide-y divide-papier-ligne/70">
          <Info titre={t('Quand')}>{quand(e.quand)}</Info>
          <Info titre={t('Compte')}><b>{t(e.compte)}</b>{e.nom && <span className="block text-[12.5px] text-encre-doux">{t(e.nom)} · {t(e.ecole)}</span>}</Info>
          <Info titre={t('Adresse · lieu')}><span className="font-mono text-[13px]">{masquerIp(e.ip)}</span> · {t(e.lieu)}</Info>
          <Info titre={t('Appareil')}>{t(e.appareil)}{e.appareilNouveau && <b className="text-orange"> {t('· jamais vu')}</b>}</Info>
        </dl>
        {e.essais && (
          <>
            <p className="mt-4 text-sm font-semibold">{t('Les essais')}</p>
            <ul className="mt-1 divide-y divide-dashed divide-papier-ligne">
              {e.essais.map(([h, r], i) => <li key={i} className="flex gap-3 py-1.5 text-[13px]"><b className="w-11 shrink-0 chiffres">{t(h)}</b><span>{t(r)}</span></li>)}
            </ul>
          </>
        )}
        {e.habitude && <p className="mt-3 text-[12.5px] text-encre-doux"><b className="text-encre">{t('Habitude du compte :')}</b> {t(e.habitude)}</p>}
        {e.note && <p className="mt-3 rounded-xl bg-papier px-3.5 py-3 text-sm"><b>{t('Note :')}</b> {t(e.note)}</p>}

        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
          <Button variant="secondary" size="sm" icon={Ban} disabled={bloquee} onClick={onBloquerIp}>{bloquee ? t('Adresse bloquée') : t('Bloquer l’adresse')}</Button>
          <Button variant="secondary" size="sm" icon={Lock} disabled={inconnu || moi} onClick={() => setAction('bloquer')}>{t('Bloquer le compte')}</Button>
          <Button variant="secondary" size="sm" icon={LogOut} disabled={!e.sessions} onClick={() => setAction('sessions')}>{t('Fermer ses sessions')}{e.sessions ? ` (${e.sessions})` : ''}</Button>
          <Button variant="secondary" size="sm" icon={KeyRound} disabled={!e.jetons} onClick={() => setAction('jetons')}>{t('Révoquer ses jetons')}{e.jetons ? ` (${e.jetons})` : ''}</Button>
        </div>
        {(inconnu || moi) && <p className="mt-2 text-[12.5px] text-encre-pale">{inconnu ? t('Aucun compte connu : seule l’adresse peut être bloquée.') : t('Votre propre compte se gère dans « Mon compte ».')}</p>}

        {e.actions.length > 0 && (
          <>
            <p className="mt-5 text-sm font-semibold">{t('Ce qui a été fait')}</p>
            <ol className="mt-1 grid gap-1.5">
              {[...e.actions].reverse().map((a, i) => <li key={i} className="text-[13px]"><b className="chiffres">{quand(a.quand)}</b> · {t(a.texte)} <span className="text-encre-doux">({t(a.par)})</span></li>)}
            </ol>
          </>
        )}
      </div>
      <footer className="flex flex-wrap justify-end gap-2 border-t border-papier-ligne/70 bg-papier/60 px-5 py-4">
        {!inconnu && !moi && <Button variant="secondary" onClick={() => setAction('lien')}>{t('Lien de nouveau mot de passe')}</Button>}
        {e.etat === 'a_verifier' && <Button variant="secondary" onClick={() => { marquerVu(e.id); toast(t('Marqué vu.')); }}>{t('Marquer vu')}</Button>}
        {!fini && <Button icon={CheckCircle2} onClick={() => setAction('verifie')}>{t('Marquer vérifié')}</Button>}
      </footer>
      {action === 'verifie' && <ModalVerifie e={e} onClose={() => setAction(null)} />}
      {action && action !== 'verifie' && <ModalAction e={e} action={action} onClose={() => setAction(null)} />}
    </Drawer>
  );
}

function ChampMotif({ v, set, essai, placeholder }: { v: string; set: (v: string) => void; essai: boolean; placeholder: string }) {
  return (
    <label className="block">
      <span className="field-label">{t('Motif')}</span>
      <input value={v} onChange={(e) => set(e.target.value)} className="field-input" placeholder={t(placeholder)} />
      {essai && !motifOk(v) && <span className="mt-1 block text-[12.5px] font-medium text-stylo-700">{t('5 caractères minimum.')}</span>}
    </label>
  );
}
function ChampMdp({ v, set, essai }: { v: string; set: (v: string) => void; essai: boolean }) {
  return (
    <label className="mt-4 block">
      <span className="field-label">{t('Votre mot de passe')}</span>
      <input type="password" autoComplete="current-password" value={v} onChange={(e) => set(e.target.value)} className="field-input" />
      {essai && !mdpOk(v) && <span className="mt-1 block text-[12.5px] font-medium text-stylo-700">{t('Mot de passe obligatoire.')}</span>}
    </label>
  );
}

function ModalAction({ e, action, onClose }: { e: EvenementSecurite; action: ActionCompte; onClose: () => void }) {
  const toast = useToast();
  const a = ACTIONS[action];
  const [motif, setMotif] = useState('');
  const [mdp, setMdp] = useState('');
  const [prevenir, setPrevenir] = useState(e.ecole !== 'Plateforme');
  const [essai, setEssai] = useState(false);
  const lead: Record<ActionCompte, string> = {
    bloquer: `${e.nom ?? e.compte} ne pourra plus se connecter jusqu’au déblocage (page « Administrateurs d’écoles »). Ses sessions sont fermées.`,
    sessions: 'Tous ses appareils sont déconnectés ; il devra se reconnecter.',
    jetons: 'L’application mobile devra se reconnecter.',
    lien: 'Un lien valable 1 heure part à son adresse e-mail ; ses sessions sont fermées.',
  };
  return (
    <Modal title={t(a.titre)} lead={lead[action]} onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>{t('Annuler')}</Button><Button variant={action === 'bloquer' ? 'danger' : 'primary'} onClick={() => { setEssai(true); if (motifOk(motif) && (!a.mdp || mdpOk(mdp))) { agirSurCompte(e.id, action, motif.trim(), prevenir); onClose(); toast(`${a.fait}.`); } }}>{t(a.titre)}</Button></>}>
      <ChampMotif v={motif} set={setMotif} essai={essai} placeholder={t('Ex. : 5 échecs depuis un appareil inconnu')} />
      {a.mdp && <ChampMdp v={mdp} set={setMdp} essai={essai} />}
      {e.ecole !== 'Plateforme' && (
        <label className="mt-4 flex cursor-pointer items-start gap-2.5 text-sm">
          <input type="checkbox" checked={prevenir} onChange={(x) => setPrevenir(x.target.checked)} className="mt-0.5 size-4 accent-brand-700" /> {t('Prévenir l’administrateur de l’école par e-mail')}
        </label>
      )}
    </Modal>
  );
}

function ModalVerifie({ e, onClose }: { e: EvenementSecurite; onClose: () => void }) {
  const toast = useToast();
  const [note, setNote] = useState('');
  const [essai, setEssai] = useState(false);
  return (
    <Modal title={t('Marquer vérifié')} lead={t(e.titre)} onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>{t('Annuler')}</Button><Button onClick={() => { setEssai(true); if (motifOk(note)) { marquerVerifie(e.id, note.trim()); onClose(); toast(t('Événement vérifié.')); } }}>{t('Marquer vérifié')}</Button></>}>
      <label className="block">
        <span className="field-label">{t('Ce que vous avez constaté ou fait')}</span>
        <textarea value={note} onChange={(x) => setNote(x.target.value)} rows={3} className="field-input min-h-24 py-2.5" placeholder={t('Ex. : appelé la directrice, c’était bien elle sur un nouveau téléphone.')} />
        {essai && !motifOk(note) && <span className="mt-1 block text-[12.5px] font-medium text-stylo-700">{t('Une note de 5 caractères minimum.')}</span>}
      </label>
    </Modal>
  );
}

function ModalBlocage({ ip: ipDepart, evenement, onClose }: { ip?: string; evenement?: string; onClose: () => void }) {
  const toast = useToast();
  const [ip, setIp] = useState(ipDepart ?? '');
  const [heures, setHeures] = useState<number>(24);
  const [motif, setMotif] = useState('');
  const [mdp, setMdp] = useState('');
  const [essai, setEssai] = useState(false);
  const [erreur, setErreur] = useState('');
  const leg = legitimes(ip);
  const duree = DUREES.find((d) => d.v === heures)!.l;
  const valider = () => {
    setEssai(true);
    if (!motifOk(motif) || !mdpOk(mdp)) return;
    const err = bloquerIp({ ip, heures, motif: motif.trim(), evenement });
    if (err) return setErreur(t(err));
    onClose();
    toast(t('Adresse {v1} bloquée{v2}.', { v1: masquerIp(ip.trim()), v2: ` ${heures ? t(duree) : t('définitivement')}` }));
  };
  return (
    <Modal title={t('Bloquer une adresse IP')} lead="Plus aucune page ne répond à cette adresse." onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>{t('Annuler')}</Button><Button variant="danger" icon={Ban} onClick={valider}>{heures ? t('Bloquer {duree}', { duree: t(duree) }) : t('Bloquer toujours')}</Button></>}>
      <label className="block">
        <span className="field-label">{t('Adresse IP')}</span>
        <input value={ip} onChange={(e) => { setIp(e.target.value); setErreur(''); }} inputMode="decimal" className="field-input font-mono" placeholder="102.244.87.31" />
        {(erreur || (essai && !ip.trim())) && <span className="mt-1 block text-[12.5px] font-medium text-stylo-700">{t(erreur) || t('Adresse obligatoire.')}</span>}
      </label>
      <fieldset className="mt-4">
        <legend className="field-label">{t('Durée')}</legend>
        <div className="flex flex-wrap gap-2">
          {DUREES.map((d) => (
            <label key={d.v} className={clsx('inline-flex min-h-10 cursor-pointer items-center rounded-[10px] px-3.5 text-[13.5px] font-semibold ring-inset', heures === d.v ? 'bg-brand-50 text-brand-700 ring-2 ring-brand-700' : 'ring-1 ring-papier-ligne')}>
              <input type="radio" name="duree" className="sr-only" checked={heures === d.v} onChange={() => setHeures(d.v)} /> {t(d.l)}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="mt-4"><ChampMotif v={motif} set={setMotif} essai={essai} placeholder={t('Ex. : essais sur le compte de Saint-Joseph')} /></div>
      <ChampMdp v={mdp} set={setMdp} essai={essai} />
      {leg && <p className="mt-4 flex gap-2 rounded-xl bg-orange-50 px-3.5 py-3 text-[13px] text-[#6B3A00]"><TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {leg.n} {t('personnes de')} {t(leg.ecole)} {t('se sont connectées depuis cette adresse cette semaine : elles seront bloquées aussi.')}</p>}
    </Modal>
  );
}

function ModalDeblocage({ a, onClose }: { a: AdresseBloquee; onClose: () => void }) {
  const toast = useToast();
  const [motif, setMotif] = useState('');
  const [essai, setEssai] = useState(false);
  return (
    <Modal title={t('Débloquer {v1} ?', { v1: masquerIp(a.ip) })} lead={`${a.auto ? 'Bloquée automatiquement' : `Bloquée par ${a.par}`} · ${a.motif}`} onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>{t('Annuler')}</Button><Button onClick={() => { setEssai(true); if (motifOk(motif)) { debloquerIp(a.ip, motif.trim()); onClose(); toast(t('Adresse {v1} débloquée.', { v1: masquerIp(a.ip) })); } }}>{t('Débloquer')}</Button></>}>
      <ChampMotif v={motif} set={setMotif} essai={essai} placeholder={t('Ex. : adresse partagée par une école, erreur')} />
    </Modal>
  );
}
