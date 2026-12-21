import { localeDates } from '../../lib/langue';
import clsx from 'clsx';
import {
  ArrowLeft, ArrowRight, BellRing, Building2, CheckCircle2, ChevronRight, Clock3, CreditCard, Globe2, ImagePlus, KeyRound, Loader2, Lock, Mail, Pencil, Plug, PlugZap, RotateCcw, Send, ShieldCheck,
  ToggleRight, Trash2, TriangleAlert, X, type LucideIcon,
} from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useSearchParams } from 'react-router-dom';
import { Button, Drawer, IconButton, Modal, PageHeader, Panel, Segmented, useToast } from '../../components/kit';
import { ErreurApi, MODE_API } from '../../lib/api';
import { chargerContact, enregistrerContact } from '../../lib/etablissementsServeur';
import { maintenant } from '../../lib/horloge';
import { noterJournal } from '../../lib/journal';
import { CATEGORIES, PRIORITES, renvoyerSmsEchoues, type CategorieNotif, type Priorite } from '../../lib/notifications';
import {
  DEFAUT_MODELES, EXEMPLES_VARIABLES, LIBELLES, SENSIBLES, avecValeur, differences, ecrireIntegrations, ecrireParametres, lireIntegrations, lireParametres, remplir, texteValeur, valeur,
  type Integration, type ModeleEmail, type Parametres as P,
} from '../../lib/parametres';
import { PaiementEnLigneEcole } from '../direction/PaiementEnLigneEcole';
import { ICONES } from './Notifications';
import { t } from '@/lib/langue';

/**
 * Paramètres généraux de la plateforme (cahier Super Admin, section 21 ; maquette validée le 03/12).
 * 7 rubriques. On modifie librement ; une barre en bas compte les changements non enregistrés.
 * Les réglages « sensibles » demandent un motif et le mot de passe ; tout est noté au journal (avant / après).
 * Les réglages des formules restent dans « Formules et tarifs », ceux de l'IA dans « Intelligence artificielle ».
 */

type Rubrique = 'general' | 'regional' | 'notifications' | 'securite' | 'conservation' | 'integrations' | 'enligne' | 'options';
const RUBRIQUES: { id: Rubrique; label: string; sous: string; icon: LucideIcon }[] = [
  { id: 'general', label: 'Général', sous: 'Nom, logo, coordonnées', icon: Building2 },
  { id: 'regional', label: 'Régional', sous: 'Langue, heure, date, devise', icon: Globe2 },
  { id: 'notifications', label: 'Notifications et e-mails', sous: 'Qui reçoit quoi, modèles', icon: BellRing },
  { id: 'securite', label: 'Sécurité et sessions', sous: 'Mots de passe, connexions', icon: ShieldCheck },
  { id: 'conservation', label: 'Conservation', sous: 'Journaux et sauvegardes', icon: Clock3 },
  { id: 'integrations', label: 'Intégrations', sous: 'MTN, Orange, e-mail, SMS', icon: Plug },
  // Mode serveur seulement : la démonstration reste identique (lot 8b).
  ...(MODE_API ? [{ id: 'enligne' as const, label: 'Paiement en ligne', sous: 'Clés Nelsius des abonnements', icon: CreditCard }] : []),
  { id: 'options', label: 'Options', sous: 'Fonctions activables', icon: ToggleRight },
];

const dateHeure = (iso: string) => new Date(iso).toLocaleString(localeDates(), { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(/,? /, ` ${t('à')} `);
const depuis = (iso: string) => {
  const min = Math.max(0, Math.round((maintenant().getTime() - new Date(iso).getTime()) / 60000));
  return min < 1 ? 'à l’instant' : min < 60 ? `il y a ${min} min` : min < 1440 ? `il y a ${Math.round(min / 60)} h` : dateHeure(iso);
};
const emailValide = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e.trim());

export default function Parametres() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const brute = params.get('rubrique') as Rubrique | null;
  const rubrique: Rubrique = RUBRIQUES.some((r) => r.id === brute) ? brute! : 'general';
  const choisie = !!brute && RUBRIQUES.some((r) => r.id === brute); // sur téléphone : liste des rubriques tant qu'aucune n'est choisie
  const [enregistre, setEnregistre] = useState<P>(lireParametres);
  const [brouillon, setBrouillon] = useState<P>(enregistre);
  const [confirmer, setConfirmer] = useState(false);
  const diffs = differences(enregistre, brouillon);

  // Mode serveur : « Téléphone / WhatsApp » est gardé sur le serveur (clé contact.whatsapp).
  // C'est le numéro où arrivent les demandes de démonstration de la page d'accueil (décision 091).
  useEffect(() => {
    if (!MODE_API) return;
    chargerContact()
      .then((n) => {
        const avec = (p: P) => ({ ...p, general: { ...p.general, telephone: n ?? '' } });
        setEnregistre(avec);
        setBrouillon(avec);
      })
      .catch(() => toast(t('Numéro WhatsApp indisponible : rechargez la page.')));
  }, [toast]);

  const aller = (r: Rubrique | null) => {
    setParams((p) => {
      if (r) p.set('rubrique', r);
      else p.delete('rubrique');
      return p;
    });
    window.scrollTo({ top: 0 });
  };
  const set = (chemin: string, v: unknown) => setBrouillon((b) => avecValeur(b, chemin, v));
  const mod = (chemin: string) => diffs.includes(chemin);

  // Prévenir avant de quitter l'onglet avec des changements non enregistrés
  useEffect(() => {
    if (!diffs.length) return;
    const f = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', f);
    return () => window.removeEventListener('beforeunload', f);
  }, [diffs.length]);

  const erreurs: Record<string, string> = {};
  if (!brouillon.general.nom.trim()) erreurs['general.nom'] = 'Le nom est obligatoire.';
  if (!emailValide(brouillon.general.email)) erreurs['general.email'] = 'Adresse e-mail invalide.';
  if (brouillon.general.telephone.replace(/\D/g, '').length < 9) erreurs['general.telephone'] = 'Numéro incomplet.';
  if (!/<[^\s@]+@[^\s@]+\.[^\s@]+>$/.test(brouillon.expediteur.trim())) erreurs.expediteur = 'Format attendu : Nom <adresse@domaine.cm>';

  const enregistrer = async (motif?: string) => {
    if (MODE_API && diffs.includes('general.telephone')) {
      try {
        await enregistrerContact(brouillon.general.telephone.trim());
      } catch (e) {
        return toast(e instanceof ErreurApi ? t(e.premier) : t('Le numéro WhatsApp n’a pas été enregistré.'));
      }
    }
    const quand = maintenant().toISOString();
    for (const c of diffs) {
      if (c === 'regles') {
        const changees = (Object.keys(CATEGORIES) as CategorieNotif[]).filter((k) => JSON.stringify(enregistre.regles[k]) !== JSON.stringify(brouillon.regles[k]));
        noterJournal({ ecole: 'Plateforme', categorie: 'parametre', action: 'Paramètre modifié', detail: `Règles d’envoi des notifications : ${changees.map((k) => CATEGORIES[k].label).join(', ')}`, infos: changees.map((k) => [CATEGORIES[k].label, regleTexte(brouillon.regles[k])] as [string, string]) });
        continue;
      }
      const avant = texteValeur(c, valeur(enregistre, c));
      const apres = texteValeur(c, valeur(brouillon, c));
      noterJournal({
        ecole: 'Plateforme', categorie: 'parametre', action: 'Paramètre modifié', detail: `${LIBELLES[c]} : ${avant} → ${apres}`, sensible: SENSIBLES.has(c),
        infos: [['Avant', avant], ['Après', apres], ...(motif && SENSIBLES.has(c) ? [['Motif', motif] as [string, string]] : [])],
      });
    }
    const p = { ...brouillon, modifieLe: quand, modifiePar: 'Franck Ebong' };
    ecrireParametres(p);
    setEnregistre(p);
    setBrouillon(p);
    setConfirmer(false);
    toast(diffs.length > 1 ? t('{length} modifications enregistrées et notées au journal.', { length: diffs.length }) : t('1 modification enregistrée et notée au journal.'));
  };
  const demanderEnregistrement = () => {
    const premiere = Object.keys(erreurs)[0];
    if (premiere) {
      const r = premiere === 'expediteur' ? 'notifications' : 'general';
      if (r !== rubrique || !choisie) aller(r);
      return toast(t('À corriger avant d’enregistrer : {v1}', { v1: erreurs[premiere] }));
    }
    if (diffs.some((c) => SENSIBLES.has(c))) setConfirmer(true);
    else void enregistrer();
  };

  const rub = RUBRIQUES.find((r) => r.id === rubrique)!;
  const commun = { b: brouillon, set, mod, erreurs };

  return (
    <div className={clsx(diffs.length > 0 && 'pb-24')}>
      <PageHeader title={t('Paramètres')} lead="Les réglages communs à toute la plateforme. Chaque changement est enregistré dans le journal." />

      <div className="grid items-start gap-6 md:grid-cols-[220px_minmax(0,1fr)] lg:grid-cols-[240px_minmax(0,1fr)] xl:grid-cols-[256px_minmax(0,1fr)]">
        {/* Rubriques : liste plein écran sur téléphone, colonne fixe à partir de la tablette */}
        <nav aria-label={t('Rubriques des paramètres')} className={clsx('md:sticky md:top-24', choisie && 'hidden md:block')}>
          <Panel className="p-1.5 md:p-2">
            <ul className="divide-y divide-papier-ligne/70 md:divide-y-0">
              {RUBRIQUES.map((r) => {
                const actif = r.id === rubrique;
                const n = diffs.filter((d) => rubriqueDe(d) === r.id).length;
                return (
                  <li key={r.id}>
                    <button
                      onClick={() => aller(r.id)}
                      aria-current={actif ? 'page' : undefined}
                      className={clsx(
                        'flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-3 text-left transition-colors md:py-2.5',
                        actif ? 'md:bg-brand-50 md:text-brand-800' : 'hover:bg-papier',
                      )}
                    >
                      <r.icon className={clsx('size-[18px] shrink-0', actif ? 'md:text-brand-700' : 'text-encre-pale')} aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className="block text-[14.5px] font-semibold leading-tight md:text-[14px]">{t(r.label)}</span>
                        <span className="mt-0.5 block truncate text-[12.5px] text-encre-doux md:text-[12px]">{t(r.sous)}</span>
                      </span>
                      {n > 0 && <span className="grid size-5 place-items-center rounded-full bg-brand-700 text-[11px] font-bold text-white" aria-label={t('{n} modification{v2}', { n, v2: n > 1 ? 's' : '' })}>{n}</span>}
                      <ChevronRight className="size-4 shrink-0 text-encre-pale md:hidden" aria-hidden />
                    </button>
                  </li>
                );
              })}
            </ul>
            <p className="mt-1 border-t border-papier-ligne/70 px-3 pb-1.5 pt-3 text-[12.5px] leading-relaxed text-encre-doux">
              {t('Dernière modification')}
              <br />
              <b className="font-semibold text-encre">{t(enregistre.modifiePar)} · {dateHeure(enregistre.modifieLe)}</b>
              <br />
              <Link to="/plateforme/journal?q=Paramètre" className="font-semibold text-brand-700 underline underline-offset-2">{t('Voir l’historique')}</Link>
            </p>
          </Panel>
        </nav>

        <div className={clsx('min-w-0', !choisie && 'hidden md:block')}>
          <div className="mb-4 flex items-center gap-2 md:hidden">
            <button onClick={() => aller(null)} className="grid size-10 cursor-pointer place-items-center rounded-[12px] bg-white text-encre-doux shadow-feuille" aria-label={t('Retour aux rubriques')}>
              <ArrowLeft className="size-[18px]" aria-hidden />
            </button>
            <h2 className="text-[20px] font-bold tracking-[-0.02em]">{t(rub.label)}</h2>
          </div>
          {rubrique === 'general' && <General {...commun} />}
          {rubrique === 'regional' && <Regional {...commun} />}
          {rubrique === 'notifications' && <NotifsEmails {...commun} enregistre={enregistre} onModele={(m) => { const p = { ...enregistre, modeles: enregistre.modeles.map((x) => (x.cle === m.cle ? m : x)) }; ecrireParametres(p); setEnregistre(p); setBrouillon((b) => ({ ...b, modeles: p.modeles })); }} />}
          {rubrique === 'securite' && <Securite {...commun} />}
          {rubrique === 'conservation' && <Conservation {...commun} />}
          {rubrique === 'integrations' && <Integrations />}
          {rubrique === 'enligne' && <PaiementEnLigneEcole proprietaire />}
          {rubrique === 'options' && <Options {...commun} />}
        </div>
      </div>

      {/* Rendue dans <body> : l'animation d'entrée de la page (transform) empêcherait la position fixe */}
      {diffs.length > 0 && createPortal(
        <div className="fixed inset-x-0 bottom-0 z-30 bg-encre text-white shadow-[0_-12px_30px_-12px_rgb(0_0_0/0.4)] lg:left-[272px]" role="region" aria-label={t('Modifications non enregistrées')}>
          <div className="mx-auto flex max-w-[1320px] items-center gap-3 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 lg:px-10">
            <span className="size-2 shrink-0 rounded-full bg-feutre" aria-hidden />
            <p className="min-w-0 flex-1 text-sm leading-snug">
              <b>{diffs.length} {t('modification')}{diffs.length > 1 ? 's' : ''}</b>
              <span className="hidden sm:inline"> {t('non enregistrée')}{diffs.length > 1 ? 's' : ''}</span>
              <span className="hidden text-white/70 md:inline"> · {diffs.map((d) => (d === 'regles' ? 'règles d’envoi' : LIBELLES[d].toLowerCase())).slice(0, 3).join(', ')}{diffs.length > 3 ? '…' : ''}</span>
            </p>
            <button onClick={() => setBrouillon(enregistre)} className="min-h-10 shrink-0 cursor-pointer rounded-[10px] px-3 text-sm font-semibold ring-1 ring-inset ring-white/30 hover:bg-white/10">{t('Annuler')}</button>
            <button onClick={demanderEnregistrement} className="min-h-10 shrink-0 cursor-pointer rounded-[10px] bg-white px-4 text-sm font-semibold text-encre hover:bg-brand-50">{t('Enregistrer')}</button>
          </div>
        </div>,
        document.body,
      )}

      {confirmer && <ConfirmationSensible diffs={diffs} avant={enregistre} apres={brouillon} onClose={() => setConfirmer(false)} onConfirmer={enregistrer} />}
    </div>
  );
}

function rubriqueDe(chemin: string): Rubrique {
  if (chemin === 'regles' || chemin === 'expediteur') return 'notifications';
  return chemin.split('.')[0] as Rubrique;
}
const regleTexte = (r: { email: boolean; sms: boolean; seuil: Priorite }) => `application${r.email ? ', e-mail' : ''}${r.sms ? ', SMS' : ''} · à partir de « ${PRIORITES[r.seuil].label} »`;

/* =========================================================
 * Briques
 * ======================================================= */
type Commun = { b: P; set: (c: string, v: unknown) => void; mod: (c: string) => boolean; erreurs: Record<string, string> };

function Section({ titre, texte, children, action }: { titre: string; texte?: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <Panel className="mb-4 p-4 sm:p-6">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="text-[17px] font-semibold tracking-[-0.01em]">{t(titre)}</h3>
          {texte && <p className="mt-1 text-[13.5px] leading-snug text-encre-doux">{texte}</p>}
        </div>
        {action}
      </div>
      {children}
    </Panel>
  );
}

function Sensible() {
  return <span className="ml-1.5 inline-flex items-center gap-1 rounded-md bg-orange-50 px-1.5 py-0.5 align-[2px] text-[10.5px] font-bold uppercase tracking-wide text-orange"><Lock className="size-2.5" aria-hidden />{t('Sensible')}</span>;
}

function Champ({ c, label, aide, type = 'text', ...p }: Commun & { c: string; label: string; aide?: string; type?: string; className?: string }) {
  const v = String(valeur(p.b, c) ?? '');
  const err = p.erreurs[c];
  return (
    <label className={clsx('block min-w-0', p.className)}>
      <span className="field-label">{t(label)}</span>
      <input type={type} value={v} onChange={(e) => p.set(c, e.target.value)} aria-invalid={!!err} className={clsx('field-input', p.mod(c) && !err && 'ring-2 ring-brand-600/70', err && 'ring-2 ring-stylo/70')} />
      {err ? <span className="mt-1 block text-[12.5px] font-medium text-stylo-700">{t(err)}</span> : aide && <span className="mt-1 block text-[12.5px] text-encre-doux">{t(aide)}</span>}
    </label>
  );
}

function Choix<T extends string | number>({ c, label, options, aide, sensible, masque, ...p }: Commun & { c: string; label: string; options: [T, string][]; aide?: ReactNode; sensible?: boolean; masque?: boolean }) {
  const v = valeur(p.b, c) as T;
  return (
    <label className="block min-w-0">
      <span className={masque ? 'sr-only' : 'field-label'}>{t(label)}{sensible && !masque && <Sensible />}</span>
      <select value={String(v)} onChange={(e) => p.set(c, typeof v === 'number' ? Number(e.target.value) : e.target.value)} className={clsx('field-input', p.mod(c) && 'ring-2 ring-brand-600/70')}>
        {options.map(([k, l]) => <option key={String(k)} value={String(k)}>{t(l)}</option>)}
      </select>
      {aide && <span className="mt-1 block text-[12.5px] leading-snug text-encre-doux">{aide}</span>}
    </label>
  );
}

function Interrupteur({ actif, onChange, label }: { actif: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={actif} aria-label={t(label)} onClick={() => onChange(!actif)} className={clsx('relative h-7 w-12 shrink-0 cursor-pointer rounded-full transition-colors', actif ? 'bg-brand-700' : 'bg-[#CBD0E0]')}>
      <span className={clsx('absolute top-1 size-5 rounded-full bg-white shadow transition-[left] duration-150', actif ? 'left-6' : 'left-1')} />
    </button>
  );
}

function LigneOption({ c, titre, texte, sensible, enfant, ...p }: Commun & { c?: string; titre: string; texte: ReactNode; sensible?: boolean; enfant?: ReactNode }) {
  return (
    <div className={clsx('flex gap-3 border-t border-papier-ligne/70 py-3.5 first:border-t-0 first:pt-0 last:pb-0 sm:items-center sm:gap-5', enfant ? 'flex-col sm:flex-row' : 'items-center')}>
      <div className="min-w-0 flex-1">
        <p className="text-[14.5px] font-semibold leading-snug">
          {t(titre)}
          {sensible && <Sensible />}
          {c && p.mod(c) && <span className="ml-1.5 align-[1px] text-[11px] font-semibold text-brand-700">{t('· modifié')}</span>}
        </p>
        <p className="mt-0.5 text-[13px] leading-snug text-encre-doux">{texte}</p>
      </div>
      {enfant ?? (c && <Interrupteur actif={!!valeur(p.b, c)} onChange={(v) => p.set(c, v)} label={t(titre)} />)}
    </div>
  );
}

/* =========================================================
 * 1. Général
 * ======================================================= */
function General(p: Commun) {
  const toast = useToast();
  const fichier = useRef<HTMLInputElement>(null);
  const charger = (f?: File) => {
    if (!f) return;
    if (!/^image\/(png|svg\+xml|jpeg)$/.test(f.type)) return toast(t('Format refusé : PNG, SVG ou JPG uniquement.'));
    if (f.size > 1024 * 1024) return toast(t('Fichier trop lourd : 1 Mo maximum.'));
    const r = new FileReader();
    r.onload = () => p.set('general.logo', String(r.result));
    r.readAsDataURL(f);
  };
  return (
    <>
      <Section titre={t('Identité de la plateforme')} texte={t('Affichée sur la page d’accueil, les e-mails, les reçus et les factures envoyés aux écoles.')}>
        <div className="mb-5 flex items-center gap-4">
          {p.b.general.logo ? (
            <img src={p.b.general.logo} alt={t('Logo actuel')} className={clsx('size-16 shrink-0 rounded-2xl object-contain ring-1 ring-papier-ligne', p.mod('general.logo') && 'ring-2 ring-brand-600')} />
          ) : (
            <span className="grid size-16 shrink-0 place-items-center rounded-2xl bg-brand-700 font-display text-2xl font-bold text-white" aria-label={t('Logo par défaut')}>{p.b.general.nom.trim().charAt(0).toUpperCase() || 'F'}</span>
          )}
          <div className="min-w-0">
            <p className="text-[14px] font-semibold">{t('Logo')}</p>
            <p className="text-[12.5px] text-encre-doux">{t('PNG, SVG ou JPG carré, 512 px minimum, 1 Mo maximum')}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" icon={ImagePlus} onClick={() => fichier.current?.click()}>{t('Changer le logo')}</Button>
              {p.b.general.logo && <Button variant="ghost" size="sm" icon={Trash2} onClick={() => p.set('general.logo', undefined)}>{t('Retirer')}</Button>}
            </div>
            <input ref={fichier} type="file" accept="image/png,image/svg+xml,image/jpeg" className="hidden" onChange={(e) => { charger(e.target.files?.[0]); e.target.value = ''; }} />
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Champ {...p} c="general.nom" label={t('Nom affiché')} />
          <Champ {...p} c="general.slogan" label={t('Slogan')} />
          <Champ {...p} c="general.raisonSociale" label={t('Raison sociale')} />
          <Champ {...p} c="general.niu" label={t('Numéro contribuable (NIU)')} aide={t('Imprimé sur les factures')} />
        </div>
      </Section>
      <Section titre={t('Coordonnées')} texte={t('Utilisées pour le support des écoles et en pied des documents.')}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Champ {...p} c="general.email" label={t('E-mail de support')} type="email" />
          <Champ {...p} c="general.telephone" label={t('Téléphone / WhatsApp')} type="tel" aide={t('Les demandes de démonstration de la page d’accueil arrivent sur ce WhatsApp.')} />
          <Champ {...p} c="general.adresse" label={t('Adresse')} />
          <Champ {...p} c="general.site" label={t('Site web')} />
        </div>
      </Section>
    </>
  );
}

/* =========================================================
 * 2. Régional
 * ======================================================= */
function Regional(p: Commun) {
  const d = maintenant();
  const date = p.b.regional.formatDate === 'AAAA-MM-JJ' ? d.toISOString().slice(0, 10) : d.toLocaleDateString(localeDates());
  const jour = d.toLocaleDateString(p.b.regional.langue === 'Anglais' ? 'en-GB' : 'fr-FR', { weekday: 'long' });
  return (
    <Section titre={t('Langue, heure et monnaie')} texte={t('Valeurs par défaut des nouvelles écoles ; chaque école peut ensuite choisir sa langue.')}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Choix {...p} c="regional.langue" label={t('Langue')} options={[['Français', 'Français'], ['Anglais', 'Anglais (English)']]} aide={t('Le Cameroun est bilingue : l’anglais est proposé aux écoles anglophones.')} />
        <Choix {...p} c="regional.fuseau" label={t('Fuseau horaire')} options={[['Afrique/Douala (UTC+1)', 'Afrique/Douala (UTC+1)']]} aide={t('Heure du serveur utilisée pour les appels, les échéances et le journal.')} />
        <Choix {...p} c="regional.formatDate" label={t('Format de date')} options={[['JJ/MM/AAAA', 'JJ/MM/AAAA (03/12/2026)'], ['AAAA-MM-JJ', 'AAAA-MM-JJ (2026-12-03)']]} />
        <Choix {...p} c="regional.devise" label={t('Devise')} options={[['Franc CFA (FCFA)', 'Franc CFA (FCFA)']]} aide={t('Seule devise prise en charge par MTN et Orange au Cameroun.')} />
      </div>
      <div className="mt-5 rounded-xl bg-brand-50 px-4 py-3 text-[13.5px]">
        <span className="font-semibold">{t('Aperçu :')}</span> {t(jour)} {t(date)} {t('à')} {d.toLocaleTimeString(localeDates(), { hour: '2-digit', minute: '2-digit' })} {t('· 142 500 FCFA')}
      </div>
    </Section>
  );
}

/* =========================================================
 * 3. Notifications et e-mails
 * ======================================================= */
function NotifsEmails(p: Commun & { enregistre: P; onModele: (m: ModeleEmail) => void }) {
  const [edite, setEdite] = useState<ModeleEmail | null>(null);
  const regle = (k: CategorieNotif, champ: 'email' | 'sms' | 'seuil', v: boolean | Priorite) => p.set('regles', { ...p.b.regles, [k]: { ...p.b.regles[k], [champ]: v } });
  const cats = Object.keys(CATEGORIES) as CategorieNotif[];
  const sous: Record<CategorieNotif, string> = {
    financier: 'Paiements à vérifier, échéances, échecs', securite: 'Blocages, connexions inhabituelles', technique: 'Incidents, sauvegardes',
    ia: 'Fournisseur lent, crédit bas', commercial: 'Demandes d’inscription', systeme: 'Mises à jour, maintenance',
  };
  const modR = (k: CategorieNotif) => JSON.stringify(p.enregistre.regles[k]) !== JSON.stringify(p.b.regles[k]);
  const Case = ({ on, onChange, label, verrou }: { on: boolean; onChange?: (v: boolean) => void; label: string; verrou?: boolean }) => (
    <label className={clsx('inline-flex items-center gap-2', verrou ? 'cursor-not-allowed' : 'cursor-pointer')} title={verrou ? t('Toujours : l’application reçoit tout') : undefined}>
      <input type="checkbox" checked={on} disabled={verrou} onChange={(e) => onChange?.(e.target.checked)} className="size-5 cursor-pointer rounded-md accent-brand-700 disabled:cursor-not-allowed disabled:opacity-60" aria-label={t(label)} />
      <span className="text-[13px] md:sr-only">{t(label.split(' · ')[0])}</span>
    </label>
  );
  const Seuil = ({ k }: { k: CategorieNotif }) => (
    <select aria-label={t('{label} : e-mail et SMS à partir de', { label: CATEGORIES[k].label })} value={p.b.regles[k].seuil} disabled={!p.b.regles[k].email && !p.b.regles[k].sms} onChange={(e) => regle(k, 'seuil', e.target.value as Priorite)} className="field-input h-10 min-h-0 py-0 text-[13.5px] disabled:opacity-50">
      {(Object.keys(PRIORITES) as Priorite[]).map((x) => <option key={x} value={x}>{t(PRIORITES[x].label)}{x !== 'critique' ? t(' et plus') : ''}</option>)}
    </select>
  );
  return (
    <>
      <Section titre={t('Qui reçoit quoi')} texte={t('Pour les Super Admins. L’application reçoit toujours tout. Le SMS coûte : gardez-le pour le plus grave.')}>
        {/* Tablette et ordinateur : tableau */}
        <div className="-mx-4 hidden overflow-x-auto px-4 md:block sm:-mx-6 sm:px-6">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="text-left text-xs font-semibold text-encre-doux">
                <th className="pb-2 pr-3 font-semibold">{t('Catégorie')}</th>
                <th className="pb-2 text-center font-semibold">{t('Application')}</th>
                <th className="pb-2 text-center font-semibold">{t('E-mail')}</th>
                <th className="pb-2 text-center font-semibold">{t('SMS')}</th>
                <th className="pb-2 pl-3 font-semibold">{t('E-mail et SMS à partir de')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-papier-ligne/70 border-t border-papier-ligne/70">
              {cats.map((k) => {
                const I = ICONES[k];
                return (
                  <tr key={k} className={clsx(modR(k) && 'bg-brand-50/50')}>
                    <td className="py-2.5 pr-3">
                      <span className="flex items-center gap-2.5">
                        <span className={clsx('grid size-8 shrink-0 place-items-center rounded-lg', I.teinte)}><I.icon className="size-4" aria-hidden /></span>
                        <span><b className="block font-semibold">{t(CATEGORIES[k].label)}</b><span className="text-[12px] text-encre-pale">{t(sous[k])}</span></span>
                      </span>
                    </td>
                    <td className="text-center"><Case on verrou label={t('Application · {label}', { label: CATEGORIES[k].label })} /></td>
                    <td className="text-center"><Case on={p.b.regles[k].email} onChange={(v) => regle(k, 'email', v)} label={t('E-mail · {label}', { label: CATEGORIES[k].label })} /></td>
                    <td className="text-center"><Case on={p.b.regles[k].sms} onChange={(v) => regle(k, 'sms', v)} label={t('SMS · {label}', { label: CATEGORIES[k].label })} /></td>
                    <td className="w-[180px] py-2 pl-3"><Seuil k={k} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {/* Téléphone : une carte par catégorie */}
        <ul className="space-y-2.5 md:hidden">
          {cats.map((k) => {
            const I = ICONES[k];
            return (
              <li key={k} className={clsx('rounded-xl p-3 ring-1 ring-inset', modR(k) ? 'bg-brand-50/50 ring-brand-300' : 'ring-papier-ligne')}>
                <div className="flex items-center gap-2.5">
                  <span className={clsx('grid size-8 shrink-0 place-items-center rounded-lg', I.teinte)}><I.icon className="size-4" aria-hidden /></span>
                  <span className="min-w-0"><b className="block text-[14px] font-semibold">{t(CATEGORIES[k].label)}</b><span className="block truncate text-[12px] text-encre-pale">{t(sous[k])}</span></span>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                  <Case on={p.b.regles[k].email} onChange={(v) => regle(k, 'email', v)} label={t('E-mail · {label}', { label: CATEGORIES[k].label })} />
                  <Case on={p.b.regles[k].sms} onChange={(v) => regle(k, 'sms', v)} label={t('SMS · {label}', { label: CATEGORIES[k].label })} />
                  <div className="min-w-[150px] flex-1"><Seuil k={k} /></div>
                </div>
              </li>
            );
          })}
        </ul>
      </Section>

      <Section titre={t('Modèles d’e-mails')} texte={t('Envoyés automatiquement aux écoles. Les mots entre accolades sont remplacés par les vraies valeurs.')}>
        <div className="mb-4 max-w-md">
          <Champ {...p} c="expediteur" label={t('Expéditeur')} aide={t('Nom et adresse affichés dans la boîte de réception des écoles')} />
        </div>
        <ul className="divide-y divide-papier-ligne/70 border-y border-papier-ligne/70">
          {p.b.modeles.map((m) => (
            <li key={m.cle} className="flex items-center gap-3 py-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-50 text-brand-700"><Mail className="size-4" aria-hidden /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-[14px] font-semibold">{t(m.nom)} <span className="font-normal text-encre-pale">· {t(m.quand)}</span></span>
                <span className="block truncate text-[13px] text-encre-doux">{t(m.objet)}</span>
              </span>
              <span className="hidden shrink-0 text-[12.5px] text-encre-pale sm:block">{m.modifieLe ? t('Modifié le {v1}', { v1: new Date(m.modifieLe).toLocaleDateString(localeDates(), { day: '2-digit', month: '2-digit' }) }) : t('Jamais modifié')}</span>
              <Button variant="secondary" size="sm" icon={Pencil} onClick={() => setEdite(m)} aria-label={t('Modifier le modèle {nom}', { nom: m.nom })}><span className="hidden sm:inline">{t('Modifier')}</span></Button>
            </li>
          ))}
        </ul>
      </Section>
      {edite && <EditeurModele m={edite} onClose={() => setEdite(null)} onEnregistrer={(m) => { p.onModele(m); setEdite(null); }} />}
    </>
  );
}

function EditeurModele({ m, onClose, onEnregistrer }: { m: ModeleEmail; onClose: () => void; onEnregistrer: (m: ModeleEmail) => void }) {
  const toast = useToast();
  const [objet, setObjet] = useState(m.objet);
  const [corps, setCorps] = useState(m.corps);
  const [vue, setVue] = useState<'texte' | 'apercu'>('texte');
  const zone = useRef<HTMLTextAreaElement>(null);
  const origine = DEFAUT_MODELES.find((x) => x.cle === m.cle)!;
  const inconnues = [...`${objet} ${corps}`.matchAll(/\{\{(\w+)\}\}/g)].map((x) => x[1]).filter((v) => !m.variables.includes(v));
  const change = objet !== m.objet || corps !== m.corps;
  const inserer = (v: string) => {
    const tv = zone.current;
    const mot = `{{${v}}}`;
    if (!tv) return setCorps((c) => c + mot);
    const [a, b] = [tv.selectionStart, tv.selectionEnd];
    setCorps((c) => c.slice(0, a) + mot + c.slice(b));
    requestAnimationFrame(() => { tv.focus(); tv.setSelectionRange(a + mot.length, a + mot.length); });
  };
  const enregistrer = () => {
    if (!objet.trim() || !corps.trim()) return toast(t('L’objet et le texte sont obligatoires.'));
    if (inconnues.length) return toast(t('Mot inconnu : {{{v1}}}. Utilisez les mots proposés.', { v1: inconnues[0] }));
    noterJournal({ ecole: 'Plateforme', categorie: 'parametre', action: 'Modèle d’e-mail modifié', detail: `${m.nom} · objet : ${objet.trim()}`, infos: [['Objet avant', m.objet], ['Objet après', objet.trim()]] });
    onEnregistrer({ ...m, objet: objet.trim(), corps, modifieLe: maintenant().toISOString() });
    toast(t('Modèle « {nom} » enregistré.', { nom: m.nom }));
  };
  return (
    <Drawer onClose={onClose} label={t('Modèle {nom}', { nom: m.nom })}>
      <header className="flex items-start justify-between gap-3 border-b border-papier-ligne/70 px-5 py-4 sm:px-6">
        <div className="min-w-0">
          <h2 className="text-[20px] font-bold tracking-[-0.02em]">{t(m.nom)}</h2>
          <p className="mt-1 text-[13px] text-encre-doux">{t('Envoyé :')} {m.quand.toLowerCase()}</p>
        </div>
        <IconButton icon={X} label={t('Fermer')} onClick={onClose} />
      </header>
      <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5 sm:px-6">
        <Segmented label={t('Affichage')} value={vue} onChange={setVue} options={[{ value: 'texte', label: 'Modifier' }, { value: 'apercu', label: 'Aperçu' }]} />
        {vue === 'texte' ? (
          <>
            <label className="block">
              <span className="field-label">{t('Objet')}</span>
              <input value={objet} onChange={(e) => setObjet(e.target.value)} className="field-input" />
            </label>
            <label className="block">
              <span className="field-label">{t('Texte')}</span>
              <textarea ref={zone} value={corps} onChange={(e) => setCorps(e.target.value)} rows={10} className="field-input min-h-[220px] py-2.5 leading-relaxed" />
            </label>
            <div>
              <p className="field-label">{t('Mots remplacés automatiquement')} <span className="font-normal text-encre-pale">{t('(touchez pour insérer)')}</span></p>
              <div className="flex flex-wrap gap-1.5">
                {m.variables.map((v) => (
                  <button key={v} type="button" onClick={() => inserer(v)} className="min-h-8 cursor-pointer rounded-lg bg-papier-2 px-2.5 font-mono text-[12.5px] text-encre hover:bg-brand-100/60">{`{{${v}}}`}</button>
                ))}
              </div>
              {inconnues.length > 0 && <p className="mt-2 text-[12.5px] font-medium text-stylo-700">{t('Mot inconnu :')} {inconnues.map((v) => `{{${v}}}`).join(', ')}</p>}
            </div>
          </>
        ) : (
          <div className="overflow-hidden rounded-xl ring-1 ring-papier-ligne">
            <div className="border-b border-papier-ligne/70 bg-papier/60 px-4 py-3 text-[13px]">
              <p className="text-encre-doux">{t('De : Franck School')}</p>
              <p className="mt-0.5 font-semibold text-encre">{remplir(objet)}</p>
            </div>
            <p className="whitespace-pre-wrap px-4 py-4 text-[14px] leading-relaxed">{remplir(corps)}</p>
            <p className="border-t border-papier-ligne/70 px-4 py-2 text-[12px] text-encre-pale">{t('Exemple avec')} {t(EXEMPLES_VARIABLES.ecole)}</p>
          </div>
        )}
      </div>
      <footer className="flex flex-wrap gap-2 border-t border-papier-ligne/70 px-5 py-3.5 sm:px-6">
        <Button variant="secondary" icon={Send} onClick={() => toast(t('E-mail de test envoyé à f••••@franckschool.cm.'))} className="max-sm:px-3">{t('Test')}</Button>
        {(objet !== origine.objet || corps !== origine.corps) && <Button variant="ghost" icon={RotateCcw} onClick={() => { setObjet(origine.objet); setCorps(origine.corps); }} className="max-sm:px-3">{t('Texte d’origine')}</Button>}
        <Button onClick={enregistrer} disabled={!change} className="ml-auto">{t('Enregistrer')}</Button>
      </footer>
    </Drawer>
  );
}

/* =========================================================
 * 4. Sécurité et sessions
 * ======================================================= */
function Securite(p: Commun) {
  return (
    <>
      <Section titre={t('Connexion')} texte={t('S’applique à tous les comptes : Super Admins, administrateurs et personnel des écoles, parents.')}>
        <LigneOption {...p} c="securite.doubleSuper" titre={t('Double vérification obligatoire pour les Super Admins')} texte={t('Code demandé à chaque nouvel appareil ou nouvelle connexion.')} sensible />
        <LigneOption {...p} c="securite.doubleAdmins" titre={t('Double vérification pour les administrateurs d’école')} texte={t('Recommandé ; facultatif pour le reste du personnel et les parents.')} sensible />
        <LigneOption {...p} titre={t('Tentatives avant blocage')} sensible texte={t('Le compte est bloqué 15 minutes, puis le Super Admin est prévenu.')} enfant={<div className="w-full sm:w-44"><Choix {...p} masque c="securite.tentatives" label={t('Tentatives avant blocage')} options={[[3, '3 tentatives'], [5, '5 tentatives'], [10, '10 tentatives']]} /></div>} />
        <LigneOption {...p} titre={t('Déconnexion après inactivité')} texte={t('Super Admins, administrateurs et caisse ; les parents restent connectés 30 jours.')} enfant={<div className="w-full sm:w-44"><Choix {...p} masque c="securite.inactivite" label={t('Déconnexion après inactivité')} options={[[10, '10 minutes'], [15, '15 minutes'], [20, '20 minutes'], [30, '30 minutes'], [60, '1 heure']]} /></div>} />
      </Section>
      <Section titre={t('Mots de passe')} texte={t('Règles imposées à la création et au changement. Personne, pas même le Super Admin, ne voit les mots de passe.')}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Choix {...p} c="securite.longueurMdp" label={t('Longueur minimale')} sensible options={[[8, '8 caractères'], [10, '10 caractères'], [12, '12 caractères'], [14, '14 caractères']]} />
          <Choix {...p} c="securite.renouvellement" label={t('Renouvellement obligatoire')} options={[[90, 'Tous les 90 jours'], [180, 'Tous les 180 jours'], [365, 'Tous les ans'], [0, 'Jamais']]} aide={t('Super Admins et administrateurs seulement')} />
        </div>
      </Section>
    </>
  );
}

/* =========================================================
 * 5. Conservation
 * ======================================================= */
function Conservation(p: Commun) {
  const court = p.b.conservation.journaux < 60;
  return (
    <Section titre={t('Durées de conservation')} texte={t('Au-delà, les éléments sont effacés automatiquement chaque nuit. Une durée réduite ne s’applique qu’aux éléments plus anciens que la nouvelle limite.')}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Choix {...p} c="conservation.journaux" label={t('Journaux d’activité')} sensible options={[[12, '1 an'], [24, '2 ans'], [36, '3 ans'], [60, '5 ans'], [120, '10 ans']]} aide={court ? <span className="font-medium text-stylo-700">{t('En dessous de 5 ans, des opérations financières pourraient ne plus être justifiables.')}</span> : t('Qui a fait quoi, sur toutes les écoles. 5 ans conseillés pour les opérations financières.')} />
        <Choix {...p} c="conservation.connexions" label={t('Journaux de connexion')} options={[[6, '6 mois'], [12, '12 mois'], [24, '24 mois']]} aide={t('Adresses IP et appareils')} />
        <Choix {...p} c="conservation.sauvegardes" label={t('Sauvegardes')} sensible options={[[7, 'Garder 7 jours'], [14, 'Garder 14 jours'], [30, 'Garder 30 jours'], [60, 'Garder 60 jours'], [90, 'Garder 90 jours']]} aide={t('Une sauvegarde complète chaque nuit à 03:00, plus 1 par mois gardée 12 mois.')} />
        <Choix {...p} c="conservation.notifications" label={t('Notifications archivées')} options={[[12, '12 mois'], [24, '24 mois'], [36, '36 mois']]} />
      </div>
    </Section>
  );
}

/* =========================================================
 * 6. Intégrations
 * ======================================================= */
const SIGLES: Record<Integration['code'], [string, string]> = {
  mtn_momo: ['MTN', 'bg-[#FFCC00] text-[#1a1a1a]'], orange_money: ['OM', 'bg-[#FF7900] text-white'], smtp: ['@', 'bg-brand-100 text-brand-800'],
  sms: ['SMS', 'bg-stylo-50 text-stylo-700'], stockage: ['SAV', 'bg-papier-2 text-encre'], ia: ['IA', 'bg-[#F1EAFE] text-[#6B3FC9]'],
};
function Integrations() {
  const toast = useToast();
  const [liste, setListe] = useState<Integration[]>(lireIntegrations);
  const [test, setTest] = useState<string | null>(null);
  const [cle, setCle] = useState<Integration | null>(null);
  const [recharge, setRecharge] = useState(false);
  const maj = (code: string, f: (i: Integration) => Integration) => {
    const l = liste.map((i) => (i.code === code ? f(i) : i));
    setListe(l);
    ecrireIntegrations(l);
  };
  const tester = (i: Integration) => {
    setTest(i.code);
    setTimeout(() => {
      setTest(null);
      const echec = i.code === 'sms' && !i.credit;
      maj(i.code, (x) => ({ ...x, verifieeLe: maintenant().toISOString() }));
      noterJournal({ ecole: 'Plateforme', categorie: 'parametre', action: 'Intégration testée', detail: `${i.nom} · ${echec ? 'échec : crédit épuisé' : 'réponse correcte'}` });
      toast(echec ? t('{nom} : échec, le crédit est épuisé.', { nom: i.nom }) : i.code === 'smtp' ? t('E-mail de test envoyé à f••••@franckschool.cm.') : t('{nom} répond correctement.', { nom: i.nom }));
    }, 900);
  };
  const ton = { connectee: 'bg-valide-50 text-valide-700', erreur: 'bg-stylo-50 text-stylo-700', alerte: 'bg-orange-50 text-orange' };
  return (
    <>
      <Section titre={t('Services extérieurs')} texte={t('État réel vérifié toutes les 15 minutes. Les clés restent sur le serveur : seuls les 4 derniers caractères sont visibles, on peut les remplacer mais jamais les relire.')}>
        <div className="grid gap-3 xl:grid-cols-2">
          {liste.map((i) => (
            <article key={i.code} className="flex flex-col rounded-2xl p-4 ring-1 ring-inset ring-papier-ligne">
              <div className="flex items-start gap-3">
                <span className={clsx('grid size-10 shrink-0 place-items-center rounded-xl text-[11px] font-extrabold', SIGLES[i.code][1])} aria-hidden>{t(SIGLES[i.code][0])}</span>
                <div className="min-w-0 flex-1">
                  <h4 className="text-[14.5px] font-semibold leading-tight">{t(i.nom)}</h4>
                  <p className="mt-0.5 text-[12.5px] text-encre-doux">{t(i.role)}</p>
                </div>
                <span className={clsx('inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold leading-none', ton[i.etat])}>
                  <span className="size-1.5 rounded-full bg-current" aria-hidden />{t(i.etatTexte)}
                </span>
              </div>
              <dl className="mt-3 flex-1 space-y-1 text-[12.5px]">
                {i.mode && <div className="flex gap-1.5"><dt className="text-encre-doux">{t('Mode :')}</dt><dd className="font-semibold">{t(i.mode)}</dd></div>}
                {i.cle4 && <div className="flex gap-1.5"><dt className="text-encre-doux">{t('Clé :')}</dt><dd className="font-mono font-semibold">•••• •••• {t(i.cle4)}</dd></div>}
                {i.lignes.map(([l, v, tv]) => (
                  <div key={l} className="flex flex-wrap gap-x-1.5"><dt className="text-encre-doux">{t(l)} :</dt><dd className={clsx('font-semibold', tv === 'ko' && 'text-stylo-700')}>{t(v)}</dd></div>
                ))}
                <div className="flex gap-1.5 text-encre-pale"><dt>{t('Vérifiée')}</dt><dd>{depuis(i.verifieeLe)}</dd></div>
              </dl>
              <div className="mt-3 flex flex-wrap gap-2">
                {i.code === 'sms' && i.etat === 'erreur' && <Button size="sm" icon={PlugZap} onClick={() => setRecharge(true)}>{t('Recharger le crédit')}</Button>}
                {i.code === 'stockage' && <Link to="/plateforme/sauvegardes" className="inline-flex min-h-9 items-center gap-1.5 rounded-[10px] bg-brand-700 px-3 text-[13px] font-semibold text-white hover:bg-brand-800">{t('Voir les sauvegardes')} <ArrowRight className="size-3.5" aria-hidden /></Link>}
                {i.code === 'ia' ? (
                  <Link to="/plateforme/ia" className="inline-flex min-h-9 items-center gap-1.5 rounded-[10px] bg-white px-3 text-[13px] font-semibold ring-1 ring-inset ring-papier-ligne hover:bg-brand-50/40">{t('Ouvrir l’IA')} <ArrowRight className="size-3.5" aria-hidden /></Link>
                ) : (
                  <Button variant="secondary" size="sm" icon={test === i.code ? Loader2 : i.code === 'smtp' ? Send : CheckCircle2} disabled={test === i.code} onClick={() => tester(i)} className={clsx(test === i.code && '[&>svg]:animate-spin')}>
                    {test === i.code ? t('Test…') : i.code === 'smtp' ? t('Envoyer un test') : t('Tester')}
                  </Button>
                )}
                {i.cle4 && i.code !== 'stockage' && <Button variant="secondary" size="sm" icon={KeyRound} onClick={() => setCle(i)}>{t('Remplacer la clé')}</Button>}
              </div>
            </article>
          ))}
        </div>
      </Section>

      {cle && (
        <RemplacerCle
          i={cle}
          onClose={() => setCle(null)}
          onOk={(nouvelle, motif) => {
            const fin = nouvelle.slice(-4);
            maj(cle.code, (x) => ({ ...x, cle4: fin, verifieeLe: maintenant().toISOString() }));
            noterJournal({ ecole: 'Plateforme', categorie: 'parametre', action: 'Clé d’intégration remplacée', detail: `${cle.nom} · •••• ${cle.cle4} → •••• ${fin}`, sensible: true, infos: [['Motif', motif]] });
            setCle(null);
            toast(t('Clé de {nom} remplacée et testée.', { nom: cle.nom }));
          }}
        />
      )}
      {recharge && (
        <Recharge
          onClose={() => setRecharge(false)}
          onOk={(n) => {
            maj('sms', (x) => ({ ...x, etat: 'connectee', etatTexte: 'Connectée', credit: n, verifieeLe: maintenant().toISOString(), lignes: [['Crédit restant', `${n.toLocaleString('fr-FR')} SMS`], ['Dernière recharge', 'à l’instant']] }));
            const renvoyes = renvoyerSmsEchoues();
            noterJournal({ ecole: 'Plateforme', categorie: 'parametre', action: 'Crédit SMS rechargé', detail: `${n} SMS${renvoyes ? ` · ${renvoyes} SMS en attente renvoyé${renvoyes > 1 ? 's' : ''}` : ''}` });
            setRecharge(false);
            toast(t('Crédit rechargé : {v1} SMS.{v2}', { v1: n.toLocaleString('fr-FR'), v2: renvoyes ? ` ${renvoyes} SMS en attente renvoyé${renvoyes > 1 ? 's' : ''}.` : '' }));
          }}
        />
      )}
    </>
  );
}

function RemplacerCle({ i, onClose, onOk }: { i: Integration; onClose: () => void; onOk: (cle: string, motif: string) => void }) {
  const [cle, setCle] = useState('');
  const [motif, setMotif] = useState('');
  const [mdp, setMdp] = useState('');
  const [essai, setEssai] = useState(false);
  const ok = cle.trim().length >= 16 && motif.trim().length >= 5 && mdp.length >= 6;
  return (
    <Modal
      title={t('Remplacer la clé · {nom}', { nom: i.nom })}
      lead="La nouvelle clé est envoyée au serveur, chiffrée, puis testée. Elle ne pourra plus être relue."
      onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>{t('Annuler')}</Button><Button onClick={() => (ok ? onOk(cle.trim(), motif.trim()) : setEssai(true))}>{t('Remplacer la clé')}</Button></>}
    >
      <div className="space-y-4">
        <label className="block">
          <span className="field-label">{t('Nouvelle clé')}</span>
          <input type="password" autoComplete="off" value={cle} onChange={(e) => setCle(e.target.value)} className="field-input font-mono" placeholder={t('Collée depuis l’espace du fournisseur')} />
          {essai && cle.trim().length < 16 && <span className="mt-1 block text-[12.5px] font-medium text-stylo-700">{t('Clé trop courte (16 caractères minimum).')}</span>}
        </label>
        <label className="block">
          <span className="field-label">{t('Motif')} <span className="text-stylo">*</span></span>
          <input value={motif} onChange={(e) => setMotif(e.target.value)} className="field-input" placeholder={t('Ex. : clé renouvelée chez MTN')} />
          {essai && motif.trim().length < 5 && <span className="mt-1 block text-[12.5px] font-medium text-stylo-700">{t('Motif obligatoire (5 caractères minimum).')}</span>}
        </label>
        <label className="block">
          <span className="field-label">{t('Votre mot de passe')} <span className="text-stylo">*</span></span>
          <input type="password" autoComplete="current-password" value={mdp} onChange={(e) => setMdp(e.target.value)} className="field-input" />
          {essai && mdp.length < 6 && <span className="mt-1 block text-[12.5px] font-medium text-stylo-700">{t('Mot de passe obligatoire.')}</span>}
        </label>
      </div>
    </Modal>
  );
}

function Recharge({ onClose, onOk }: { onClose: () => void; onOk: (n: number) => void }) {
  const [n, setN] = useState(1000);
  const packs: [number, string][] = [[500, '12 500 FCFA'], [1000, '24 000 FCFA'], [5000, '110 000 FCFA']];
  return (
    <Modal title={t('Recharger le crédit SMS')} lead="Démonstration : en production, le paiement se fait chez le fournisseur de SMS." onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>{t('Annuler')}</Button><Button onClick={() => onOk(n)}>{t('Recharger')} {n.toLocaleString('fr-FR')} {t('SMS')}</Button></>}>
      <fieldset className="grid gap-2 sm:grid-cols-3">
        <legend className="sr-only">{t('Quantité')}</legend>
        {packs.map(([q, prix]) => (
          <label key={q} className={clsx('cursor-pointer rounded-xl p-3 ring-1 ring-inset', n === q ? 'bg-brand-50 ring-2 ring-brand-600' : 'ring-papier-ligne hover:bg-papier')}>
            <input type="radio" name="pack" checked={n === q} onChange={() => setN(q)} className="sr-only" />
            <b className="block text-[15px]">{q.toLocaleString('fr-FR')} {t('SMS')}</b>
            <span className="text-[13px] text-encre-doux">{t(prix)}</span>
          </label>
        ))}
      </fieldset>
      <p className="mt-4 text-[13px] text-encre-doux">{t('Les SMS qui n’ont pas pu partir seront renvoyés automatiquement.')}</p>
    </Modal>
  );
}

/* =========================================================
 * 7. Options
 * ======================================================= */
function Options(p: Commun) {
  return (
    <>
      {p.b.options.maintenance && (
        <div className="mb-4 flex gap-3 rounded-2xl bg-orange-50 px-4 py-3 text-[13.5px] text-[#6E3E00] ring-1 ring-inset ring-orange/25">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-orange" aria-hidden />
          <span><b>{t('Mode maintenance')} {p.mod('options.maintenance') ? t('prêt à être activé') : t('actif')}.</b> {t('Les écoles, les enseignants et les parents verront un message et ne pourront plus se connecter ; seuls les Super Admins entrent.')}</span>
        </div>
      )}
      <Section titre={t('Fonctions activables')} texte={t('S’appliquent à toute la plateforme. Une fonction coupée reste réglée : rien n’est perdu quand on la rallume.')}>
        <LigneOption {...p} c="options.maintenance" titre={t('Mode maintenance')} texte={t('Les écoles voient un message ; seuls les Super Admins entrent.')} sensible />
        <LigneOption {...p} c="options.inscriptions" titre={t('Inscriptions en ligne')} texte={t('Le formulaire public des nouvelles écoles est ouvert.')} />
        <LigneOption {...p} c="options.essai" titre={t('Essai gratuit de 30 jours')} texte={<>{t('Proposé aux nouvelles écoles. Durée réglée dans')} <Link to="/plateforme/formules" className="font-semibold text-brand-700 underline underline-offset-2">{t('Formules et tarifs')}</Link>.</>} />
        <LigneOption {...p} c="options.paiementParents" titre={t('Paiement en ligne des parents')} texte={t('Les parents paient les frais de scolarité par MTN ou Orange.')} sensible />
        <LigneOption {...p} c="options.ia" titre={t('Assistant IA')} texte={<>{t('Disponible pour les secrétaires des écoles dont la formule l’inclut. Réglages dans')} <Link to="/plateforme/ia" className="font-semibold text-brand-700 underline underline-offset-2">{t('Intelligence artificielle')}</Link>.</>} />
        <LigneOption {...p} c="options.appParents" titre={t('Espace parents')} texte={t('Accès des parents aux notes, absences et paiements en ligne.')} />
      </Section>
    </>
  );
}

/* =========================================================
 * Confirmation d'un changement sensible
 * ======================================================= */
function ConfirmationSensible({ diffs, avant, apres, onClose, onConfirmer }: { diffs: string[]; avant: P; apres: P; onClose: () => void; onConfirmer: (motif: string) => void }) {
  const [motif, setMotif] = useState('');
  const [mdp, setMdp] = useState('');
  const [essai, setEssai] = useState(false);
  const sensibles = diffs.filter((d) => SENSIBLES.has(d));
  const autres = diffs.length - sensibles.length;
  const valider = () => {
    setEssai(true);
    if (motif.trim().length >= 5 && mdp.length >= 6) onConfirmer(motif.trim());
  };
  return (
    <Modal
      title={t('Confirmer un changement sensible')}
      lead="Ce changement touche toutes les écoles."
      onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>{t('Annuler')}</Button><Button icon={ShieldCheck} onClick={valider}>{t('Confirmer le changement')}</Button></>}
    >
      <ul className="space-y-2">
        {sensibles.map((c) => (
          <li key={c} className="rounded-xl bg-brand-50 px-3.5 py-3 text-[13.5px]">
            <b className="block">{t(LIBELLES[c])}</b>
            <span className="text-encre-doux">{t('Avant :')}</span> {texteValeur(c, valeur(avant, c))} <span aria-hidden>→</span> <span className="text-encre-doux">{t('Après :')}</span> <b>{texteValeur(c, valeur(apres, c))}</b>
          </li>
        ))}
      </ul>
      {autres > 0 && <p className="mt-2 text-[12.5px] text-encre-doux">+ {autres} {t('autre')}{autres > 1 ? 's' : ''} {t('modification')}{autres > 1 ? 's' : ''} {t('non sensible')}{autres > 1 ? 's' : ''}{t(', enregistrée')}{autres > 1 ? 's' : ''} {t('en même temps.')}</p>}
      <label className="mt-4 block">
        <span className="field-label">{t('Motif')} <span className="text-stylo">*</span></span>
        <textarea value={motif} onChange={(e) => setMotif(e.target.value)} rows={2} className="field-input py-2.5" placeholder={t('Pourquoi ce changement ?')} />
        {essai && motif.trim().length < 5 && <span className="mt-1 block text-[12.5px] font-medium text-stylo-700">{t('Motif obligatoire (5 caractères minimum).')}</span>}
      </label>
      <label className="mt-3 block">
        <span className="field-label">{t('Votre mot de passe')} <span className="text-stylo">*</span></span>
        <input type="password" autoComplete="current-password" value={mdp} onChange={(e) => setMdp(e.target.value)} className="field-input" />
        {essai && mdp.length < 6 && <span className="mt-1 block text-[12.5px] font-medium text-stylo-700">{t('Mot de passe obligatoire.')}</span>}
      </label>
      <p className="mt-2 text-[12.5px] text-encre-doux">{t('Enregistré au journal avec votre nom, l’heure et votre adresse IP. Démonstration : tout mot de passe de 6 caractères ou plus est accepté.')}</p>
    </Modal>
  );
}
