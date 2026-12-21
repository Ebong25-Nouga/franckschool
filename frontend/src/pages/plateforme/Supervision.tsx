import { localeDates } from '../../lib/langue';
import clsx from 'clsx';
import type { LucideIcon } from 'lucide-react';
import { AlertTriangle, CheckCircle2, ChevronRight, Cpu, Database, Hammer, Inbox, ListChecks, Plug, RefreshCw, Server, Siren, Timer, X } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button, Drawer, Figure, IconButton, Modal, PageHeader, Panel, PanelHead, Pill, Segmented, useToast } from '../../components/kit';
import { maintenant } from '../../lib/horloge';
import { lireParametres } from '../../lib/parametres';
import {
  ERREURS, GRAVITES, SENS_CODES, STATUTS, clore, fermableAlaMain, incidentsActifs, incidentsResolus, lireSupervision, mesures, prendreEnCharge, relancerTravail, services, sigle, taches,
  type Incident,
} from '../../lib/supervision';
import { t } from '@/lib/langue';

/**
 * Supervision technique (cahier Super Admin, section 11 ; maquette validée le 03/12).
 * Tout se rafraîchit chaque minute ; « Actualiser » le fait tout de suite.
 */
const heure = (iso: string) => new Date(iso).toLocaleTimeString(localeDates(), { hour: '2-digit', minute: '2-digit' });
function moment(iso: string) {
  const d = new Date(iso);
  return d.toDateString() === maintenant().toDateString() ? heure(iso) : `${d.toLocaleDateString(localeDates(), { day: '2-digit', month: '2-digit' })} ${heure(iso)}`;
}
function duree(a: string, b: string) {
  const min = Math.max(1, Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60000));
  return min < 60 ? `${min} min` : min < 48 * 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}` : `${Math.round(min / 1440)} jours`;
}
const TON_STATUT = { ouvert: 'stylo', suivi: 'orange', resolu: 'valide' } as const;
const TON_ETAT = { ok: 'valide', ko: 'stylo', alerte: 'orange' } as const;

export default function Supervision() {
  const toast = useToast();
  const [graine, setGraine] = useState(1);
  const [vu, setVu] = useState(() => maintenant().getTime());
  const [, tic] = useState(0);
  const [etat, setEtat] = useState(lireSupervision);
  const [vue, setVue] = useState<'actifs' | 'resolus'>('actifs');
  const [fiche, setFiche] = useState<string | null>(null);
  const [relance, setRelance] = useState<string[]>([]);

  const actualiser = () => {
    setGraine((g) => g + 1);
    setVu(maintenant().getTime());
    setEtat(lireSupervision());
  };
  useEffect(() => {
    const tv = setInterval(actualiser, 60000);
    const s = setInterval(() => tic((x) => x + 1), 5000);
    const f = () => setEtat(lireSupervision());
    window.addEventListener('fs:compteurs', f);
    return () => {
      clearInterval(tv);
      clearInterval(s);
      window.removeEventListener('fs:compteurs', f);
    };
  }, []);

  const m = mesures(graine);
  const actifs = incidentsActifs(etat);
  const resolus = incidentsResolus(etat);
  const svc = services();
  const tch = taches();
  const depuis = Math.max(0, Math.round((maintenant().getTime() - vu) / 1000));
  const maintenance = lireParametres().options.maintenance;
  const incident = fiche ? etat.incidents.find((i) => i.id === fiche) : undefined;

  const relancer = (id: string, nom: string) => {
    setRelance((r) => [...r, id]);
    setTimeout(() => {
      relancerTravail(id);
      setRelance((r) => r.filter((x) => x !== id));
      setEtat(lireSupervision());
      toast(t('{nom} : refait avec succès.', { nom }));
    }, 1600);
  };

  return (
    <>
      <PageHeader
        title={t('Supervision technique')}
        lead={<>{t('L’état de la plateforme en direct · mis à jour')} {depuis < 5 ? t('à l’instant') : t('il y a {v1}', { v1: depuis < 60 ? `${depuis} s` : `${Math.round(depuis / 60)} min` })}</>}
        actions={
          <>
            <Link to="/plateforme/parametres?rubrique=options" className="inline-flex min-h-11 items-center gap-2 rounded-[10px] bg-white px-4 text-sm font-semibold text-encre ring-1 ring-inset ring-papier-ligne hover:bg-brand-50/40 hover:ring-brand-300">
              <Hammer className="size-4" aria-hidden /> {t('Mode maintenance')}{maintenance && <Pill tone="orange">{t('Actif')}</Pill>}
            </Link>
            <Button variant="secondary" icon={RefreshCw} onClick={() => { actualiser(); toast(t('Mesures actualisées.')); }}>{t('Actualiser')}</Button>
          </>
        }
      />

      <Etat actifs={actifs} onVoir={() => { setVue('actifs'); document.getElementById('incidents')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }} />

      <div className="mt-5 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Panel className="p-4 sm:p-5"><Figure label={t('Disponibilité (30 jours)')} value={`${m.disponibilite.toLocaleString('fr-FR')} %`} tone="valide" detail={`${m.arretMin} min d’arrêt · objectif ${m.objectif.toLocaleString('fr-FR')} %`} /></Panel>
        <Panel className="p-4 sm:p-5">
          <Figure label={t('Temps de réponse moyen')} value={`${m.reponseMs} ms`} detail={<span className="hidden sm:inline">{t('24 h · pic')} {Math.max(...m.courbe.map((c) => c.ms))} {t('ms à')} {String(m.courbe.reduce((a, c) => (c.ms > a.ms ? c : a)).heure).padStart(2, '0')}:00</span>} />
          <Courbe points={m.courbe} />
        </Panel>
        <Panel className="p-4 sm:p-5"><Figure label={t('Erreurs (24 h)')} value={String(m.erreurs24h)} detail={`${m.partErreurs} % des requêtes · ${m.erreursGraves} graves`} /></Panel>
        <Panel className="p-4 sm:p-5"><Figure label={t('Connectés maintenant')} value={String(m.connectes)} detail={`dans ${m.ecolesConnectees} écoles · 1 Super Admin`} /></Panel>
      </div>

      <div className="mt-5 grid grid-cols-1 items-start gap-5 md:grid-cols-2 xl:grid-cols-6 [&>*]:min-w-0">
        {/* Sur téléphone, les incidents ouverts passent juste après les chiffres */}
        <Panel className="order-first md:order-none md:col-span-2 xl:col-span-3 xl:row-start-2 xl:col-start-4">
          <div id="incidents" className="scroll-mt-24" />
          <PanelHead icon={Siren} title={t('Incidents')} hint="Créés automatiquement ; on les ferme avec une note." action={<Segmented label={t('Incidents')} value={vue} onChange={setVue} options={[{ value: 'actifs', label: 'Ouverts', count: actifs.length }, { value: 'resolus', label: 'Résolus' }]} />} />
          <ul className="divide-y divide-papier-ligne/70 border-t border-papier-ligne/70">
            {(vue === 'actifs' ? actifs : resolus.slice(0, 6)).map((i) => <LigneIncident key={i.id} i={i} onOuvrir={() => setFiche(i.id)} />)}
          </ul>
          {vue === 'actifs' && actifs.length === 0 && (
            <p className="flex items-center gap-2 border-t border-papier-ligne/70 px-5 py-6 text-sm text-encre-doux sm:px-6"><CheckCircle2 className="size-5 text-valide" aria-hidden /> {t('Aucun incident ouvert.')}</p>
          )}
        </Panel>

        <Panel className="xl:col-span-2">
          <PanelHead icon={Server} title={t('Serveur')} hint="VPS · 4 processeurs · 8 Go · Ubuntu 24.04" action={<Pill tone={m.cpu > 85 ? 'stylo' : 'valide'}>{t('Normal')}</Pill>} />
          <div className="grid gap-4 px-5 pb-5 sm:px-6">
            <Jauge titre={t('Processeur')} valeur={m.cpu} detail={`Charge moyenne ${m.charge} sur 4`} />
            <Jauge titre={t('Mémoire')} valeur={m.memoire} detail={`${((m.memoire / 100) * m.memoireGo).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Go sur ${m.memoireGo} Go`} />
            <Jauge titre={t('Disque')} valeur={m.disque} detail={`${m.disqueGo[0]} Go sur ${m.disqueGo[1]} Go · fichiers des écoles ${m.fichiersGo} Go`} />
            <p className="text-[12.5px] text-encre-doux">{t('Allumé depuis')} {m.allumeJours} {t('jours · PHP 8.3 · Laravel')}</p>
          </div>
        </Panel>

        <Panel className="xl:col-span-2">
          <PanelHead icon={Database} title={t('Base de données')} hint={`MySQL 8.0 · ${m.bd.taille}`} action={<Pill tone="valide">{t('Disponible')}</Pill>} />
          <div className="px-5 pb-5 sm:px-6">
            <Jauge titre={t('Connexions')} valeur={(m.bd.connexions / m.bd.max) * 100} texte={`${m.bd.connexions} / ${m.bd.max}`} detail="Ouvertes en ce moment" />
            <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3">
              <Chiffre titre={t('Temps moyen')} valeur={`${m.bd.moyenneMs} ms`} />
              <Chiffre titre={t('Requêtes lentes (24 h)')} valeur={String(m.bd.lentes)} ton={m.bd.lentes ? 'orange' : undefined} />
              <Chiffre titre={t('Erreurs (24 h)')} valeur={String(m.bd.erreurs)} />
              <Chiffre titre={t('Plus grosse table')} valeur={m.bd.grosse} petit />
            </dl>
          </div>
        </Panel>

        <Panel className="md:col-span-2 xl:col-span-2">
          <PanelHead icon={Inbox} title={t('File d’attente')} hint="Travaux faits en arrière-plan (PDF, e-mails, SMS)" action={etat.echecs.length ? <Pill tone="orange">{etat.echecs.length} {t('échec')}{etat.echecs.length > 1 ? 's' : ''}</Pill> : <Pill tone="valide">{t('Normal')}</Pill>} />
          <div className="px-5 pb-4 sm:px-6">
            <dl className="grid grid-cols-3 gap-3">
              <Chiffre titre={t('En attente')} valeur={String(m.enAttente)} />
              <Chiffre titre={t('Faits (24 h)')} valeur={etat.faits.toLocaleString('fr-FR')} />
              <Chiffre titre={t('Échoués')} valeur={String(etat.echecs.length)} ton={etat.echecs.length ? 'stylo' : undefined} />
            </dl>
            <ul className="mt-3 divide-y divide-papier-ligne/70 border-t border-papier-ligne/70">
              {etat.echecs.map((tv) => (
                <li key={tv.id} className="flex items-center gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">{t(tv.nom)}</p>
                    <p className="text-[12.5px] text-encre-doux">{t(tv.ecole)} · {heure(tv.quand)} · {tv.erreur.toLowerCase()} ({tv.essais} {t('essais)')}</p>
                  </div>
                  <Button variant="secondary" size="sm" icon={RefreshCw} disabled={relance.includes(tv.id)} onClick={() => relancer(tv.id, tv.nom)} className={clsx(relance.includes(tv.id) && '[&>svg]:animate-spin')}>
                    {relance.includes(tv.id) ? t('En cours…') : t('Relancer')}
                  </Button>
                </li>
              ))}
              {!etat.echecs.length && <li className="py-3 text-[13px] text-encre-doux">{t('Aucun travail échoué.')}</li>}
            </ul>
          </div>
        </Panel>

        <Panel className="md:col-span-2 xl:col-span-3 xl:row-start-2">
          <PanelHead icon={Plug} title={t('Services extérieurs')} hint="Paiement, e-mail, SMS, IA, stockage · vérifiés il y a 4 min" />
          <ul className="divide-y divide-papier-ligne/70 border-t border-papier-ligne/70">
            {svc.map((s) => (
              <li key={s.code} className="flex items-center gap-3 px-5 py-3 sm:px-6">
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-papier-2 text-[10px] font-extrabold text-encre-doux" aria-hidden>{sigle(s.code)}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{t(s.nom)}</p>
                  <p className="truncate text-[12.5px] text-encre-doux">{t(s.sous)}</p>
                </div>
                <Pill tone={TON_ETAT[s.etat]}>{t(s.etatTexte)}</Pill>
                <span className="hidden w-14 text-right text-[13px] text-encre-doux chiffres sm:block">{t(s.temps)}</span>
              </li>
            ))}
          </ul>
          <p className="border-t border-papier-ligne/70 px-5 py-3 text-[12.5px] text-encre-doux sm:px-6">{t('Clés et réglages :')} <Link to="/plateforme/parametres?rubrique=integrations" className="font-semibold text-brand-700 hover:underline">{t('Paramètres › Intégrations')}</Link></p>
        </Panel>

        <Panel className="md:col-span-2 xl:col-span-3">
          <PanelHead icon={Timer} title={t('Tâches automatiques')} hint={`${tch.length} tâches planifiées`} />
          <ul className="divide-y divide-papier-ligne/70 border-t border-papier-ligne/70">
            {tch.map((tv) => (
              <li key={tv.nom} className={clsx('flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-3 sm:px-6', tv.statut === 'echouee' && 'bg-stylo-50/50')}>
                <div className="min-w-0 flex-1">
                  <p className={clsx('text-sm font-semibold', tv.statut === 'echouee' && 'text-stylo-700')}>{tv.lien ? <Link to={tv.lien} className="hover:underline">{t(tv.nom)}</Link> : t(tv.nom)}</p>
                  <p className="text-[12.5px] text-encre-doux">{t(tv.quand)} · <span className="sm:hidden">{t(tv.dernier)}</span><span className="hidden sm:inline">{t('dernier passage :')} {t(tv.dernier)}</span></p>
                </div>
                <Pill tone={tv.statut === 'echouee' ? 'stylo' : tv.statut === 'en_cours' ? 'encre' : 'valide'}>{tv.statut === 'echouee' ? t('Échouée') : tv.statut === 'en_cours' ? t('En cours') : t('Réussie')}</Pill>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel className="md:col-span-2 xl:col-span-3">
          <PanelHead icon={AlertTriangle} title={t('Erreurs de l’application')} hint="24 dernières heures, par code" />
          <ul className="divide-y divide-papier-ligne/70 border-t border-papier-ligne/70">
            {ERREURS.map((e) => (
              <li key={e.code} className="flex items-center gap-3 px-5 py-3 sm:px-6">
                <Pill tone={e.code >= 500 ? 'stylo' : e.code === 404 ? 'neutre' : 'orange'}>{e.code}</Pill>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{t(e.quoi)}</p>
                  <p className="truncate font-mono text-[12px] text-encre-pale">{t(e.route)}</p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-bold chiffres">{e.fois}{t('×')}</p>
                  <p className="text-[12px] text-encre-doux">{t(e.derniere)}</p>
                </div>
              </li>
            ))}
          </ul>
          <p className="border-t border-papier-ligne/70 px-5 py-3 text-[12.5px] text-encre-doux sm:px-6">{Object.entries(SENS_CODES).map(([c, t]) => `${c} = ${t}`).join(' · ')}</p>
        </Panel>
      </div>

      {incident && <FicheIncident i={incident} onClose={() => setFiche(null)} onChange={() => setEtat(lireSupervision())} />}
    </>
  );
}

/* ------------------------------ Morceaux ------------------------------ */
function Etat({ actifs, onVoir }: { actifs: Incident[]; onVoir: () => void }) {
  const n = actifs.length;
  if (!n)
    return (
      <div className="flex items-center gap-3 rounded-xl2 bg-valide-50 px-4 py-3.5 text-sm text-valide-700 ring-1 ring-inset ring-valide/20 sm:px-5" role="status">
        <CheckCircle2 className="size-5 shrink-0" aria-hidden /> <span><b>{t('Tout fonctionne normalement.')}</b> {t('Aucun incident ouvert.')}</span>
      </div>
    );
  const critique = actifs.some((i) => i.gravite === 'critique');
  return (
    <div className={clsx('flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl2 px-4 py-3.5 text-sm ring-1 ring-inset sm:px-5', critique ? 'bg-orange-50 text-[#6B3A00] ring-orange/25' : 'bg-orange-50 text-[#6B3A00] ring-orange/20')} role="status">
      <span className="relative flex size-3 shrink-0" aria-hidden><span className="absolute inset-0 animate-ping rounded-full bg-orange/40" /><span className="relative size-3 rounded-full bg-orange" /></span>
      <span className="min-w-0 flex-1">
        <b>{t('La plateforme fonctionne, avec')} {n} {t('problème')}{n > 1 ? 's' : ''} {t('ouvert')}{n > 1 ? 's' : ''}.</b>
        <span className="hidden sm:inline"> {t('Les écoles peuvent travailler ·')} {actifs.map((i) => i.titre.toLowerCase()).join(' · ')}.</span>
      </span>
      <Button variant="secondary" size="sm" onClick={onVoir} className="w-full sm:w-auto">{t('Voir les incidents')}</Button>
    </div>
  );
}

function Courbe({ points }: { points: { heure: number; ms: number }[] }) {
  const max = Math.max(...points.map((p) => p.ms));
  return (
    <div className="mt-3 flex h-10 items-end gap-[3px]" role="img" aria-label={t('Temps de réponse heure par heure, de {ms} à {ms2} ms, pic {max} ms', { ms: points[0].ms, ms2: points[points.length - 1].ms, max })}>
      {points.map((p, i) => (
        <span key={i} title={t('{v1}:00 · {ms} ms', { v1: String(p.heure).padStart(2, '0'), ms: p.ms })} className={clsx('flex-1 rounded-t-[3px]', p.ms > 400 ? 'bg-orange' : 'bg-brand-200')} style={{ height: `${Math.max(12, (p.ms / max) * 100)}%` }} />
      ))}
    </div>
  );
}

function Jauge({ titre, valeur, detail, texte }: { titre: string; valeur: number; detail: string; texte?: string }) {
  const v = Math.round(valeur);
  const ton = v >= 85 ? 'bg-stylo' : v >= 70 ? 'bg-orange' : 'bg-brand-700';
  return (
    <div>
      <div className="flex justify-between text-sm"><b>{t(titre)}</b><span className="chiffres">{texte ?? `${v} %`}</span></div>
      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-papier-2" role="progressbar" aria-label={t(titre)} aria-valuenow={v} aria-valuemin={0} aria-valuemax={100}>
        <div className={clsx('h-full rounded-full transition-[width] duration-500', ton)} style={{ width: `${Math.max(3, v)}%` }} />
      </div>
      <p className="mt-1 text-[12.5px] text-encre-doux">{t(detail)}</p>
    </div>
  );
}

function Chiffre({ titre, valeur, ton, petit }: { titre: string; valeur: string; ton?: 'orange' | 'stylo'; petit?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12.5px] text-encre-doux">{t(titre)}</dt>
      <dd className={clsx('mt-0.5 font-display font-bold chiffres', petit ? 'text-[15px]' : 'text-[22px] leading-tight', ton === 'orange' && 'text-orange', ton === 'stylo' && 'text-stylo')}>{t(valeur)}</dd>
    </div>
  );
}

function LigneIncident({ i, onOuvrir }: { i: Incident; onOuvrir: () => void }) {
  return (
    <li>
      <button type="button" onClick={onOuvrir} className="flex w-full cursor-pointer items-center gap-3 px-5 py-3.5 text-left hover:bg-papier/60 sm:px-6">
        <span className="w-[84px] shrink-0"><Pill tone={TON_STATUT[i.statut]}>{i.statut === 'suivi' ? t('Suivi') : t(STATUTS[i.statut])}</Pill></span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">{t(i.titre)}</span>
          <span className="block text-[12.5px] text-encre-doux">
            {i.statut === 'resolu' ? `${moment(i.debut)} → ${heure(i.fin!)} (${duree(i.debut, i.fin!)})${i.note ? ` · ${i.note}` : ''}` : t('Depuis {v1} · {v2}', { v1: moment(i.debut), v2: i.statut === 'suivi' ? `pris en charge par ${i.par}` : i.detail.toLowerCase() })}
          </span>
        </span>
        <ChevronRight className="size-4 shrink-0 text-encre-pale" aria-hidden />
      </button>
    </li>
  );
}

function Info({ titre, children }: { titre: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-2.5 text-sm">
      <dt className="text-encre-doux">{t(titre)}</dt>
      <dd className="text-right font-medium">{children}</dd>
    </div>
  );
}

function FicheIncident({ i, onClose, onChange }: { i: Incident; onClose: () => void; onChange: () => void }) {
  const toast = useToast();
  const [cloture, setCloture] = useState(false);
  const [note, setNote] = useState('');
  const [essai, setEssai] = useState(false);
  const fermable = fermableAlaMain(i);
  const Icone: LucideIcon = i.statut === 'resolu' ? CheckCircle2 : Siren;
  return (
    <Drawer onClose={onClose} label={t('Incident {id}', { id: i.id })}>
      <header className="flex items-start justify-between gap-3 border-b border-papier-ligne/70 px-5 py-4">
        <div className="flex min-w-0 items-start gap-3">
          <span className={clsx('grid size-10 shrink-0 place-items-center rounded-xl', i.statut === 'resolu' ? 'bg-valide-50 text-valide-700' : 'bg-stylo-50 text-stylo')}><Icone className="size-5" aria-hidden /></span>
          <div className="min-w-0">
            <p className="text-[12.5px] font-semibold text-encre-pale">{t(i.id)}</p>
            <h2 className="text-lg font-bold leading-snug">{t(i.titre)}</h2>
          </div>
        </div>
        <IconButton icon={X} label={t('Fermer')} onClick={onClose} />
      </header>
      <div className="flex-1 overflow-y-auto px-5 py-4">
        <div className="flex flex-wrap gap-2">
          <Pill tone={TON_STATUT[i.statut]}>{t(STATUTS[i.statut])}</Pill>
          <Pill tone={i.gravite === 'critique' ? 'stylo' : i.gravite === 'haute' ? 'orange' : 'neutre'} dot={false}>{t('Gravité :')} {t(GRAVITES[i.gravite])}</Pill>
        </div>
        <p className="mt-3 text-sm text-encre-doux">{t(i.detail)}</p>
        <dl className="mt-3 divide-y divide-papier-ligne/70">
          <Info titre={t('Début')}>{moment(i.debut)}</Info>
          <Info titre={i.statut === 'resolu' ? t('Durée') : t('Depuis')}>{duree(i.debut, i.fin ?? maintenant().toISOString())}</Info>
          {i.fin && <Info titre={t('Fin')}>{moment(i.fin)}</Info>}
          {i.par && <Info titre={i.statut === 'resolu' ? t('Fermé par') : t('Pris en charge par')}>{t(i.par)}</Info>}
        </dl>
        {i.note && <p className="mt-3 rounded-xl bg-papier px-3.5 py-3 text-sm"><b>{t('Note :')}</b> {t(i.note)}</p>}
        {i.statut !== 'resolu' && !fermable && (
          <p className="mt-3 flex gap-2 rounded-xl bg-brand-50/60 px-3.5 py-3 text-[13px] text-brand-800"><ListChecks className="mt-0.5 size-4 shrink-0" aria-hidden /> {t('Cet incident se ferme tout seul quand le problème est réglé')}{i.lien ? t(' (bouton ci-dessous)') : ''}.</p>
        )}
      </div>
      <footer className="flex flex-wrap justify-end gap-2 border-t border-papier-ligne/70 bg-papier/60 px-5 py-4">
        {i.lien && <Link to={i.lien.to} className="inline-flex min-h-11 items-center gap-2 rounded-[10px] bg-white px-4 text-sm font-semibold ring-1 ring-inset ring-papier-ligne hover:ring-brand-300">{i.lien.label === 'Voir' ? t('Ouvrir la page') : t(i.lien.label)}</Link>}
        {i.statut === 'ouvert' && <Button variant="secondary" icon={Cpu} onClick={() => { prendreEnCharge(i.id); onChange(); toast(t('Incident pris en charge.')); }}>{t('Prendre en charge')}</Button>}
        {i.statut !== 'resolu' && fermable && <Button icon={CheckCircle2} onClick={() => setCloture(true)}>{t('Marquer résolu')}</Button>}
      </footer>
      {cloture && (
        <Modal title={t('Marquer l’incident résolu')} lead={t(i.titre)} onClose={() => setCloture(false)} footer={<><Button variant="secondary" onClick={() => setCloture(false)}>{t('Annuler')}</Button><Button onClick={() => { setEssai(true); if (note.trim().length >= 5) { clore(i.id, note.trim()); setCloture(false); onChange(); toast(t('Incident résolu.')); } }}>{t('Marquer résolu')}</Button></>}>
          <label className="block">
            <span className="field-label">{t('Ce qui a été fait')}</span>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} className="field-input min-h-24 py-2.5" placeholder={t('Ex. : index ajouté, service redémarré…')} />
            {essai && note.trim().length < 5 && <span className="mt-1 block text-[12.5px] font-medium text-stylo-700">{t('Une note de 5 caractères minimum.')}</span>}
          </label>
        </Modal>
      )}
    </Drawer>
  );
}
