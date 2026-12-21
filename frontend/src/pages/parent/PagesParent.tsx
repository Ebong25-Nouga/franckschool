import { localeDates } from '../../lib/langue';
import { cn } from '@/lib/utils';
import {
  ArrowRight,
  BellRing,
  BookOpen,
  CalendarClock,
  CalendarCheck2,
  CalendarDays,
  Check,
  CheckCheck,
  Download,
  Eye,
  FileBadge2,
  KeyRound,
  Mail,
  MapPin,
  Megaphone,
  Phone,
  Receipt,
  TimerReset,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Avatar, Button, Gauge, Grade, Modal, Pill, Segmented, useToast } from '@/components/kit';
import { ecole, fcfa, note } from '@/data/demo';
import { anneesPrecedentes, bulletins, calendrier, enfants, moyenne, notesParEnfant, notificationsParent, paiements, parent, rangs, trimestresNotes, type LigneNote, type Paiement, type TypeNotif } from '@/data/parent';
import { AlertesDuJour, BlocAujourdhui, useAvisParent } from './ScolariteParent';
import { useEnfant } from './EspaceParent';
import { PaiementsServeur } from './PaiementsServeur';
import { MODE_API } from '@/lib/api';
import { PaiementEnLigne } from './PaiementEnLigne';
import { fraisDeClasse, repartir, type FraisNiveau } from '../secretariat/donnees';
import { useSecretariat } from '../secretariat/store';

/**
 * Scolarité d'un enfant : prix et tranches fixés par l'administration de l'école (décision 084).
 * Quand l'administration change le prix, tout suit ici. L'argent payé est rangé tranche par tranche, la plus ancienne d'abord.
 */
function scolarite(frais: FraisNiveau[], enfant: { classe: string; du: number; paye: number }, enPlus = 0) {
  const f = fraisDeClasse(frais, enfant.classe);
  const du = f?.total ?? enfant.du;
  const paye = enfant.paye + enPlus;
  const tranches = repartir(f?.tranches ?? [], paye).map((tv) => ({ ...tv, limite: tv.limite.split('-').reverse().join('/') }));
  return { du, paye, reste: Math.max(0, du - paye), tranches, prochaine: tranches.find((tv) => tv.paye < tv.montant) };
}
import logoFranck from '@/assets/logo-franck.svg';
import { InformationsServeur, MesEnfantsServeur, NotesBulletinsServeur, RecusServeur } from './ParentServeur';
import { t } from '@/lib/langue';

/* ---------------------------------------------------------------
 * Éléments communs
 * ------------------------------------------------------------- */
function Titre({ titre, texte, action }: { titre: string; texte?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="font-display text-[30px] font-bold leading-[1.1] tracking-[-0.03em] sm:text-[36px]">{t(titre)}</h1>
        {texte && <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-encre-doux">{texte}</p>}
      </div>
      {action}
    </div>
  );
}

function Bloc({ titre, children, action, className }: { titre?: string; children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <section className={cn('rounded-[22px] bg-white p-5 shadow-feuille sm:p-6', className)}>
      {titre && (
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="font-display text-[19px] font-bold tracking-[-0.015em]">{t(titre)}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

const iconeNotif: Record<TypeNotif, { icon: LucideIcon; teinte: string }> = {
  paiement: { icon: Wallet, teinte: 'bg-valide-50 text-valide' },
  note: { icon: BookOpen, teinte: 'bg-brand-50 text-brand-700' },
  bulletin: { icon: FileBadge2, teinte: 'bg-brand-50 text-brand-700' },
  absence: { icon: TimerReset, teinte: 'bg-orange-50 text-orange' },
  ecole: { icon: Megaphone, teinte: 'bg-feutre-50 text-feutre-700' },
  emploi: { icon: CalendarDays, teinte: 'bg-brand-50 text-brand-700' },
  bilan: { icon: CalendarCheck2, teinte: 'bg-valide-50 text-valide' },
};

/* Notifications : celles du carnet (exemple) et les messages de l'école venus des données partagées */
const MOIS: Record<string, string> = { 'janv.': '01', 'févr.': '02', mars: '03', 'avr.': '04', mai: '05', juin: '06', 'juil.': '07', août: '08', 'sept.': '09', 'oct.': '10', 'nov.': '11', 'déc.': '12' };
const isoLocal = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function cleJour(jour: string) {
  const d = new Date();
  if (jour === 'Hier') d.setDate(d.getDate() - 1);
  if (jour === 'Aujourd’hui' || jour === 'Hier') return isoLocal(d);
  const [j, m] = jour.split(' ');
  return `2026-${MOIS[m] ?? '01'}-${j.padStart(2, '0')}`;
}
function libelleJour(iso: string) {
  const d = new Date();
  if (iso === isoLocal(d)) return 'Aujourd’hui';
  d.setDate(d.getDate() - 1);
  if (iso === isoLocal(d)) return 'Hier';
  return new Date(`${iso}T12:00`).toLocaleDateString(localeDates(), { day: 'numeric', month: 'short' });
}
type NotifAffichee = { id: number; enfant: number | null; type: TypeNotif; titre: string; texte: string; quand: string; jour: string; lu: boolean; cle: string; lien?: string; avis?: number };
function useToutesNotifications(luesCarnet: number[]) {
  const avis = useAvisParent(enfants.map((e) => e.id));
  const carnet: NotifAffichee[] = notificationsParent.map((n) => ({ ...n, lu: luesCarnet.includes(n.id), cle: `${cleJour(n.jour)}T${n.quand}` }));
  const ecole: NotifAffichee[] = avis.liste.map((a) => ({
    id: 10000 + a.id, avis: a.id, enfant: a.enfant, type: a.type === 'emploi' ? 'emploi' : a.type === 'bilan' ? 'bilan' : a.type === 'notes' ? 'note' : a.type === 'frais' ? 'paiement' : 'absence', titre: a.titre, texte: a.texte,
    quand: a.quand.slice(11, 16), jour: libelleJour(a.quand.slice(0, 10)), lu: avis.lus.includes(a.id), cle: a.quand, lien: a.lien,
  }));
  return { liste: [...ecole, ...carnet].sort((x, y) => y.cle.localeCompare(x.cle)), marquerAvis: avis.marquer };
}

/* ===============================================================
 * 1. Accueil
 * ============================================================= */
export function Accueil() {
  const { enfant } = useEnfant();
  const { etat } = useSecretariat();
  const { reste, prochaine } = scolarite(etat.frais, enfant);
  const lignes = notesParEnfant[enfant.id];
  const { liste: toutes } = useToutesNotifications(notificationsParent.filter((n) => n.lu).map((n) => n.id));
  const fil = toutes.filter((n) => n.enfant === enfant.id || n.enfant === null).slice(0, 4);
  const nouvellesNotes = notificationsParent.some((n) => n.enfant === enfant.id && n.type === 'note' && !n.lu);

  return (
    <>
      <p className="text-sm font-medium capitalize text-encre-doux">{new Date().toLocaleDateString(localeDates(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</p>
      <h1 className="mt-1 font-display text-[32px] font-bold leading-[1.08] tracking-[-0.03em] sm:text-[40px]">{t('Bonjour, Madame Mbarga.')}</h1>
      <p className="mt-3 max-w-2xl text-[17px] leading-relaxed text-encre-doux">
        {t('Voici ce qu’il faut savoir pour')} <b className="text-encre">{t(enfant.prenom)}</b>{t(', en')} {t(enfant.classe)}.
      </p>

      {/* Ce qu'il faut savoir : des phrases, pas des chiffres en tuiles */}
      <ul className="mt-8 flex flex-col gap-3">
        <AlertesDuJour />
        {reste > 0 && prochaine ? (
          <A_Savoir icon={CalendarClock} teinte="bg-stylo-50 text-stylo" to="/parent/paiements" action="Voir comment payer">
            {t('Il reste')} <b className="text-encre chiffres">{fcfa(reste)}</b> {t('à payer. La')} {t(prochaine.libelle)} {t('est due avant le')} <b className="text-encre">{t(prochaine.limite)}</b>.
          </A_Savoir>
        ) : (
          <A_Savoir icon={Check} teinte="bg-valide-50 text-valide" to="/parent/recus" action="Voir les reçus">
            {t('La scolarité de')} {t(enfant.prenom)} {t('est')} <b className="text-valide">{t('entièrement réglée')}</b> {t('pour cette année. Merci.')}
          </A_Savoir>
        )}
        {nouvellesNotes && (
          <A_Savoir icon={BookOpen} teinte="bg-brand-50 text-brand-700" to="/parent/notes" action="Voir les notes">
            {t('De')} <b className="text-encre">{t('nouvelles notes')}</b> {t('de la séquence 2 sont disponibles.')}
          </A_Savoir>
        )}
        <A_Savoir icon={Megaphone} teinte="bg-feutre-50 text-feutre-700" to="/parent/notifications" action="Lire le message">
          <b className="text-encre">{t('Réunion des parents')}</b> {t('le samedi 6 décembre à 9 h, dans la grande salle.')}
        </A_Savoir>
      </ul>

      <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-[1.25fr_1fr]">
        <Bloc titre={t('Le carnet')} action={<Link to="/parent/notifications" className="text-sm font-semibold text-brand-700 hover:underline">{t('Tout voir')}</Link>}>
          <ol className="relative">
            {fil.map((n, i) => {
              const ic = iconeNotif[n.type];
              return (
                <li key={n.id} className="relative flex gap-4 pb-5 last:pb-0">
                  {i < fil.length - 1 && <span className="absolute left-[19px] top-11 h-[calc(100%-36px)] w-px bg-papier-ligne" aria-hidden />}
                  <span className={cn('grid size-10 shrink-0 place-items-center rounded-xl', ic.teinte)}><ic.icon className="size-[18px]" aria-hidden /></span>
                  <div className="min-w-0 flex-1 pt-0.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <p className="font-semibold">{t(n.titre)}</p>
                      <time className="text-xs text-encre-pale">{t(n.jour)}, {t(n.quand)}</time>
                    </div>
                    <p className="mt-0.5 text-[15px] leading-relaxed text-encre-doux">{t(n.texte)}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        </Bloc>

        <div className="flex flex-col gap-6">
          <BlocAujourdhui />
          <Bloc>
            <p className="text-sm text-encre-doux">{t('Moyenne de')} {t(enfant.prenom)} {t('à la séquence 1')}</p>
            <div className="mt-2 flex items-end justify-between gap-4">
              <Grade value={moyenne(lignes, 's1')} />
              <span className="text-sm text-encre-doux">{t('Rang')} <b className="text-encre">{rangs[enfant.id].s1[0]}{t('e')}</b> {t('sur')} {rangs[enfant.id].s1[1]}</span>
            </div>
            <Link to="/parent/notes" className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline">{t('Notes et bulletins')} <ArrowRight className="size-4" aria-hidden /></Link>
          </Bloc>
        </div>
      </div>
    </>
  );
}

function A_Savoir({ icon: Icon, teinte, children, to, action }: { icon: LucideIcon; teinte: string; children: ReactNode; to: string; action: string }) {
  return (
    <li className="flex flex-col gap-3 rounded-[20px] bg-white p-4 shadow-feuille sm:flex-row sm:items-center sm:p-5">
      <div className="flex flex-1 items-start gap-4">
        <span className={cn('grid size-11 shrink-0 place-items-center rounded-2xl', teinte)}><Icon className="size-5" aria-hidden /></span>
        <p className="pt-2 text-[16px] leading-relaxed text-encre-doux sm:pt-2.5">{children}</p>
      </div>
      <Link to={to} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-papier px-4 text-sm font-semibold text-brand-800 transition-colors hover:bg-brand-50 sm:ml-2">
        {t(action)} <ArrowRight className="size-4" aria-hidden />
      </Link>
    </li>
  );
}

/* ===============================================================
 * 2. Mes enfants
 * ============================================================= */
export function MesEnfants() {
  return MODE_API ? <MesEnfantsServeur /> : <MesEnfantsDemo />;
}

function MesEnfantsDemo() {
  const { enfant, choisir } = useEnfant();
  const { etat } = useSecretariat();
  return (
    <>
      <Titre titre={t('Mes enfants')} texte={t('{length} enfants inscrits au {nom}. Touchez un enfant pour afficher ses informations dans tout l’espace.', { length: enfants.length, nom: ecole.nom })} />
      <div className="grid gap-5 md:grid-cols-2">
        {enfants.map((e) => {
          const actif = e.id === enfant.id;
          return (
            <article key={e.id} className={cn('overflow-hidden rounded-[24px] bg-white shadow-feuille', actif && 'ring-2 ring-brand-600')}>
              <div className="seyes relative flex items-center gap-4 bg-brand-950 p-6 text-white">
                <Avatar name={`${e.prenom} ${e.nom}`} size="xl" className="ring-4 ring-white/10" />
                <div className="min-w-0">
                  <h2 className="truncate font-display text-[24px] font-bold tracking-[-0.02em]">{t(e.prenom)} {t(e.nom)}</h2>
                  <p className="text-brand-200">{t(e.classe)} · {t(e.statut)}</p>
                </div>
                {actif && <span className="absolute right-4 top-4 rounded-full bg-feutre px-2.5 py-1 text-xs font-bold text-encre">{t('Affiché')}</span>}
              </div>
              <dl className="grid grid-cols-2 gap-x-5 gap-y-4 p-6 text-[15px]">
                <div><dt className="text-[13px] text-encre-doux">{t('Matricule')}</dt><dd className="mt-0.5 font-mono font-semibold">{t(e.matricule)}</dd></div>
                <div><dt className="text-[13px] text-encre-doux">{t('Né')}{e.sexe === 'F' ? 'e' : ''} {t('le')}</dt><dd className="mt-0.5 font-semibold">{t(e.naissance)}</dd></div>
                <div><dt className="text-[13px] text-encre-doux">{t('Lieu de naissance')}</dt><dd className="mt-0.5 font-semibold">{t(e.lieu)}</dd></div>
                <div><dt className="text-[13px] text-encre-doux">{t('Votre lien')}</dt><dd className="mt-0.5 font-semibold">{t(e.lien)}</dd></div>
                <div className="col-span-2"><dt className="text-[13px] text-encre-doux">{t('Professeur principal')}</dt><dd className="mt-1 flex items-center gap-2.5 font-semibold"><Avatar name={e.pp.nom} size="sm" />{t(e.pp.nom)}</dd></div>
                <div className="col-span-2">
                  <dt className="text-[13px] text-encre-doux">{t('Scolarité payée')}</dt>
                  <dd className="mt-1.5"><Gauge value={(Math.min(e.paye, scolarite(etat.frais, e).du) / scolarite(etat.frais, e).du) * 100} label={t('Scolarité de {prenom}', { prenom: e.prenom })} /></dd>
                </div>
              </dl>
              <div className="border-t border-papier-ligne/70 p-4">
                <Button variant={actif ? 'quiet' : 'primary'} className="w-full" onClick={() => choisir(e.id)} disabled={actif}>
                  {actif ? t('{prenom} est affiché{v2}', { prenom: e.prenom, v2: e.sexe === 'F' ? 'e' : '' }) : t('Afficher {prenom}', { prenom: e.prenom })}
                </Button>
              </div>
            </article>
          );
        })}
      </div>
      <p className="mt-6 text-sm text-encre-doux">{t('Un enfant manque ? Le secrétariat de l’établissement peut le rattacher à votre compte.')}</p>
    </>
  );
}

/* ===============================================================
 * 3. Informations scolaires
 * ============================================================= */
export function InformationsScolaires() {
  return MODE_API ? <InformationsServeur /> : <InformationsScolairesDemo />;
}

function InformationsScolairesDemo() {
  const { enfant } = useEnfant();
  const [vue, setVue] = useState<'classe' | 'calendrier' | 'ecole'>('classe');
  const lignes = notesParEnfant[enfant.id];
  return (
    <>
      <Titre titre={t('Informations scolaires')} texte={t('La classe de {prenom}, ses professeurs et les dates à retenir.', { prenom: enfant.prenom })} />
      <div className="mb-5">
        <Segmented
          label={t('Rubrique')}
          value={vue}
          onChange={setVue}
          options={[{ value: 'classe', label: 'Classe et professeurs' }, { value: 'calendrier', label: 'Calendrier' }, { value: 'ecole', label: 'L’établissement' }]}
        />
      </div>

      {vue === 'classe' && (
        <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
          <Bloc titre={t(enfant.classe)}>
            <dl className="flex flex-col gap-4 text-[15px]">
              <div className="flex items-center gap-3"><Avatar name={enfant.pp.nom} /><div><dt className="text-[13px] text-encre-doux">{t('Professeur principal')}</dt><dd className="font-semibold">{t(enfant.pp.nom)}, {t(enfant.pp.matiere)}</dd></div></div>
              <div className="flex items-center gap-3"><span className="grid size-9 place-items-center rounded-full bg-papier-2 text-encre-doux"><MapPin className="size-4" aria-hidden /></span><div><dt className="text-[13px] text-encre-doux">{t('Salle')}</dt><dd className="font-semibold">{t(enfant.salle)}</dd></div></div>
              <div className="flex items-center gap-3"><span className="grid size-9 place-items-center rounded-full bg-papier-2 text-encre-doux"><CalendarDays className="size-4" aria-hidden /></span><div><dt className="text-[13px] text-encre-doux">{t('Année scolaire')}</dt><dd className="font-semibold">{t(ecole.annee)}{t(', séquence 2 en cours')}</dd></div></div>
            </dl>
          </Bloc>
          <Bloc titre={t('Matières et professeurs')}>
            <ul className="divide-y divide-papier-ligne/70">
              {lignes.map((l) => (
                <li key={l.matiere} className="flex items-center gap-3 py-3">
                  <Avatar name={l.prof} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{t(l.matiere)}</p>
                    <p className="truncate text-[13px] text-encre-doux">{t(l.prof)}</p>
                  </div>
                  <span className="rounded-lg bg-brand-50 px-2 py-1 text-xs font-bold text-brand-800" title={t('Coefficient')}>{t('coef.')} {l.coef}</span>
                </li>
              ))}
            </ul>
          </Bloc>
        </div>
      )}

      {vue === 'calendrier' && (
        <Bloc titre={t('Dates à retenir')}>
          <ol className="flex flex-col">
            {calendrier.map((c, i) => (
              <li key={c.titre} className="relative flex gap-5 pb-5 last:pb-0">
                {i < calendrier.length - 1 && <span className="absolute left-[7px] top-5 h-full w-[2px] bg-papier-2" aria-hidden />}
                <span className={cn('relative mt-1.5 size-4 shrink-0 rounded-full ring-4', i === 0 ? 'bg-brand-600 ring-brand-100' : 'bg-white ring-papier-2')} aria-hidden />
                <div>
                  <p className="font-display text-[15px] font-bold text-brand-700">{t(c.date)}</p>
                  <p className="text-[16px]">{t(c.titre)}</p>
                </div>
              </li>
            ))}
          </ol>
        </Bloc>
      )}

      {vue === 'ecole' && (
        <section className="seyes relative overflow-hidden rounded-[24px] bg-brand-950 p-7 text-white">
          <div className="flex items-center gap-4">
            <img src={logoFranck} alt="" className="size-14 rounded-2xl" />
            <div>
              <h2 className="font-display text-[26px] font-bold leading-tight tracking-[-0.02em]">{t(ecole.nom)}</h2>
              <p className="text-brand-200">{t(ecole.devise)}</p>
            </div>
          </div>
          <ul className="mt-7 grid gap-4 text-[15px] sm:grid-cols-3">
            <li className="flex items-start gap-3"><MapPin className="mt-0.5 size-5 text-brand-300" aria-hidden /><span>{t('Quartier')} {t(ecole.quartier)}<br />{t(ecole.ville)}</span></li>
            <li className="flex items-start gap-3"><Phone className="mt-0.5 size-5 text-brand-300" aria-hidden /><span className="select-all">{t(ecole.telephone)}</span></li>
            <li className="flex items-start gap-3"><Mail className="mt-0.5 size-5 text-brand-300" aria-hidden /><span className="select-all break-all">{t(ecole.email)}</span></li>
          </ul>
          <p className="mt-6 text-sm text-brand-200">{t('Secrétariat ouvert du lundi au vendredi, de 7 h 30 à 16 h, et le samedi de 8 h à 12 h.')}</p>
        </section>
      )}
    </>
  );
}

/* ===============================================================
 * 4. Notes et bulletins
 * ============================================================= */
export function NotesBulletins() {
  return MODE_API ? <NotesBulletinsServeur /> : <NotesBulletinsDemo />;
}

function NotesBulletinsDemo() {
  const { enfant } = useEnfant();
  const toast = useToast();
  const auj = new Date().toISOString().slice(0, 10);
  const etatTri = (tv: (typeof trimestresNotes)[number]) => (auj > tv.fin ? 'termine' : auj >= tv.debut ? 'en_cours' : 'a_venir');
  const courant = (trimestresNotes.find((tv) => etatTri(tv) !== 'termine') ?? trimestresNotes[2]).id;
  const [triId, setTriId] = useState(courant);
  const [vue, setVue] = useState<'s1' | 's2' | 't'>('t');
  const tri = trimestresNotes.find((tv) => tv.id === triId)!;
  // Seul le 1er trimestre a des notes publiées dans la démonstration
  const lignes = tri.id === 1 ? notesParEnfant[enfant.id] : [];
  const [sa, sb] = tri.sequences;
  const moyTri = (l: LigneNote) => (l.s2 === null ? l.s1 : (l.s1 + l.s2) / 2);
  const moyGenTri = () => {
    const c = lignes.reduce((s, l) => s + l.coef, 0);
    return c ? lignes.reduce((s, l) => s + moyTri(l) * l.coef, 0) / c : 0;
  };
  const enAttente = lignes.filter((l) => l.s2 === null);
  const provisoire = enAttente.length > 0;
  const annee = bulletins.filter((b) => b.enfant === enfant.id && b.annee === ecole.annee);
  const precedents = bulletins.filter((b) => b.enfant === enfant.id && b.annee !== ecole.annee);
  const bilans = anneesPrecedentes[enfant.id] ?? [];
  const [ouverte, setOuverte] = useState<string | null>(null);
  const r = rangs[enfant.id];
  const val = (l: LigneNote) => (vue === 's1' ? l.s1 : vue === 's2' ? l.s2 : moyTri(l));
  const moyVue = vue === 't' ? moyGenTri() : moyenne(lignes, vue);
  const Valeur = ({ v, prov }: { v: number | null; prov?: boolean }) => (v === null ? <span className="text-[13px] text-encre-pale">{t('À venir')}</span> : <span className="inline-flex flex-col items-end"><Grade value={v} />{prov && <span className="text-[11px] text-encre-pale">{t('provisoire')}</span>}</span>);

  return (
    <>
      <Titre titre={t('Notes et bulletins')} texte={t('{prenom} · {classe} · année {annee}. Les notes sont publiées après validation par l’établissement.', { prenom: enfant.prenom, classe: enfant.classe, annee: ecole.annee })} />

      {/* Les 3 trimestres de l'année */}
      <div className="mb-6 grid grid-cols-3 gap-2 sm:gap-3" role="tablist" aria-label={t('Trimestre')}>
        {trimestresNotes.map((tv) => {
          const e = etatTri(tv);
          const on = tv.id === triId;
          return (
            <button
              key={tv.id}
              role="tab"
              aria-selected={on}
              onClick={() => setTriId(tv.id)}
              className={cn(
                'min-w-0 cursor-pointer rounded-2xl p-3 text-left transition-colors sm:p-4',
                on ? 'bg-brand-700 text-white shadow-feuille sm:bg-brand-50 sm:text-encre sm:ring-2 sm:ring-inset sm:ring-brand-700' : 'bg-white ring-1 ring-inset ring-papier-ligne hover:ring-brand-200',
                !on && e === 'a_venir' && 'sm:bg-[repeating-linear-gradient(135deg,white_0_10px,var(--color-papier)_10px_20px)]',
              )}
            >
              <span className="block truncate text-[13px] font-bold sm:text-base">
                <span className="sm:hidden">{t(tv.court)}</span>
                <span className="hidden sm:inline">{t(tv.libelle)}{e === 'en_cours' ? t(' · en cours') : ''}</span>
              </span>
              <span className={cn('block truncate text-[11px] sm:hidden', on ? 'text-white/75' : 'text-encre-pale')}>{e === 'en_cours' ? t('en cours') : e === 'termine' ? t('terminé') : tv.quand.replace('À partir d’', '').replace('À partir du ', '').replace(' 2027', '')}</span>
              <span className="hidden text-[13px] text-encre-doux sm:block">{t(tv.quand)}</span>
              <span className="mt-2 hidden flex-wrap gap-1.5 sm:flex">
                {tv.sequences.map((n, i) => {
                  const fait = tv.id === 1 && (i === 0 || !notesParEnfant[enfant.id].some((l) => l.s2 === null));
                  const cours = e === 'en_cours' && !fait;
                  return <span key={n} className={cn('rounded-full px-2.5 py-0.5 text-xs font-bold', fait ? 'bg-valide/10 text-valide' : cours ? 'bg-brand-700 text-white' : 'bg-papier-2 text-encre-doux')}>{t('Séq.')} {n}{fait ? ' ✓' : cours ? t(' en cours') : ''}</span>;
                })}
                <span className="rounded-full bg-papier-2 px-2.5 py-0.5 text-xs font-bold text-encre-doux">{t(tv.bulletin)}</span>
              </span>
            </button>
          );
        })}
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.7fr_1fr]">
        {lignes.length === 0 ? (
          <Bloc>
            <div className="mx-auto max-w-md py-8 text-center">
              <span className="mx-auto grid size-14 place-items-center rounded-full bg-brand-50 text-brand-700"><CalendarDays className="size-6" aria-hidden /></span>
              <h2 className="mt-4 font-display text-[19px] font-bold">{t('Le')} {t(tri.libelle)} {t('n’a pas commencé')}</h2>
              <p className="mt-2 text-[15px] leading-relaxed text-encre-doux">
                {t('Il commence le')} <b className="text-encre">{new Date(tri.debut).toLocaleDateString(localeDates(), { day: 'numeric', month: 'long', year: 'numeric' })}</b>{t('. Les notes des')} <b className="text-encre">{t('séquences')} {sa} {t('et')} {sb}</b> {t('apparaîtront ici dès que l’école les publie, puis le bulletin du')} {t(tri.libelle)}{tri.id === 3 ? t(' avec le bilan de l’année') : ''}.
              </p>
              <p className="mt-3 text-[13px] text-encre-pale">{t('Vous recevrez une notification à chaque nouvelle note.')}</p>
            </div>
          </Bloc>
        ) : (
          <Bloc>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-[19px] font-bold">{t(tri.libelle)}</h2>
              {provisoire && <p className="text-[13px] text-encre-doux">{enAttente.length} {t('matière')}{enAttente.length > 1 ? 's' : ''} {t('en attente de note (')}{enAttente.map((l) => l.matiere).join(', ')}{t(', séq.')} {sb})</p>}
            </div>

            {/* Téléphone : séquence par séquence, ou le trimestre */}
            <div className="sm:hidden">
              <Segmented label={t('Afficher')} value={vue} onChange={setVue} options={[{ value: 's1', label: `Séq. ${sa}` }, { value: 's2', label: `Séq. ${sb}` }, { value: 't', label: 'Trimestre' }]} />
              <div className="my-4 rounded-2xl bg-brand-50 px-4 py-3">
                <p className="text-[13px] text-encre-doux">{vue === 't' ? t('Moyenne du {libelle}', { libelle: tri.libelle }) : t('Moyenne de la séquence {v1}', { v1: vue === 's1' ? sa : sb })}{(vue !== 's1' && provisoire) ? t(' (provisoire)') : ''}</p>
                <p className="font-display text-[32px] font-extrabold leading-tight text-brand-800 chiffres">{note(moyVue)}<span className="text-base font-semibold text-encre-doux">/20</span></p>
                <p className="text-[13px] text-encre-doux">{vue === 's1' ? t('Rang {v1}e sur {v2} · moyenne de la classe {v3}', { v1: r.s1[0], v2: r.s1[1], v3: note(r.moyClasse) }) : vue === 's2' ? t('Rang après validation des notes') : t('Le rang du trimestre figure sur le bulletin')}</p>
              </div>
              <ul className="flex flex-col gap-2">
                {lignes.map((l) => (
                  <li key={l.matiere} className="flex items-center gap-3 rounded-2xl px-3.5 py-3 ring-1 ring-inset ring-papier-ligne">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{t(l.matiere)}</p>
                      <p className="truncate text-xs text-encre-doux">{t('coef.')} {l.coef}{vue === 't' ? t(' · séq. {sa} : {v2} · séq. {sb} : {v4}', { sa, v2: note(l.s1), sb, v4: l.s2 === null ? 'à venir' : note(l.s2) }) : ` · ${l.prof}`}</p>
                    </div>
                    <Valeur v={val(l)} prov={vue === 't' && l.s2 === null} />
                  </li>
                ))}
              </ul>
            </div>

            {/* Écran large : tableau complet du trimestre */}
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full min-w-[560px] text-sm">
                <caption className="sr-only">{t('Notes du')} {t(tri.libelle)}</caption>
                <thead>
                  <tr className="whitespace-nowrap text-[12.5px] text-encre-doux">
                    <th className="px-3 py-2 text-left font-semibold">{t('Matière')}</th>
                    <th className="px-3 py-2 text-right font-semibold">{t('Coef.')}</th>
                    <th className="px-3 py-2 text-right font-semibold">{t('Séquence')} {sa}</th>
                    <th className="px-3 py-2 text-right font-semibold">{t('Séquence')} {sb}</th>
                    <th className="rounded-t-xl bg-brand-50 px-3 py-2 text-right font-semibold">{t('Moyenne du trimestre')}</th>
                  </tr>
                </thead>
                <tbody>
                  {lignes.map((l) => (
                    <tr key={l.matiere} className="border-t border-papier-ligne/80">
                      <td className="px-3 py-2.5"><p className="font-semibold">{t(l.matiere)}</p><p className="text-xs text-encre-doux">{t(l.prof)}</p></td>
                      <td className="px-3 py-2.5 text-right chiffres">{l.coef}</td>
                      <td className="px-3 py-2.5 text-right"><Valeur v={l.s1} /></td>
                      <td className="px-3 py-2.5 text-right"><Valeur v={l.s2} /></td>
                      <td className="bg-brand-50 px-3 py-2.5 text-right"><Valeur v={moyTri(l)} prov={l.s2 === null} /></td>
                    </tr>
                  ))}
                  <tr className="border-t border-papier-ligne/80 bg-papier font-bold">
                    <td className="px-3 py-3">{t('Moyenne générale')}</td>
                    <td />
                    <td className="px-3 py-3 text-right"><Valeur v={moyenne(lignes, 's1')} /></td>
                    <td className="px-3 py-3 text-right"><Valeur v={moyenne(lignes, 's2')} prov={provisoire} /></td>
                    <td className="bg-brand-100/70 px-3 py-3 text-right"><Valeur v={moyGenTri()} prov={provisoire} /></td>
                  </tr>
                  <tr className="border-t border-papier-ligne/80">
                    <td className="px-3 py-3">{t('Rang')} <span className="block text-xs font-normal text-encre-doux">{t('Moyenne de la classe à la séq.')} {sa} : {note(r.moyClasse)}</span></td>
                    <td />
                    <td className="px-3 py-3 text-right font-bold">{r.s1[0]}{t('e /')} {r.s1[1]}</td>
                    <td className="px-3 py-3 text-right text-[13px] text-encre-pale">{t('après validation')}</td>
                    <td className="rounded-b-xl bg-brand-50 px-3 py-3 text-right text-[13px] text-encre-pale">{t('sur le bulletin')}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Bloc>
        )}

        <Bloc titre={t('Bulletins {annee}', { annee: ecole.annee })}>
          <p className="-mt-3 mb-4 text-[13px] text-encre-doux">{t('Un bulletin par trimestre')}</p>
          <ul className="flex flex-col gap-2.5">
            {trimestresNotes.map((tv) => {
              const b = annee.find((x) => x.periode === tv.libelle);
              const publie = b?.etat === 'publie';
              return (
                <li key={tv.id} className={cn('rounded-2xl bg-papier p-4', !b && 'opacity-70')}>
                  <div className="flex items-start gap-3">
                    <span className={cn('grid size-10 shrink-0 place-items-center rounded-xl bg-white', publie ? 'text-brand-700' : 'text-encre-pale')}><FileBadge2 className="size-5" aria-hidden /></span>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{tv.id === 3 ? t('3e trimestre et bilan de l’année') : t(tv.libelle)}</p>
                      <p className="text-[13px] text-encre-doux">{b ? t(b.date) : t('À venir')} {t('· séquences')} {tv.sequences.join(' et ')}{tv.id === 3 ? t(', moyenne annuelle et décision de fin d’année') : ''}</p>
                      {publie && <p className="mt-1 text-[13px]">{t('Moyenne')} <b className="chiffres">{note(b.moyenne!)}</b> {t('· rang')} <b>{t(b.rang)}</b></p>}
                    </div>
                  </div>
                  {publie && <Button size="sm" variant="secondary" icon={Download} className="mt-3 w-full" onClick={() => toast(t('Bulletin du {periode} {annee} téléchargé (PDF).', { periode: b.periode, annee: b.annee }))}>{t('Télécharger le bulletin')}</Button>}
                </li>
              );
            })}
          </ul>

          {bilans.length > 0 && (
            <>
              <h3 className="mb-2 mt-6 font-display text-base font-bold">{t('Années précédentes')}</h3>
              <ul className="flex flex-col gap-2.5">
                {bilans.map((a) => {
                  const liste = precedents.filter((b) => b.annee === a.annee).sort((x, y) => x.periode.localeCompare(y.periode));
                  const open = ouverte === a.annee;
                  return (
                    <li key={a.annee} className="rounded-2xl bg-papier p-4">
                      <button className="flex w-full cursor-pointer items-center gap-3 text-left" aria-expanded={open} onClick={() => setOuverte(open ? null : a.annee)}>
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold">{t(a.annee)} · {liste.length} {t('bulletin')}{liste.length > 1 ? 's' : ''}</p>
                          <p className="text-[13px] text-encre-doux">{t('Moyenne annuelle')} <b className="chiffres text-encre">{note(a.moyenne)}</b> · {t(a.decision)}</p>
                        </div>
                        <span className="text-sm font-semibold text-brand-700">{open ? t('Masquer') : t('Voir')}</span>
                      </button>
                      {open && (
                        <ul className="mt-3 flex flex-col gap-2 border-t border-papier-ligne pt-3">
                          {liste.map((b) => (
                            <li key={b.id} className="flex items-center gap-3">
                              <div className="min-w-0 flex-1"><p className="text-sm font-semibold">{t(b.periode)}</p><p className="text-xs text-encre-doux">{t('Moyenne')} {note(b.moyenne!)} {t('· rang')} {b.rang}</p></div>
                              <Button size="sm" variant="quiet" icon={Download} onClick={() => toast(t('Bulletin du {periode} {annee} téléchargé (PDF).', { periode: b.periode, annee: b.annee }))}>{t('PDF')}</Button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          <p className="mt-4 text-[13px] text-encre-doux">{t('Un bulletin publié ne change plus. En cas de correction, une nouvelle version est publiée et vous êtes prévenu.')}</p>
        </Bloc>
      </div>
    </>
  );
}

/* ===============================================================
 * 5. Paiements et historique
 * ============================================================= */
/** Mode serveur : prix et paiements lus dans MySQL. Démonstration : données du navigateur. */
export function PaiementsHistorique() {
  return MODE_API ? <PaiementsServeur /> : <PaiementsDemo />;
}

function PaiementsDemo() {
  const { enfant } = useEnfant();
  const [payer, setPayer] = useState(false);
  // Paiements faits en ligne pendant la visite (démonstration)
  const [enLigne, setEnLigne] = useState<Paiement[]>([]);
  const { etat } = useSecretariat();
  const { du, paye: payeTotal, reste, tranches, prochaine } = scolarite(etat.frais, enfant, enLigne.reduce((s, p) => s + p.montant, 0));
  const historique = [...enLigne, ...paiements.filter((p) => p.enfant === enfant.id)];

  return (
    <>
      <Titre titre={t('Paiements et historique')} texte={t('Scolarité de {prenom} en {classe} : {v3} pour l’année (prix fixé par l’école).', { prenom: enfant.prenom, classe: enfant.classe, v3: fcfa(du) })} />

      <div className="grid gap-6 lg:grid-cols-[1fr_1.15fr]">
        <section className={cn('relative overflow-hidden rounded-[24px] p-6 text-white shadow-leve sm:p-7', reste ? 'seyes bg-brand-950' : 'bg-valide')}>
          <p className="text-sm opacity-80">{t('Reste à payer')}</p>
          <p className="mt-2 font-display text-[44px] font-extrabold leading-none tracking-[-0.04em] chiffres">{fcfa(reste).replace(' FCFA', '')}<span className="ml-2 text-lg font-semibold tracking-normal opacity-80">{t('FCFA')}</span></p>
          <Gauge value={(Math.min(payeTotal, du) / du) * 100} label={t('Scolarité payée')} className="mt-5 [&_span]:text-white" />
          {reste > 0 ? (
            <div className="mt-6 rounded-2xl bg-white p-5 text-encre">
              <p className="font-display text-lg font-bold">{t('Payer sans vous déplacer')}</p>
              <p className="mt-1 text-[14px] leading-relaxed text-encre-doux">{t('Payez en ligne par MTN Mobile Money ou Orange Money. Vous confirmez sur votre téléphone et le reçu arrive tout de suite.')}</p>
              <div className="mt-4 flex items-center gap-2" aria-hidden>
                <span className="grid h-7 place-items-center rounded-md bg-[#FFCC00] px-2 text-[11px] font-black text-encre">{t('MoMo')}</span>
                <span className="grid h-7 place-items-center rounded-md bg-[#FF7900] px-2 text-[11px] font-black text-white">{t('Orange')}</span>
              </div>
              <Button size="lg" icon={Wallet} className="mt-4 w-full" onClick={() => setPayer(true)}>
                {t('Payer maintenant')}{prochaine ? ` · ${fcfa(Math.min(prochaine.montant - prochaine.paye, reste))}` : ''}
              </Button>
              <p className="mt-3 text-center text-[13px] text-encre-doux">{t('Vous pouvez aussi payer en espèces au secrétariat.')}</p>
            </div>
          ) : (
            <p className="mt-6 flex items-center gap-2 text-[15px]"><CheckCheck className="size-5" aria-hidden />{t('Toutes les tranches sont réglées. Merci.')}</p>
          )}
        </section>

        <Bloc titre={t('Échéancier')}>
          <ol className="flex flex-col">
            {tranches.map((tv, i) => {
              const ok = tv.paye >= tv.montant;
              const partiel = !ok && tv.paye > 0;
              return (
                <li key={tv.libelle} className="relative flex items-center gap-4 pb-5 last:pb-0">
                  {i < tranches.length - 1 && <span className={cn('absolute left-[13px] top-8 h-[calc(100%-20px)] w-[2px]', ok ? 'bg-valide' : 'bg-papier-2')} aria-hidden />}
                  <span className={cn('relative grid size-7 shrink-0 place-items-center rounded-full', ok ? 'bg-valide text-white' : 'bg-white ring-2 ring-stylo/40')}>
                    {ok ? <Check className="size-4" aria-hidden /> : <span className="size-2 rounded-full bg-stylo" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{t(tv.libelle)}</p>
                    <p className="text-[13px] text-encre-doux">{ok ? t('Payée') : partiel ? t('{v1} payés, reste {v2}', { v1: fcfa(tv.paye), v2: fcfa(tv.montant - tv.paye) }) : t('À payer avant le {limite}', { limite: tv.limite })}</p>
                  </div>
                  <span className={cn('font-display font-bold chiffres', !ok && 'text-stylo')}>{fcfa(tv.montant)}</span>
                </li>
              );
            })}
          </ol>
        </Bloc>
      </div>

      <Bloc titre={t('Historique des paiements')} className="mt-6">
        <ul className="divide-y divide-papier-ligne/70">
          {historique.map((p) => (
            <li key={p.recu} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3.5">
              <span className="grid size-10 place-items-center rounded-xl bg-valide-50 text-valide"><Wallet className="size-[18px]" aria-hidden /></span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{t(p.libelle)}</p>
                <p className="text-[13px] text-encre-doux">{t(p.date)} · {t(p.mode)}{p.caissier === 'Paiement en ligne' ? t(' · en ligne') : ''}</p>
              </div>
              <span className="font-display font-bold text-valide chiffres">+ {fcfa(p.montant)}</span>
              <Link to="/parent/recus" className="w-full text-right text-[13px] font-semibold text-brand-700 hover:underline sm:w-auto">{t('Reçu')} {t(p.recu)}</Link>
            </li>
          ))}
        </ul>
      </Bloc>

      {payer && (
        <PaiementEnLigne
          enfant={enfant}
          reste={reste}
          prochaine={prochaine ? { libelle: prochaine.libelle, montant: prochaine.montant - prochaine.paye } : undefined}
          onClose={() => setPayer(false)}
          onPaye={(montant, operateur, recu) =>
            setEnLigne((l) => [
              { id: Date.now(), enfant: enfant.id, date: '25/11/2026', libelle: prochaine ? `Scolarité, ${prochaine.libelle}` : 'Scolarité', mode: operateur.startsWith('MTN') ? 'MTN MoMo' : 'Orange Money', montant, recu, caissier: 'Paiement en ligne' },
              ...l,
            ])
          }
        />
      )}
    </>
  );
}

/* ===============================================================
 * 6. Reçus
 * ============================================================= */
export function Recus() {
  return MODE_API ? <RecusServeur /> : <RecusDemo />;
}

function RecusDemo() {
  const { enfant } = useEnfant();
  const toast = useToast();
  const [tous, setTous] = useState(false);
  const [vu, setVu] = useState<Paiement | null>(null);
  const liste = paiements.filter((p) => tous || p.enfant === enfant.id);
  const nomEnfant = (id: number) => enfants.find((e) => e.id === id)!;

  return (
    <>
      <Titre
        titre={t('Reçus')}
        texte={t('Chaque paiement confirmé par l’école donne un reçu numéroté. Vous pouvez l’afficher ou le télécharger à tout moment.')}
        action={<Segmented label={t('Afficher')} value={tous ? 'tous' : 'un'} onChange={(v) => setTous(v === 'tous')} options={[{ value: 'un', label: enfant.prenom }, { value: 'tous', label: 'Tous mes enfants' }]} />}
      />
      <ul className="grid gap-4 sm:grid-cols-2">
        {liste.map((p) => {
          const e = nomEnfant(p.enfant);
          return (
            <li key={p.id} className="relative overflow-hidden rounded-[22px] bg-white shadow-feuille">
              <div className="flex items-start justify-between gap-3 border-b border-dashed border-papier-ligne p-5">
                <div className="min-w-0">
                  <p className="font-mono text-[13px] font-semibold text-encre-doux">{t(p.recu)}</p>
                  <p className="mt-1 font-semibold">{t(p.libelle)}</p>
                  <p className="text-[13px] text-encre-doux">{t(e.prenom)}, {t(e.classe)}</p>
                </div>
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-valide-50 text-valide"><Receipt className="size-5" aria-hidden /></span>
              </div>
              <div className="flex items-end justify-between gap-3 p-5">
                <div>
                  <p className="font-display text-[26px] font-extrabold leading-none tracking-[-0.03em] chiffres">{fcfa(p.montant)}</p>
                  <p className="mt-1.5 text-[13px] text-encre-doux">{t(p.date)} · {t(p.mode)}</p>
                </div>
                <div className="flex gap-1">
                  <Button size="sm" variant="ghost" icon={Eye} onClick={() => setVu(p)} aria-label={t('Afficher le reçu {recu}', { recu: p.recu })}>{t('Voir')}</Button>
                  <Button size="sm" variant="secondary" icon={Download} onClick={() => toast(t('Reçu {recu} téléchargé (PDF).', { recu: p.recu }))} aria-label={t('Télécharger le reçu {recu}', { recu: p.recu })}>{t('PDF')}</Button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      {vu && (
        <Modal title={t('Reçu {recu}', { recu: vu.recu })} onClose={() => setVu(null)} width="max-w-md" footer={<><Button variant="secondary" onClick={() => setVu(null)}>{t('Fermer')}</Button><Button icon={Download} onClick={() => toast(t('Reçu {recu} téléchargé (PDF).', { recu: vu.recu }))}>{t('Télécharger')}</Button></>}>
          <div className="rounded-2xl border border-papier-ligne p-5">
            <div className="flex items-center justify-between border-b-2 border-encre pb-3">
              <div>
                <p className="font-display font-bold">{t(ecole.nom)}</p>
                <p className="text-xs text-encre-doux">{t(ecole.ville)} · {t(ecole.telephone)}</p>
              </div>
              <img src={logoFranck} alt="" className="size-9" />
            </div>
            <dl className="mt-3 divide-y divide-papier-ligne/70 text-sm">
              {[
                ['Élève', `${nomEnfant(vu.enfant).nom} ${nomEnfant(vu.enfant).prenom}`],
                ['Classe', nomEnfant(vu.enfant).classe],
                ['Matricule', nomEnfant(vu.enfant).matricule],
                ['Objet', vu.libelle],
                ['Date', vu.date],
                ['Mode', vu.mode],
                ...(vu.reference ? [['Référence', vu.reference]] : []),
                ['Encaissé par', vu.caissier],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4 py-2"><dt className="text-encre-doux">{t(k)}</dt><dd className="text-right font-semibold">{t(v)}</dd></div>
              ))}
            </dl>
            <div className="mt-3 flex items-center justify-between rounded-xl bg-valide-50 px-4 py-3">
              <span className="font-semibold text-valide-700">{t('Montant payé')}</span>
              <span className="font-display text-xl font-extrabold text-valide-700 chiffres">{fcfa(vu.montant)}</span>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}

/* ===============================================================
 * 7. Notifications
 * ============================================================= */
export function Notifications() {
  const [lues, setLues] = useState<number[]>(notificationsParent.filter((n) => n.lu).map((n) => n.id));
  const [filtre, setFiltre] = useState<'toutes' | 'non_lues'>('toutes');
  const { liste: toutes, marquerAvis } = useToutesNotifications(lues);
  const liste = toutes.filter((n) => filtre === 'toutes' || !n.lu);
  const jours = [...new Set(liste.map((n) => n.jour))];
  const nonLues = toutes.filter((n) => !n.lu).length;
  const lire = (n: NotifAffichee) => (n.avis ? marquerAvis([n.avis]) : setLues([...new Set([...lues, n.id])]));

  return (
    <>
      <Titre
        titre={t('Notifications')}
        texte={t('Paiements, notes, retards et messages de l’établissement concernant vos enfants.')}
        action={nonLues > 0 ? <Button variant="secondary" icon={CheckCheck} onClick={() => { setLues(notificationsParent.map((n) => n.id)); marquerAvis(toutes.filter((n) => n.avis).map((n) => n.avis!)); }}>{t('Tout marquer comme lu')}</Button> : undefined}
      />
      <div className="mb-5">
        <Segmented label={t('Filtrer')} value={filtre} onChange={setFiltre} options={[{ value: 'toutes', label: 'Toutes' }, { value: 'non_lues', label: 'Non lues', count: nonLues }]} />
      </div>
      {liste.length === 0 ? (
        <Bloc><p className="flex items-center gap-3 py-6 text-encre-doux"><BellRing className="size-5" aria-hidden />{t('Vous avez tout lu. Les prochaines notifications apparaîtront ici.')}</p></Bloc>
      ) : (
        jours.map((j) => (
          <section key={j} className="mb-6">
            <h2 className="mb-2.5 text-sm font-semibold text-encre-doux">{t(j)}</h2>
            <ul className="flex flex-col gap-2.5">
              {liste.filter((n) => n.jour === j).map((n) => {
                const ic = iconeNotif[n.type];
                const lu = n.lu;
                const e = n.enfant ? enfants.find((x) => x.id === n.enfant) : null;
                return (
                  <li key={n.id}>
                    <button onClick={() => lire(n)} className={cn('flex w-full cursor-pointer gap-4 rounded-[20px] p-4 text-left transition-colors sm:p-5', lu ? 'bg-white shadow-feuille' : 'bg-white shadow-feuille ring-2 ring-brand-200')}>
                      <span className={cn('grid size-11 shrink-0 place-items-center rounded-2xl', ic.teinte)}><ic.icon className="size-5" aria-hidden /></span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                          <span className="font-semibold text-encre">{t(n.titre)}</span>
                          {e ? <Pill tone="neutre" dot={false}>{t(e.prenom)}</Pill> : <Pill tone="feutre" dot={false}>{t('Établissement')}</Pill>}
                          {!lu && <span className="size-2 rounded-full bg-brand-600" aria-label={t('Non lue')} />}
                        </span>
                        <span className="mt-1 block text-[15px] leading-relaxed text-encre-doux">{t(n.texte)}</span>
                        <span className="mt-1.5 flex flex-wrap items-center gap-x-3 text-xs text-encre-pale">{t(n.quand)}{n.lien && <Link to={n.lien} onClick={(ev) => { ev.stopPropagation(); lire(n); }} className="text-[13px] font-semibold text-brand-700 hover:underline">{n.type === 'emploi' ? t('Voir l’emploi du temps') : n.type === 'paiement' ? t('Voir les paiements') : n.type === 'note' ? t('Voir les notes') : t('Voir les présences')} →</Link>}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))
      )}
    </>
  );
}

/* ===============================================================
 * 8. Paramètres du compte
 * ============================================================= */
export function ParametresCompte() {
  const toast = useToast();
  const [prefs, setPrefs] = useState({ paiements: true, notes: true, absences: true, ecole: true, sms: true });
  const options: { id: keyof typeof prefs; label: string; aide: string }[] = [
    { id: 'paiements', label: 'Paiements et rappels d’échéance', aide: 'Paiement reçu, tranche à venir.' },
    { id: 'notes', label: 'Notes et bulletins', aide: 'Nouvelles notes, bulletin disponible.' },
    { id: 'absences', label: 'Absences et retards', aide: 'Dès qu’ils sont signalés par l’école.' },
    { id: 'ecole', label: 'Messages de l’établissement', aide: 'Réunions, calendrier, informations.' },
    { id: 'sms', label: 'Recevoir aussi par SMS', aide: 'En plus de la notification dans l’espace.' },
  ];

  return (
    <>
      <Titre titre={t('Paramètres du compte')} texte={t('Vos informations, votre mot de passe et ce que vous souhaitez recevoir.')} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Bloc titre={t('Mes informations')}>
          <div className="mb-5 flex items-center gap-4">
            <Avatar name={parent.nom} size="xl" />
            <div>
              <p className="font-display text-xl font-bold">{t(parent.nom)}</p>
              <p className="text-sm text-encre-doux">{t('Parent de')} {enfants.map((e) => e.prenom).join(' et ')}</p>
            </div>
          </div>
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); toast(t('Vos informations sont enregistrées.')); }}>
            <div><label htmlFor="p-tel" className="field-label">{t('Téléphone')}</label><input id="p-tel" type="tel" defaultValue={parent.telephone} className="field-input" autoComplete="tel" /><p className="field-hint">{t('Sert à vous connecter et à recevoir les codes par SMS.')}</p></div>
            <div><label htmlFor="p-mail" className="field-label">{t('E-mail (facultatif)')}</label><input id="p-mail" type="email" defaultValue={parent.email} className="field-input" autoComplete="email" /></div>
            <div><label htmlFor="p-adr" className="field-label">{t('Adresse')}</label><input id="p-adr" defaultValue={parent.adresse} className="field-input" autoComplete="street-address" /></div>
            <Button type="submit" className="justify-self-start">{t('Enregistrer')}</Button>
          </form>
        </Bloc>

        <div className="flex flex-col gap-6">
          <Bloc titre={t('Notifications')}>
            <ul className="flex flex-col gap-2">
              {options.map((o) => (
                <li key={o.id}>
                  <label className="flex min-h-14 cursor-pointer items-center justify-between gap-4 rounded-xl px-1 py-2">
                    <span><span className="block font-medium">{t(o.label)}</span><span className="block text-[13px] text-encre-doux">{t(o.aide)}</span></span>
                    <span className="relative inline-flex shrink-0">
                      <input type="checkbox" checked={prefs[o.id]} onChange={() => setPrefs({ ...prefs, [o.id]: !prefs[o.id] })} className="peer sr-only" />
                      <span className="h-7 w-12 rounded-full bg-papier-ligne transition-colors peer-checked:bg-brand-700 peer-focus-visible:ring-2 peer-focus-visible:ring-brand-500 peer-focus-visible:ring-offset-2" />
                      <span className="absolute left-0.5 top-0.5 size-6 rounded-full bg-white shadow transition-transform peer-checked:translate-x-5" />
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </Bloc>
          <Bloc titre={t('Sécurité')}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="flex items-start gap-3 text-[15px]"><KeyRound className="mt-0.5 size-5 shrink-0 text-encre-doux" aria-hidden />{t('Votre code de 6 chiffres vient du secrétariat. Oublié, ou vu par quelqu’un d’autre ? Demandez au secrétariat de vous le redonner ou d’en donner un nouveau.')}</p>
            </div>
          </Bloc>
        </div>
      </div>
    </>
  );
}
