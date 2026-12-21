import { localeDates } from '../../lib/langue';
/* eslint-disable react-refresh/only-export-components -- composants et calculs partagés par les pages parent */
import { cn } from '@/lib/utils';
import { AlertTriangle, ArrowRight, CalendarDays, CalendarX2, Camera, Check, ChevronDown, ChevronLeft, ChevronRight, Clock, FileText, Printer, X } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button, Feuille, Modal, Pill, useToast } from '@/components/kit';
import { entete, html, imprimer } from '@/lib/imprimer';
import { bornesPlage, casesDuJour, dureePlage, isoJour, isoMinute as isoMinuteLocal, jours, lignesHoraires, MOTIFS_JUSTIFICATION, texteDuree, type Absence, type Creneau, type Etat, type Justification } from '../secretariat/donnees';
import { useSecretariat, visibles } from '../secretariat/store';
import { useEnfant } from './EspaceParent';
import { EmploiDuTempsServeur, PresencesServeur } from './ParentServeur';
import { MODE_API } from '@/lib/api';
import { t } from '@/lib/langue';

/**
 * Emploi du temps et présences de l'enfant (maquette validée le 04/12, décision 058).
 * Le parent lit les mêmes données que la secrétaire et les enseignants :
 * l'emploi du temps de la classe (créé par la secrétaire) et les appels faits à chaque cours.
 * Il ne modifie jamais un appel : il peut seulement envoyer une justification, que l'école accepte ou refuse.
 */

/* ---------------------------------------------------------------
 * Calculs
 * ------------------------------------------------------------- */
type Jour = Creneau['jour'];
const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};
const bornes = (plage: string) => {
  const [a, b] = plage.split(' – ');
  return { debut: minutes(a), fin: minutes(b ?? a), texteDebut: a, texteFin: b ?? '' };
};
/** « 07:30 – 08:25 » → { debut: '07:30', fin: '08:25' }, pour placer un cours dans la grille. */
const momentDe = (plage: string) => {
  const [debut, fin] = bornesPlage(plage);
  return { debut, fin };
};
/** Jour de la semaine (Lundi…Vendredi) d'une date ; undefined le week-end. */
export const jourDe = (d: Date) => jours[(d.getDay() + 6) % 7] as Jour | undefined;
const hm = (iso: string) => iso.slice(11, 16);
const jjmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const dateLongue = (d: Date) => d.toLocaleDateString(localeDates(), { weekday: 'long', day: 'numeric', month: 'long' });

/** Élève (données de l'école) correspondant à l'enfant affiché. */
export function useEleve() {
  const { enfant } = useEnfant();
  const { etat } = useSecretariat();
  const eleve = etat.eleves.find((e) => e.id === enfant.id);
  const classe = eleve ? visibles(etat.classes).find((c) => c.nom === eleve.classe) : undefined;
  const creneaux = eleve ? etat.creneaux.filter((c) => c.classe === eleve.classe) : [];
  return { etat, enfant, eleve, classe, creneaux };
}

export type EtatCours = 'present' | 'absent' | 'retard' | 'en_cours' | 'a_venir' | 'sans_appel';
export interface CoursDuJour {
  c: Creneau;
  etat: EtatCours;
  minutesRetard?: number;
  appelLe?: string;
  prof?: string;
  absence?: Absence;
}

/** Les cours d'un élève à une date, avec le résultat de l'appel de chaque cours. */
export function coursDuJour(etat: Etat, eleveId: number, classe: string, date: Date): CoursDuJour[] {
  const jour = jourDe(date);
  const iso = isoJour(date);
  const maintenant = new Date();
  const memeJour = isoJour(maintenant) === iso;
  const nowMin = maintenant.getHours() * 60 + maintenant.getMinutes();
  return etat.creneaux
    .filter((c) => c.classe === classe && c.jour === jour)
    .sort((a, b) => a.plage.localeCompare(b.plage))
    .map((c) => {
      const appel = etat.appels.find((a) => a.creneauId === c.id && a.date === iso);
      if (appel) {
        const s = appel.signales.find((x) => x.eleveId === eleveId);
        const absence = etat.absences.find((a) => a.appelId === appel.id && a.eleveId === eleveId && a.etat === 'actif');
        if (!s) return { c, etat: 'present', appelLe: appel.modifieLe ?? appel.valideLe, prof: appel.prof };
        return { c, etat: s.statut === 'retard' ? 'retard' : 'absent', minutesRetard: s.minutes, appelLe: appel.modifieLe ?? appel.valideLe, prof: appel.prof, absence };
      }
      const b = bornes(c.plage);
      // Pas d'appel enregistré : une absence saisie par le secrétariat compte quand même
      const saisie = iso < isoJour(maintenant) || (memeJour && nowMin >= b.debut) ? etat.absences.find((a) => a.eleveId === eleveId && a.date === iso && a.etat === 'actif' && (a.creneau === c.plage || a.creneau === 'Journée')) : undefined;
      if (saisie) return { c, etat: saisie.type === 'retard' ? 'retard' : 'absent', minutesRetard: saisie.duree ? parseInt(saisie.duree, 10) : undefined, absence: saisie };
      if (!memeJour || nowMin < b.debut) return { c, etat: memeJour || iso > isoJour(maintenant) ? 'a_venir' : 'sans_appel' };
      return { c, etat: nowMin < b.fin ? 'en_cours' : 'sans_appel' };
    });
}

/** Jour affiché par défaut : aujourd'hui, ou lundi prochain le week-end. */
export function jourScolaire() {
  const d = new Date();
  if (jourDe(d)) return { date: d, aujourdhui: true };
  while (!jourDe(d)) d.setDate(d.getDate() + 1);
  return { date: d, aujourdhui: false };
}

export type StatutParent = 'non_justifiee' | 'en_attente' | 'justifiee' | 'refusee';
export const derniereJustification = (etat: Etat, absenceId: number) =>
  etat.justifications.filter((j) => j.absenceId === absenceId).sort((a, b) => b.envoyeLe.localeCompare(a.envoyeLe))[0] as Justification | undefined;
export function statutParent(etat: Etat, a: Absence): StatutParent {
  if (a.statut !== 'non_justifiee') return a.statut;
  return derniereJustification(etat, a.id)?.statut === 'refusee' ? 'refusee' : 'non_justifiee';
}
export const STATUTS_PARENT: Record<StatutParent, { label: string; tone: 'stylo' | 'encre' | 'valide' | 'orange' }> = {
  non_justifiee: { label: 'Non justifiée', tone: 'stylo' },
  en_attente: { label: 'En attente', tone: 'encre' },
  justifiee: { label: 'Justifiée', tone: 'valide' },
  refusee: { label: 'Refusée', tone: 'orange' },
};

/** Absences et retards non justifiés des enfants du parent (badge du menu). */
export const aJustifier = (etat: Etat, ids: number[]) => visibles(etat.absences).filter((a) => ids.includes(a.eleveId) && a.statut === 'non_justifiee').length;

/* ---------------------------------------------------------------
 * Éléments communs
 * ------------------------------------------------------------- */
function Bloc({ titre, children, action, className }: { titre?: ReactNode; children: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <section className={cn('min-w-0 rounded-[22px] bg-white p-5 shadow-feuille sm:p-6', className)}>
      {titre && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <h2 className="font-display text-[19px] font-bold tracking-[-0.015em]">{titre}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
function Titre({ titre, texte, action }: { titre: string; texte?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="font-display text-[30px] font-bold leading-[1.1] tracking-[-0.03em] sm:text-[36px]">{t(titre)}</h1>
        {texte && <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-encre-doux">{texte}</p>}
      </div>
      {action}
    </div>
  );
}
function Chiffre({ label, valeur, alerte }: { label: string; valeur: ReactNode; alerte?: boolean }) {
  return (
    <div className={cn('min-w-0 rounded-2xl bg-white px-4 py-3 shadow-feuille', alerte && 'ring-2 ring-inset ring-stylo/30')}>
      <p className="truncate text-[13px] text-encre-doux">{t(label)}</p>
      <p className={cn('truncate font-display text-[22px] font-extrabold chiffres', alerte && 'text-stylo')}>{valeur}</p>
    </div>
  );
}

const PASTILLES: Record<EtatCours, { label: (f: boolean, r?: number) => string; classe: string; icone?: ReactNode }> = {
  present: { label: (f) => `Présent${f ? 'e' : ''}`, classe: 'bg-valide-50 text-valide-700', icone: <Check className="size-3.5" aria-hidden /> },
  absent: { label: (f) => `Absent${f ? 'e' : ''}`, classe: 'bg-stylo-50 text-stylo', icone: <X className="size-3.5" aria-hidden /> },
  retard: { label: (_f, r) => `Retard${r ? ` ${r} min` : ''}`, classe: 'bg-orange-50 text-[#B45309]', icone: <Clock className="size-3.5" aria-hidden /> },
  en_cours: { label: () => 'Appel pas encore fait', classe: 'bg-brand-50 text-brand-700' },
  a_venir: { label: () => 'À venir', classe: 'bg-papier-2 text-encre-doux' },
  sans_appel: { label: () => 'Appel non fait', classe: 'bg-papier-2 text-encre-doux' },
};
export function Pastille({ e, fille }: { e: CoursDuJour; fille: boolean }) {
  const p = PASTILLES[e.etat];
  return <span className={cn('inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[12.5px] font-bold', p.classe)}>{p.icone}{p.label(fille, e.minutesRetard)}</span>;
}

/** Une ligne de cours : heure, matière, enseignant et résultat de l'appel. */
function LigneCours({ e, fille, avecAppel = true }: { e: CoursDuJour; fille: boolean; avecAppel?: boolean }) {
  const b = bornes(e.c.plage);
  const signale = e.etat === 'absent' || e.etat === 'retard';
  const detail = e.appelLe ? t('Appel fait à {heure} par {prof}', { heure: hm(e.appelLe), prof: e.prof ?? '' }) : `${e.c.prof} · ${e.c.salle}`;
  return (
    <li className={cn('flex items-center gap-3 rounded-2xl p-3 ring-1 ring-inset sm:gap-4 sm:px-4', signale ? 'bg-stylo-50/50 ring-stylo/30' : e.etat === 'en_cours' ? 'bg-brand-50/60 ring-brand-200' : 'bg-white ring-papier-ligne')}>
      <span className="w-12 shrink-0 font-display font-bold leading-tight text-brand-700 chiffres">{t(b.texteDebut)}<span className="block text-xs font-medium text-encre-pale">{t(b.texteFin)}</span></span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{t(e.c.matiere)}</span>
        <span className="block text-[13px] leading-snug text-encre-doux">{avecAppel ? t(detail) : `${e.c.prof} · ${e.c.salle}`}</span>
        {e.c.changement && e.c.modifieLe && recent(e.c.modifieLe) && <span className="block text-[12.5px] font-semibold text-[#B45309]">{t('Horaire modifié le')} {jjmm(e.c.modifieLe)}</span>}
      </span>
      {avecAppel && <Pastille e={e} fille={fille} />}
    </li>
  );
}
const recent = (iso: string, jours = 7) => Date.now() - new Date(iso).getTime() < jours * 86400000;

/** Bloc « Aujourd'hui » : les cours du jour et le résultat de chaque appel (accueil et page Présences). */
export function BlocAujourdhui({ titreCourt = false }: { titreCourt?: boolean }) {
  const { etat, eleve, enfant } = useEleve();
  if (!eleve) return null;
  const { date, aujourdhui } = jourScolaire();
  const liste = coursDuJour(etat, eleve.id, eleve.classe, date);
  const faits = liste.filter((x) => x.appelLe).length;
  const signales = liste.filter((x) => x.etat === 'absent' || x.etat === 'retard');
  const fille = eleve.sexe === 'F';
  const titre = titreCourt ? (aujourdhui ? 'Aujourd’hui' : `${jourDe(date)} prochain`) : aujourdhui ? `Aujourd’hui en ${eleve.classe}` : `${jourDe(date)} en ${eleve.classe}`;
  return (
    <Bloc titre={t(titre)} action={!titreCourt && <Link to="/parent/emploi-du-temps" className="text-sm font-semibold text-brand-700 hover:underline">{t('Emploi du temps')}</Link>}>
      <p className="-mt-3 mb-3 text-[13px] text-encre-doux">
        {liste.length === 0
          ? t('Pas de cours.')
          : aujourdhui
            ? t('{v1} · {faits} appel{v3} sur {length}{v5}', { v1: dateLongue(date), faits, v3: faits > 1 ? 's' : '', length: liste.length, v5: signales.length ? ` · ${signales.length} ${t(signales.length > 1 ? 'signalements' : signales[0].etat === 'retard' ? 'retard' : 'absence')}` : '' })
            : t('Pas de cours aujourd’hui. Voici les cours de {v1}.', { v1: dateLongue(date) })}
      </p>
      {liste.length === 0 ? (
        <p className="rounded-xl bg-papier px-4 py-3 text-sm text-encre-doux">{etat.creneaux.some((c) => c.classe === eleve.classe) ? t('{prenom} n’a pas cours ce jour-là.', { prenom: enfant.prenom }) : t('L’emploi du temps de la {classe} n’est pas encore publié par l’école.', { classe: eleve.classe })}</p>
      ) : (
        <ul className="flex flex-col gap-2">{liste.map((x) => <LigneCours key={x.c.id} e={x} fille={fille} avecAppel={aujourdhui} />)}</ul>
      )}
    </Bloc>
  );
}

/** Alerte en haut de l'accueil : absence ou retard signalé aujourd'hui. */
export function AlertesDuJour() {
  const { etat, eleve } = useEleve();
  if (!eleve || !jourDe(new Date())) return null;
  const liste = coursDuJour(etat, eleve.id, eleve.classe, new Date()).filter((x) => x.etat === 'absent' || x.etat === 'retard');
  if (!liste.length) return null;
  const fille = eleve.sexe === 'F';
  const presents = coursDuJour(etat, eleve.id, eleve.classe, new Date()).filter((x) => x.etat === 'present').map((x) => x.c.matiere);
  return (
    <>
      {liste.map((x) => {
        const statut = x.absence ? statutParent(etat, x.absence) : 'non_justifiee';
        return (
          <li key={x.c.id} className="flex flex-col gap-3 rounded-[20px] bg-white p-4 shadow-feuille ring-2 ring-inset ring-stylo/25 sm:flex-row sm:items-center sm:p-5">
            <div className="flex flex-1 items-start gap-4">
              <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-stylo-50 text-stylo"><AlertTriangle className="size-5" aria-hidden /></span>
              <p className="pt-1 text-[16px] leading-relaxed text-encre-doux">
                <b className="text-encre">{t(eleve.prenom)} {x.etat === 'retard' ? t('est arrivé{v1} en retard', { v1: fille ? 'e' : '' }) : t('est absent{v1}', { v1: fille ? 'e' : '' })}</b> {t('au cours de')} {t(x.c.matiere)} ({t(x.c.plage)}{x.minutesRetard ? t(', {minutesRetard} min', { minutesRetard: x.minutesRetard }) : ''}{t('). Signalé par')} {x.prof} {t('à')} {x.appelLe && hm(x.appelLe)}.
                {presents.length > 0 && <> {fille ? t('Elle') : t('Il')} {t('était présent')}{fille ? 'e' : ''} {t('en')} {presents.join(', ')}.</>}
                {statut === 'en_attente' && <> <b className="text-brand-700">{t('Votre justification est en attente.')}</b></>}
              </p>
            </div>
            {statut === 'non_justifiee' && x.absence && (
              <Link to={`/parent/presences?justifier=${x.absence.id}`} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-brand-700 px-4 text-sm font-semibold text-white hover:bg-brand-800 sm:ml-2">
                {t('Justifier')} <ArrowRight className="size-4" aria-hidden />
              </Link>
            )}
          </li>
        );
      })}
    </>
  );
}

/* ===============================================================
 * Emploi du temps de l'enfant
 * ============================================================= */
export function EmploiDuTempsParent() {
  return MODE_API ? <EmploiDuTempsServeur /> : <EmploiDuTempsParentDemo />;
}

function EmploiDuTempsParentDemo() {
  const { etat, eleve, classe, creneaux } = useEleve();
  const { date, aujourdhui } = jourScolaire();
  const jourActuel = jourDe(date)!;
  const [jour, setJour] = useState<Jour>(jourActuel);
  const [semaine, setSemaine] = useState(false);
  if (!eleve) return null;
  const fille = eleve.sexe === 'F';
  // Lignes de la grille : les vraies heures des cours de la classe ; un cours long prend plusieurs lignes
  const lignes = lignesHoraires(creneaux.map((c) => momentDe(c.plage)));
  const colonnes = jours.map((j) => casesDuJour(lignes, creneaux.filter((c) => c.jour === j).map((c) => ({ ...momentDe(c.plage), element: c }))));
  const majLe = creneaux.map((c) => c.modifieLe).filter(Boolean).sort().at(-1);
  const changements = creneaux.filter((c) => c.modifieLe && c.changement && recent(c.modifieLe)).sort((a, b) => b.modifieLe!.localeCompare(a.modifieLe!));
  const enCours = aujourdhui ? coursDuJour(etat, eleve.id, eleve.classe, date).find((x) => x.etat === 'en_cours' || (x.appelLe && bornes(x.c.plage).fin > new Date().getHours() * 60 + new Date().getMinutes()))?.c.id : undefined;
  const lundi = new Date(date);
  lundi.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  const dateDu = (j: Jour) => {
    const d = new Date(lundi);
    d.setDate(lundi.getDate() + jours.indexOf(j));
    return d;
  };

  if (!creneaux.length)
    return (
      <>
        <Titre titre={t('Emploi du temps')} texte={t(eleve.classe)} />
        <Bloc>
          <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
            <span className="grid size-14 place-items-center rounded-2xl bg-papier text-encre-doux"><CalendarX2 className="size-7" aria-hidden /></span>
            <p className="font-display text-xl font-bold">{t('Pas encore publié')}</p>
            <p className="max-w-md text-[15px] text-encre-doux">{t('L’école n’a pas encore créé l’emploi du temps de la')} {t(eleve.classe)}{t('. Vous recevrez une notification dès qu’il sera disponible.')}</p>
          </div>
        </Bloc>
      </>
    );

  const imprimerGrille = () =>
    imprimer(`Emploi du temps ${eleve.classe}`, `${entete(`Emploi du temps de la ${eleve.classe}`)}
      <p>${html(`${eleve.prenom} ${eleve.nom}`)} · ${html(classe?.salle ?? '')} · ${creneaux.length} cours par semaine</p>
      <table><tr><th>Horaire</th>${jours.map((j) => `<th>${j}</th>`).join('')}</tr>
      ${lignes.map((l, i) => `<tr><th>${l.debut} – ${l.fin}</th>${colonnes.map((col) => col.filter((k) => k.ligne === i).map((k) => { const c = k.element; return `<td${k.nb > 1 ? ` rowspan="${k.nb}"` : ''}>${c ? `<b>${html(c.matiere)}</b><br/>${html(c.prof)}<br/><small>${html(c.salle)} · ${html(c.plage)}</small>` : ''}</td>`; }).join('')).join('')}</tr>`).join('')}
      </table>`);

  return (
    <>
      <Titre
        titre={t('Emploi du temps')}
        texte={<>{t(eleve.classe)}{classe?.salle ? ` · ${classe.salle}` : ''}{majLe ? t(' · mis à jour par l’école le {v1} à {v2}', { v1: jjmm(majLe), v2: hm(majLe) }) : ''}</>}
        action={<Button variant="secondary" icon={Printer} onClick={imprimerGrille}>{t('Imprimer ou PDF')}</Button>}
      />
      {changements.map((c) => (
        <p key={c.id} className="mb-4 flex gap-3 rounded-2xl bg-orange-50 px-4 py-3 text-[14.5px] text-[#6B3A00]">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span><b>{t('Changement :')}</b> {t(c.matiere)} {t('a lieu le')} {c.jour.toLowerCase()} {t(c.plage)}. {c.changement}{t('. Modifié le')} {jjmm(c.modifieLe!)}.</span>
        </p>
      ))}
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Chiffre label={t('Cours par semaine')} valeur={creneaux.length} />
        <Chiffre label={t('Heures par semaine')} valeur={texteDuree(creneaux.reduce((tv, c) => tv + dureePlage(c.plage), 0))} />
        <Chiffre label={t('Matières')} valeur={new Set(creneaux.map((c) => c.matiere)).size} />
        <Chiffre label={t('Professeur principal')} valeur={<span className="text-[17px]">{classe?.pp ?? '—'}</span>} />
      </div>

      {/* Grand écran : la semaine en grille */}
      <section className="hidden rounded-[22px] bg-white p-4 shadow-feuille xl:block">
        <div className="grid grid-cols-[96px_repeat(5,minmax(0,1fr))] gap-2" style={lignes.length ? { gridTemplateRows: `auto repeat(${lignes.length}, minmax(56px, auto))` } : undefined}>
          <span style={{ gridRow: 1, gridColumn: 1 }} />
          {jours.map((j, d) => (
            <p key={j} style={{ gridRow: 1, gridColumn: d + 2 }} className={cn('rounded-xl px-2 py-2 text-center text-sm font-bold', j === jourActuel && aujourdhui ? 'bg-brand-700 text-white' : 'text-encre-doux')}>
              {t(j)}{j === jourActuel && aujourdhui ? t(' · aujourd’hui') : ''}
            </p>
          ))}
          {lignes.map((l, i) => (
            <p key={`${l.debut}|${l.fin}`} style={{ gridRow: i + 2, gridColumn: 1 }} className="flex items-center text-[13px] font-semibold text-encre-doux chiffres">{t(l.debut)} – {t(l.fin)}</p>
          ))}
          {colonnes.map((col, d) =>
            col.map((k) => {
              const j = jours[d];
              const place = { gridRow: `${k.ligne + 2} / span ${k.nb}`, gridColumn: d + 2 };
              const c = k.element;
              if (!c) return <div key={`${j}|${k.ligne}`} style={place} className="grid min-h-14 place-items-center rounded-xl bg-[repeating-linear-gradient(135deg,var(--color-papier)_0_8px,white_8px_16px)] text-xs text-encre-pale ring-1 ring-inset ring-papier-ligne/60">{t('Pas de cours')}</div>;
              const actif = c.id === enCours;
              const modifie = c.modifieLe && c.changement && recent(c.modifieLe);
              return (
                <div key={c.id} style={place} className={cn('relative min-h-14 rounded-xl p-3', actif ? 'bg-brand-700 text-white' : j === jourActuel && aujourdhui ? 'bg-brand-50 ring-1 ring-inset ring-brand-200' : 'bg-papier', modifie && 'ring-2 ring-inset ring-[#F5B94A]')}>
                  {actif && <span className="absolute right-2 top-2 rounded-full bg-white px-2 py-0.5 text-[10.5px] font-bold text-brand-700">{t('En cours')}</span>}
                  {modifie && !actif && <span className="absolute right-2 top-2 rounded-full bg-orange-50 px-2 py-0.5 text-[10.5px] font-bold text-[#B45309]">{t('Modifié')}</span>}
                  <p className={cn('pr-12 text-[14px] font-bold leading-snug', actif ? 'text-white' : 'text-encre')}>{t(c.matiere)}</p>
                  <p className={cn('mt-1 text-xs', actif ? 'text-brand-100' : 'text-encre-doux')}>{t(c.prof)}</p>
                  <p className={cn('text-xs', actif ? 'text-brand-100' : 'text-encre-pale')}>{t(c.salle)} · <span className="chiffres">{t(c.plage)}</span></p>
                </div>
              );
            }),
          )}
        </div>
      </section>

      {/* Téléphone et tablette : un jour à la fois, ou toute la semaine en liste */}
      <div className="xl:hidden">
        {!semaine && (
          <div role="tablist" aria-label={t('Jour')} className="mb-4 grid grid-cols-5 gap-1.5">
            {jours.map((j) => {
              const d = dateDu(j);
              const actif = j === jour;
              return (
                <button key={j} role="tab" aria-selected={actif} onClick={() => setJour(j)} className={cn('min-w-0 cursor-pointer rounded-xl py-2 text-center ring-1 ring-inset', actif ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white ring-papier-ligne hover:ring-brand-300')}>
                  <span className="block text-[14px] font-bold">{j.slice(0, 3)}</span>
                  <span className={cn('block text-[11.5px]', actif ? 'text-brand-100' : 'text-encre-pale')}>{d.getDate()}</span>
                </button>
              );
            })}
          </div>
        )}
        {(semaine ? [...jours] : [jour]).map((j) => {
          const d = dateDu(j);
          const liste = aujourdhui && j === jourActuel ? coursDuJour(etat, eleve.id, eleve.classe, d) : creneaux.filter((c) => c.jour === j).sort((a, b) => a.plage.localeCompare(b.plage)).map((c): CoursDuJour => ({ c, etat: 'a_venir' }));
          return (
            <section key={j} className="mb-4">
              {semaine && <h2 className="mb-2 font-display text-[17px] font-bold">{t(j)}</h2>}
              {liste.length === 0 ? (
                <p className="rounded-xl bg-white px-4 py-3 text-sm text-encre-doux shadow-feuille">{t('Pas de cours le')} {j.toLowerCase()}.</p>
              ) : (
                <ul className="flex flex-col gap-2">{liste.map((x) => <LigneCours key={x.c.id} e={x.c.id === enCours && x.etat === 'a_venir' ? { ...x, etat: 'en_cours' } : x} fille={fille} avecAppel={aujourdhui && j === jourActuel} />)}</ul>
              )}
            </section>
          );
        })}
        <Button variant="secondary" icon={CalendarDays} className="w-full sm:w-auto" onClick={() => setSemaine(!semaine)}>{semaine ? t('Voir jour par jour') : t('Voir toute la semaine')}</Button>
      </div>
    </>
  );
}

/* ===============================================================
 * Présences et absences
 * ============================================================= */
const TRIMESTRES = [
  { id: 1, label: '1er trimestre', debut: '2026-09-07', fin: '2026-12-18' },
  { id: 2, label: '2e trimestre', debut: '2027-01-05', fin: '2027-03-26' },
  { id: 3, label: '3e trimestre', debut: '2027-04-06', fin: '2027-06-18' },
];
const trimestreActuel = () => {
  const auj = isoJour(new Date());
  return (TRIMESTRES.find((tv) => auj <= tv.fin) ?? TRIMESTRES[2]).id;
};
/** Minutes de cours d'un jour de la semaine, avec les vraies durées des cours. */
const minutesDuJour = (creneaux: Creneau[], j: Jour | undefined) => creneaux.filter((c) => c.jour === j).reduce((tv, c) => tv + dureePlage(c.plage), 0);
/** Durée d'une absence en minutes (« Journée » : tous les cours du jour). */
function minutesAbsence(a: Absence, creneaux: Creneau[]) {
  if (a.type === 'retard') return 0;
  if (a.creneau === 'Journée') return minutesDuJour(creneaux, jourDe(new Date(`${a.date}T12:00`))) || 6 * 60;
  const b = bornes(a.creneau);
  return Math.max(0, b.fin - b.debut);
}
const dateCourte = (iso: string) => {
  const d = new Date(`${iso}T12:00`);
  if (iso === isoJour(new Date())) return 'Aujourd’hui';
  const hier = new Date();
  hier.setDate(hier.getDate() - 1);
  if (iso === isoJour(hier)) return 'Hier';
  const tv = d.toLocaleDateString(localeDates(), { weekday: 'long', day: 'numeric', month: '2-digit' }).replace(/\s(\d{2})$/, '/$1');
  return tv.charAt(0).toUpperCase() + tv.slice(1);
};

/** Lundi (00:00) de la semaine d'une date. */
const lundiDe = (d: Date) => {
  const l = new Date(d);
  l.setHours(12, 0, 0, 0);
  l.setDate(l.getDate() - ((l.getDay() + 6) % 7));
  return l;
};
const plusJours = (d: Date, n: number) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};
const fmtH = (mn: number) => (mn <= 0 ? '0 h' : `${Math.floor(mn / 60)} h${mn % 60 ? ` ${String(mn % 60).padStart(2, '0')}` : ''}`);
const PREMIER_LUNDI = lundiDe(new Date(`${TRIMESTRES[0].debut}T12:00`));

type JourSemaine = { jour: Jour; date: Date; iso: string; cours: CoursDuJour[] };
/** Bilan en minutes d'une liste de cours, avec la vraie durée de chaque cours. */
function bilan(cours: CoursDuJour[]) {
  const duree = (e: EtatCours[]) => cours.filter((x) => e.includes(x.etat)).reduce((tv, x) => tv + dureePlage(x.c.plage), 0);
  const retards = cours.filter((x) => x.etat === 'retard');
  const minRetard = retards.reduce((s, x) => s + (x.minutesRetard ?? 0), 0);
  return {
    prevues: cours.reduce((tv, x) => tv + dureePlage(x.c.plage), 0),
    presence: duree(['present', 'retard']) - minRetard,
    absence: duree(['absent']),
    retards: retards.length,
    minRetard,
    aVenir: duree(['a_venir', 'en_cours']),
    sansAppel: cours.filter((x) => x.etat === 'sans_appel').length,
  };
}
const COULEURS: Record<EtatCours, { case: string; point: string; texte: (f: boolean, r?: number) => string }> = {
  present: { case: 'bg-valide-50 text-valide-700', point: 'bg-valide', texte: (f) => `Présent${f ? 'e' : ''}` },
  absent: { case: 'bg-stylo-50 text-stylo', point: 'bg-stylo', texte: (f) => `Absent${f ? 'e' : ''}` },
  retard: { case: 'bg-orange-50 text-[#B45309]', point: 'bg-orange', texte: (_f, r) => `Retard${r ? ` ${r} min` : ''}` },
  en_cours: { case: 'bg-brand-50 text-brand-700', point: 'bg-brand-700', texte: () => 'En cours' },
  a_venir: { case: 'bg-papier-2/70 text-encre-pale', point: 'bg-papier-ligne', texte: () => 'À venir' },
  sans_appel: { case: 'bg-papier-2/70 text-encre-pale', point: 'bg-encre-pale/40', texte: () => 'Appel non fait' },
};
const maintenantDans = (c: Creneau, iso: string) => {
  const d = new Date();
  if (isoJour(d) !== iso) return false;
  const b = bornes(c.plage);
  const m = d.getHours() * 60 + d.getMinutes();
  return m >= b.debut && m < b.fin;
};

/** Résumé d'une journée en une phrase (vue téléphone et réponse du jour). */
function phraseJour(cours: CoursDuJour[], fille: boolean) {
  const abs = cours.filter((x) => x.etat === 'absent');
  const ret = cours.filter((x) => x.etat === 'retard');
  const venir = cours.filter((x) => x.etat === 'a_venir' || x.etat === 'en_cours').length;
  if (!cours.length) return { texte: 'Pas de cours', ton: 'text-encre-pale' };
  if (abs.length) return { texte: `${abs.length} absence${abs.length > 1 ? 's' : ''} (${abs.map((x) => x.c.matiere).join(', ')})${ret.length ? ` · ${ret.length} retard` : ''}`, ton: 'text-stylo' };
  if (ret.length) return { texte: `${ret.length} retard${ret.length > 1 ? 's' : ''} · ${ret.reduce((s, x) => s + (x.minutesRetard ?? 0), 0)} min`, ton: 'text-[#B45309]' };
  if (venir === cours.length) return { texte: 'À venir', ton: 'text-encre-pale' };
  if (cours.every((x) => x.etat === 'sans_appel')) return { texte: 'Appel non enregistré', ton: 'text-encre-pale' };
  return { texte: venir ? `Présent${fille ? 'e' : ''} · ${venir} cours à venir` : `Présent${fille ? 'e' : ''} à tout`, ton: venir ? 'text-brand-700' : 'text-valide-700' };
}

export function PresencesParent() {
  return MODE_API ? <PresencesServeur /> : <PresencesParentDemo />;
}

function PresencesParentDemo() {
  const { etat, eleve, creneaux } = useEleve();
  const [params, setParams] = useSearchParams();
  const [trimestre, setTrimestre] = useState(trimestreActuel);
  const [decalage, setDecalage] = useState(0);
  const [historique, setHistorique] = useState(false);
  const [jourOuvert, setJourOuvert] = useState<string | null>(null);
  const [aJustif, setAJustif] = useState<number | null>(() => Number(params.get('justifier')) || null);
  useEffect(() => {
    if (params.get('justifier')) setParams({}, { replace: true });
  }, [params, setParams]);
  const tv = TRIMESTRES.find((x) => x.id === trimestre)!;
  const liste = useMemo(
    () => (eleve ? visibles(etat.absences).filter((a) => a.eleveId === eleve.id && a.date >= tv.debut && a.date <= tv.fin).sort((a, b) => b.date.localeCompare(a.date) || b.creneau.localeCompare(a.creneau)) : []),
    [etat.absences, eleve, tv],
  );
  if (!eleve) return null;
  const fille = eleve.sexe === 'F';
  const elle = fille ? 'Elle' : 'Il';
  const e_ = fille ? 'e' : '';

  /* ----- Aujourd'hui ----- */
  const { date: jourAff, aujourdhui } = jourScolaire();
  const coursAuj = coursDuJour(etat, eleve.id, eleve.classe, jourAff);
  const appelsFaits = coursAuj.filter((x) => x.appelLe || x.absence).length;
  const absAuj = coursAuj.filter((x) => x.etat === 'absent');
  const retAuj = coursAuj.filter((x) => x.etat === 'retard');
  const restants = coursAuj.filter((x) => x.etat === 'a_venir' || x.etat === 'en_cours');
  const reponse = !aujourdhui
    ? { ton: 'text-encre', texte: `Pas de cours aujourd’hui` }
    : !coursAuj.length
      ? { ton: 'text-encre', texte: `${eleve.prenom} n’a pas cours aujourd’hui` }
      : absAuj.length
        ? { ton: 'text-stylo', texte: `${eleve.prenom} est absent${e_} au cours de ${absAuj.map((x) => x.c.matiere).join(' et de ')}` }
        : retAuj.length
          ? { ton: 'text-[#B45309]', texte: `${eleve.prenom} est arrivé${e_} en retard en ${retAuj.map((x) => `${x.c.matiere} (${x.minutesRetard ?? '?'} min)`).join(', ')}` }
          : appelsFaits === 0
            ? { ton: 'text-encre', texte: `Les cours de ${eleve.prenom} commencent à ${bornes(coursAuj[0].c.plage).texteDebut}` }
            : { ton: 'text-valide-700', texte: restants.length ? `${eleve.prenom} est présent${e_} à tous ses cours jusqu’ici` : `${eleve.prenom} a été présent${e_} à tous ses cours aujourd’hui` };
  const absNonJustAuj = [...absAuj, ...retAuj].find((x) => x.absence && statutParent(etat, x.absence) === 'non_justifiee');

  /* ----- La semaine ----- */
  const lundiActuel = lundiDe(new Date());
  const lundi = plusJours(lundiActuel, decalage * 7);
  const minDecalage = -Math.round((lundiActuel.getTime() - PREMIER_LUNDI.getTime()) / (7 * 86400000));
  const semaine: JourSemaine[] = jours.map((jour, i) => {
    const date = plusJours(lundi, i);
    return { jour, date, iso: isoJour(date), cours: coursDuJour(etat, eleve.id, eleve.classe, date) };
  });
  const lignesSemaine = lignesHoraires(semaine.flatMap((j) => j.cours.map((x) => momentDe(x.c.plage))));
  const colonnesSemaine = semaine.map((j) => casesDuJour(lignesSemaine, j.cours.map((x) => ({ ...momentDe(x.c.plage), element: x }))));
  const bil = bilan(semaine.flatMap((j) => j.cours));
  const isoAuj = isoJour(new Date());
  const vendredi = plusJours(lundi, 4);
  const fmt = (d: Date, mois = true) => d.toLocaleDateString(localeDates(), mois ? { day: 'numeric', month: 'short' } : { day: 'numeric' });
  const titreSemaine = decalage === 0 ? 'Cette semaine' : decalage === -1 ? 'La semaine dernière' : `Semaine du ${fmt(lundi)}`;
  const aJustifierSem = semaine
    .flatMap((j) => j.cours)
    .map((x) => x.absence)
    .filter((a, i, arr): a is Absence => !!a && arr.indexOf(a) === i && (statutParent(etat, a) === 'non_justifiee' || statutParent(etat, a) === 'refusee'));
  const bilanEnvoye = decalage < 0 || new Date() >= new Date(`${isoJour(vendredi)}T18:00`);

  /* ----- Le trimestre ----- */
  const absences = liste.filter((a) => a.type === 'absence');
  const minutesAbs = absences.reduce((s, a) => s + minutesAbsence(a, creneaux), 0);
  let prevues = 0;
  const fin = new Date(`${(isoJour(new Date()) < tv.fin ? isoJour(new Date()) : tv.fin)}T12:00`);
  for (let d = new Date(`${tv.debut}T12:00`); d <= fin; d.setDate(d.getDate() + 1)) prevues += minutesDuJour(creneaux, jourDe(d));
  const taux = prevues ? Math.max(0, Math.round((1 - minutesAbs / prevues) * 100)) : null;
  const nonJustifiees = liste.filter((a) => a.statut === 'non_justifiee').length;
  const absenceJ = aJustif ? etat.absences.find((a) => a.id === aJustif && a.eleveId === eleve.id) : undefined;

  const ligneBilan = (label: string, valeur: string, ton?: string) => (
    <div className="flex items-center justify-between gap-3 border-t border-papier-ligne/80 py-2.5 first:border-t-0">
      <dt className="text-[14px] text-encre-doux">{t(label)}</dt>
      <dd className={cn('font-display text-[16px] font-bold chiffres', ton)}>{t(valeur)}</dd>
    </div>
  );

  return (
    <>
      <Titre titre={t('Présences et absences')} texte={`${eleve.prenom} · ${eleve.classe}`} />

      {/* 1. Aujourd'hui : la réponse tout de suite */}
      <section className="mb-8 rounded-[22px] bg-white p-5 shadow-feuille sm:p-6" aria-labelledby="pres-auj">
        <p className="text-[13px] text-encre-pale">{aujourdhui ? t('{v1} · mis à jour à {v2}', { v1: dateLongue(jourAff).replace(/^./, (c) => c.toUpperCase()), v2: hm(isoMinuteLocal(new Date())) }) : t('Aujourd’hui · prochains cours {v1}', { v1: dateLongue(jourAff) })}</p>
        <h2 id="pres-auj" className={cn('mt-1 flex items-start gap-2 font-display text-[21px] font-bold leading-snug tracking-[-0.015em] sm:text-[24px]', reponse.ton)}>
          {reponse.ton === 'text-valide-700' && <Check className="mt-1 size-6 shrink-0" aria-hidden />}
          {reponse.ton === 'text-stylo' && <AlertTriangle className="mt-1 size-6 shrink-0" aria-hidden />}
          <span>{t(reponse.texte)}</span>
        </h2>
        {aujourdhui && coursAuj.length > 0 && (
          <p className="mt-1 text-[14px] text-encre-doux">
            {appelsFaits} {t('cours sur')} {coursAuj.length} {t('contrôlé')}{appelsFaits > 1 ? 's' : ''} {t('par l’appel')}{restants.length ? t(' · le prochain commence à {texteDebut}', { texteDebut: bornes(restants[0].c.plage).texteDebut }) : ''}
          </p>
        )}
        {coursAuj.length > 0 && (
          <ul className="mt-4 grid gap-2 sm:grid-cols-3 sm:gap-3">
            {coursAuj.map((x) => {
              const b = bornes(x.c.plage);
              const now = maintenantDans(x.c, isoJour(jourAff));
              const signale = x.etat === 'absent' || x.etat === 'retard';
              return (
                <li key={x.c.id} className={cn('flex items-center gap-3 rounded-2xl p-3 ring-1 ring-inset sm:flex-col sm:items-start sm:gap-1 sm:p-4', now ? 'bg-brand-50/70 ring-2 ring-brand-700' : signale ? 'bg-stylo-50/50 ring-2 ring-stylo/30' : x.etat === 'present' ? 'bg-valide-50/50 ring-valide/25' : 'bg-white ring-papier-ligne')}>
                  <span className="w-12 shrink-0 font-display text-[14px] font-bold text-brand-700 chiffres sm:w-auto">{t(b.texteDebut)}<span className="hidden sm:inline"> – {t(b.texteFin)}</span>{now && <span className="hidden sm:inline"> {t('· maintenant')}</span>}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold sm:text-[15.5px]">{t(x.c.matiere)}</span>
                    <span className="hidden text-[13px] text-encre-doux sm:block">{x.appelLe ? t('{prof} · appel à {v2}', { prof: x.c.prof, v2: hm(x.appelLe) }) : `${x.c.prof} · ${x.c.salle}`}</span>
                  </span>
                  {aujourdhui ? <span className="sm:mt-2"><Pastille e={x} fille={fille} /></span> : <span className="text-[12.5px] font-bold text-encre-pale">{t('À venir')}</span>}
                </li>
              );
            })}
          </ul>
        )}
        {absNonJustAuj?.absence && (
          <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl bg-stylo-50/60 px-4 py-3">
            <p className="flex-1 text-[14px] text-encre-doux">{t('Signalé par')} {absNonJustAuj.prof} {t('à')} {absNonJustAuj.appelLe && hm(absNonJustAuj.appelLe)}. {t(elle)} {t('n’a pas encore de justification.')}</p>
            <Button size="sm" onClick={() => setAJustif(absNonJustAuj.absence!.id)}>{t('Justifier')}</Button>
          </div>
        )}
      </section>

      {/* 2. La semaine, cours par cours, avec le bilan en heures */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-[19px] font-bold tracking-[-0.015em]">{t(titreSemaine)}</h2>
        <div className="flex items-center gap-2">
          <button className="grid size-10 cursor-pointer place-items-center rounded-xl bg-white shadow-feuille hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-40" onClick={() => (setDecalage(decalage - 1), setJourOuvert(null))} disabled={decalage <= minDecalage} aria-label={t('Semaine précédente')}><ChevronLeft className="size-5" aria-hidden /></button>
          <p className="min-w-32 text-center font-display text-[15px] font-bold chiffres">{fmt(lundi, lundi.getMonth() === vendredi.getMonth() ? false : true)} – {fmt(vendredi)}</p>
          <button className="grid size-10 cursor-pointer place-items-center rounded-xl bg-white shadow-feuille hover:bg-brand-50 disabled:cursor-not-allowed disabled:opacity-40" onClick={() => (setDecalage(decalage + 1), setJourOuvert(null))} disabled={decalage >= 0} aria-label={t('Semaine suivante')}><ChevronRight className="size-5" aria-hidden /></button>
        </div>
      </div>
      <div className="mb-8 grid grid-cols-1 gap-5 xl:grid-cols-[1.75fr_1fr] [&>*]:min-w-0">
        {/* Grille (écran large) */}
        <section className="hidden self-start rounded-[22px] bg-white p-4 shadow-feuille md:block">
          <div className="grid grid-cols-[96px_repeat(5,minmax(0,1fr))] gap-1.5" style={lignesSemaine.length ? { gridTemplateRows: `auto repeat(${lignesSemaine.length}, minmax(48px, auto))` } : undefined}>
            <span style={{ gridRow: 1, gridColumn: 1 }} />
            {semaine.map((j, d) => (
              <p key={j.iso} style={{ gridRow: 1, gridColumn: d + 2 }} className={cn('rounded-xl px-1 py-1.5 text-center text-[13px] font-bold', j.iso === isoAuj ? 'bg-brand-700 text-white' : 'text-encre-doux')}>
                {t(j.jour)}<span className={cn('block text-[11.5px] font-medium', j.iso === isoAuj ? 'text-white/75' : 'text-encre-pale')}>{j.date.toLocaleDateString(localeDates(), { day: '2-digit', month: '2-digit' })}</span>
              </p>
            ))}
            {lignesSemaine.map((l, i) => (
              <p key={`${l.debut}|${l.fin}`} style={{ gridRow: i + 2, gridColumn: 1 }} className="flex items-center text-[12.5px] font-semibold text-encre-doux chiffres">{t(l.debut)} – {t(l.fin)}</p>
            ))}
            {colonnesSemaine.map((col, d) =>
              col.map((k) => {
                const j = semaine[d];
                const place = { gridRow: `${k.ligne + 2} / span ${k.nb}`, gridColumn: d + 2 };
                const x = k.element;
                if (!x) return <div key={`${j.iso}|${k.ligne}`} style={place} className="grid min-h-12 place-items-center rounded-xl bg-[repeating-linear-gradient(135deg,var(--color-papier)_0_8px,white_8px_16px)] text-[11.5px] text-encre-pale ring-1 ring-inset ring-papier-ligne/60">{t('Pas de cours')}</div>;
                const now = maintenantDans(x.c, j.iso);
                const col2 = COULEURS[x.etat];
                return (
                  <div key={`${j.iso}|${x.c.id}`} style={place} className={cn('min-h-12 min-w-0 rounded-xl px-2.5 py-2', col2.case, now && 'ring-2 ring-inset ring-brand-700')} title={`${x.c.matiere} · ${x.c.plage} · ${col2.texte(fille, x.minutesRetard)}`}>
                    <p className="break-words text-[13px] font-bold leading-tight text-encre [hyphens:auto]" lang="fr">{t(x.c.matiere)}</p>
                    <p className="mt-0.5 text-[12px] font-medium leading-tight">{col2.texte(fille, x.minutesRetard)}{now ? t(' · en cours') : ''}</p>
                  </div>
                );
              }),
            )}
          </div>
          <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-encre-doux">
            {(['present', 'absent', 'retard', 'a_venir'] as EtatCours[]).map((k) => <li key={k} className="flex items-center gap-1.5"><span className={cn('size-2.5 rounded-full', COULEURS[k].point)} />{k === 'retard' ? t('En retard') : COULEURS[k].texte(fille)}</li>)}
          </ul>
        </section>

        {/* Jour par jour (téléphone) */}
        <ul className="flex flex-col gap-2 md:hidden">
          {semaine.map((j) => {
            const ph = phraseJour(j.cours, fille);
            const ouvert = jourOuvert === j.iso;
            return (
              <li key={j.iso} className={cn('rounded-2xl bg-white shadow-feuille', j.iso === isoAuj && 'ring-2 ring-inset ring-brand-700')}>
                <button className="flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left" aria-expanded={ouvert} onClick={() => setJourOuvert(ouvert ? null : j.iso)}>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{t(j.jour)} {j.date.toLocaleDateString(localeDates(), { day: '2-digit', month: '2-digit' })}{j.iso === isoAuj ? t(' · aujourd’hui') : ''}</span>
                    <span className={cn('block text-[13px] font-semibold', ph.ton)}>{t(ph.texte)}</span>
                  </span>
                  <span className="flex gap-1" aria-hidden>{j.cours.map((x) => <span key={x.c.id} className={cn('size-3 rounded-full', COULEURS[x.etat].point)} />)}</span>
                  <ChevronDown className={cn('size-4 text-encre-pale transition-transform', ouvert && 'rotate-180')} aria-hidden />
                </button>
                {ouvert && (
                  <ul className="flex flex-col gap-1.5 border-t border-papier-ligne px-4 py-3">
                    {j.cours.map((x) => (
                      <li key={x.c.id} className="flex items-center gap-3 text-[14px]">
                        <span className="w-11 font-display font-bold text-brand-700 chiffres">{t(bornes(x.c.plage).texteDebut)}</span>
                        <span className="min-w-0 flex-1 truncate">{t(x.c.matiere)}</span>
                        <span className={cn('rounded-full px-2 py-0.5 text-[12px] font-bold', COULEURS[x.etat].case)}>{COULEURS[x.etat].texte(fille, x.minutesRetard)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>

        {/* Bilan de la semaine */}
        <Bloc titre={t('Bilan de la semaine')}>
          <p className="-mt-3 mb-2 text-[13px] text-encre-doux">{bilanEnvoye ? t('Envoyé en notification le vendredi à 18:00') : t('Envoyé aussi en notification vendredi à 18:00')}</p>
          <dl>
            {ligneBilan('Heures de cours prévues', fmtH(bil.prevues))}
            {ligneBilan('Heures de présence', fmtH(bil.presence), 'text-valide-700')}
            {ligneBilan('Heures d’absence', fmtH(bil.absence), bil.absence ? 'text-stylo' : undefined)}
            {ligneBilan('Retards', bil.retards ? `${bil.retards} · ${bil.minRetard} min` : '0')}
            {bil.aVenir > 0 && ligneBilan('Encore à venir', fmtH(bil.aVenir), 'text-encre-pale')}
            {bil.sansAppel > 0 && ligneBilan('Cours sans appel enregistré', String(bil.sansAppel), 'text-encre-pale')}
          </dl>
          {aJustifierSem.length > 0 && (
            <ul className="mt-3 flex flex-col gap-2">
              {aJustifierSem.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-2 rounded-2xl bg-orange-50 px-4 py-3">
                  <p className="min-w-0 flex-1 text-[13.5px] text-[#6B3A00]">{a.type === 'retard' ? t('Retard') : t('Absence')} {t('à justifier :')} {dateCourte(a.date).toLowerCase()}, {a.matiere !== '—' ? t(a.matiere) : t('journée')}</p>
                  <Button size="sm" variant="secondary" onClick={() => setAJustif(a.id)}>{statutParent(etat, a) === 'refusee' ? t('Renvoyer') : t('Justifier')}</Button>
                </li>
              ))}
            </ul>
          )}
        </Bloc>
      </div>

      {/* 3. Le trimestre et l'historique */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-[19px] font-bold tracking-[-0.015em]">{t('Depuis la rentrée')}</h2>
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <label className="flex-1 sm:flex-none">
            <span className="sr-only">{t('Période')}</span>
            <select className="field-input sm:w-44" value={trimestre} onChange={(e) => setTrimestre(Number(e.target.value))}>
              {TRIMESTRES.map((x) => <option key={x.id} value={x.id}>{t(x.label)}</option>)}
            </select>
          </label>
          <Button variant="secondary" icon={historique ? ChevronDown : ChevronRight} onClick={() => setHistorique(!historique)} aria-expanded={historique}>{historique ? t('Masquer l’historique') : t('Voir l’historique')}</Button>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Chiffre label={t('Taux de présence')} valeur={taux === null ? '—' : `${taux} %`} />
        <Chiffre label={t('Heures d’absence')} valeur={fmtH(minutesAbs)} />
        <Chiffre label={t('Retards')} valeur={liste.length - absences.length} />
        <Chiffre label={t('Non justifiées')} valeur={nonJustifiees} alerte={nonJustifiees > 0} />
      </div>
      {historique && (
        <Bloc titre={t('Historique · {label}', { label: tv.label })} className="mt-4">
          {liste.length === 0 ? (
            <p className="rounded-xl bg-papier px-4 py-6 text-center text-[15px] text-encre-doux">{t('Aucune absence ni aucun retard sur ce trimestre. Bravo à')} {t(eleve.prenom)} !</p>
          ) : (
            <ul className="divide-y divide-papier-ligne/70">
              {liste.map((a) => {
                const st = statutParent(etat, a);
                const j = derniereJustification(etat, a.id);
                const info = STATUTS_PARENT[st];
                return (
                  <li key={a.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:gap-4">
                    <div className="flex min-w-0 flex-1 gap-3 sm:gap-4">
                      <p className="w-28 shrink-0 text-[14.5px] font-semibold">{dateCourte(a.date)}</p>
                      <div className="min-w-0">
                        <p className="text-[14.5px]">{t(a.creneau)}{a.matiere && a.matiere !== '—' ? ` · ${a.matiere}` : ''}</p>
                        <p className="text-[13px] text-encre-doux">{a.type === 'retard' ? t('Retard · {v1}', { v1: a.duree ?? '' }) : t('Absence · {v1}', { v1: fmtH(minutesAbsence(a, creneaux)) })}</p>
                        {st === 'refusee' && j?.motifRefus && <p className="text-[13px] text-[#B45309]">{t('Refusée par l’école : «')} {t(j.motifRefus)} »</p>}
                        {(st === 'justifiee' || st === 'en_attente') && (a.motif || j) && <p className="text-[13px] text-encre-pale">{st === 'en_attente' ? t('Envoyée le {v1} · ', { v1: jjmm(j?.envoyeLe ?? a.date) }) : ''}{a.motif ?? j?.motif}</p>}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 pl-[124px] sm:pl-0">
                      <Pill tone={info.tone}>{t(info.label)}</Pill>
                      {(st === 'non_justifiee' || st === 'refusee') && (
                        <Button size="sm" variant={st === 'refusee' ? 'secondary' : 'primary'} onClick={() => setAJustif(a.id)}>{st === 'refusee' ? t('Renvoyer') : t('Justifier')}</Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Bloc>
      )}
      <p className="mt-4 px-1 text-[13px] leading-relaxed text-encre-doux">{t('Une absence est comptée quand l’enseignant la signale à l’appel. Une erreur ? Contactez le secrétariat : seule l’école peut corriger un appel.')}</p>
      {absenceJ && <Justifier a={absenceJ} fille={fille} prenom={eleve.prenom} onClose={() => setAJustif(null)} />}
    </>
  );
}

/** Petit écran : la fenêtre s'ouvre en feuille depuis le bas. */
function useTelephone() {
  const q = '(max-width: 639px)';
  const [v, setV] = useState(() => typeof window !== 'undefined' && window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const f = () => setV(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  return v;
}

const TAILLE_MAX = 5 * 1024 * 1024;
function Justifier({ a, prenom, onClose }: { a: Absence; fille: boolean; prenom: string; onClose: () => void }) {
  const { justifierParParent } = useSecretariat();
  const toast = useToast();
  const telephone = useTelephone();
  const [motif, setMotif] = useState('');
  const [message, setMessage] = useState('');
  const [fichier, setFichier] = useState<{ nom: string; taille: number } | null>(null);
  const [erreur, setErreur] = useState('');
  const [essai, setEssai] = useState(false);
  const envoyer = () => {
    setEssai(true);
    if (!motif || (motif === 'Autre' && message.trim().length < 5)) return;
    justifierParParent(a.id, { motif, message: message.trim() || undefined, fichier: fichier ?? undefined });
    toast(t('Justification envoyée. L’école va la vérifier.'));
    onClose();
  };
  const titre = a.type === 'retard' ? 'Justifier le retard' : 'Justifier l’absence';
  const lead = `${prenom} · ${dateCourte(a.date).toLowerCase()} · ${a.creneau}${a.matiere !== '—' ? ` · ${a.matiere}` : ''}`;
  const corps = (
    <div className={cn(telephone && 'px-4 pb-4')}>
      {telephone && <p className="-mt-1 mb-3 text-[13px] text-encre-doux">{t(lead)}</p>}
      <fieldset>
        <legend className="field-label">{t('Motif')} <span className="text-stylo">*</span></legend>
        <div className="mt-1 flex flex-wrap gap-2">
          {MOTIFS_JUSTIFICATION.map((m) => (
            <label key={m} className={cn('cursor-pointer rounded-full px-3.5 py-2 text-[14px] font-semibold ring-inset transition-colors has-[:focus-visible]:ring-brand-500', motif === m ? 'bg-brand-50 text-brand-800 ring-2 ring-brand-700' : 'ring-1 ring-papier-ligne hover:ring-brand-300')}>
              <input type="radio" name="motif" value={m} checked={motif === m} onChange={() => setMotif(m)} className="sr-only" />
              {t(m)}
            </label>
          ))}
        </div>
        {essai && !motif && <p className="mt-1.5 text-[13px] font-medium text-stylo">{t('Choisissez un motif.')}</p>}
      </fieldset>
      <label className="mt-4 block">
        <span className="field-label">{t('Message à l’école')}{motif === 'Autre' && <span className="text-stylo"> *</span>}</span>
        <textarea rows={3} value={message} onChange={(e) => setMessage(e.target.value)} className="field-input min-h-20 py-2.5" placeholder={t('Ex. : elle avait de la fièvre, je suis venue la chercher.')} />
        {essai && motif === 'Autre' && message.trim().length < 5 && <span className="mt-1 block text-[13px] font-medium text-stylo">{t('Expliquez le motif en quelques mots.')}</span>}
      </label>
      <div className="mt-4">
        <span className="field-label">{t('Justificatif (facultatif)')}</span>
        {fichier ? (
          <p className="flex items-center gap-3 rounded-xl bg-papier px-3.5 py-3 text-[14px]">
            <FileText className="size-5 shrink-0 text-brand-700" aria-hidden />
            <span className="min-w-0 flex-1 truncate">{t(fichier.nom)} · {(fichier.taille / 1048576).toFixed(1).replace('.', ',')} {t('Mo')}</span>
            <button type="button" onClick={() => setFichier(null)} className="cursor-pointer text-sm font-semibold text-stylo hover:underline">{t('Retirer')}</button>
          </p>
        ) : (
          <label className="flex cursor-pointer flex-col items-center gap-1 rounded-xl border-2 border-dashed border-papier-ligne px-4 py-4 text-center text-[14px] text-encre-doux hover:border-brand-300 has-[:focus-visible]:border-brand-500">
            <Camera className="size-5 text-brand-700" aria-hidden />
            <span className="font-semibold text-brand-800">{t('Prendre en photo ou choisir un fichier')}</span>
            <span className="text-[12.5px]">{t('Certificat médical, mot signé… (photo ou PDF, 5 Mo max.)')}</span>
            <input
              type="file"
              accept="image/*,application/pdf"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                if (f.size > TAILLE_MAX) return setErreur(t('Fichier trop lourd : 5 Mo maximum.'));
                setErreur('');
                setFichier({ nom: f.name, taille: f.size });
              }}
            />
          </label>
        )}
        {erreur && <p className="mt-1.5 text-[13px] font-medium text-stylo">{t(erreur)}</p>}
      </div>
      <p className="mt-4 rounded-xl bg-brand-50 px-3.5 py-3 text-[13px] text-brand-900">{t('La secrétaire vérifie, puis accepte ou refuse. Vous recevez la réponse en notification.')}</p>
    </div>
  );
  if (telephone)
    return (
      <Feuille titre={t(titre)} onClose={onClose} pied={<Button className="w-full" onClick={envoyer}>{t('Envoyer à l’école')}</Button>}>
        {corps}
      </Feuille>
    );
  return (
    <Modal title={t(titre)} lead={lead} onClose={onClose} width="max-w-lg" footer={<><Button variant="secondary" onClick={onClose}>{t('Annuler')}</Button><Button onClick={envoyer}>{t('Envoyer à l’école')}</Button></>}>
      {corps}
    </Modal>
  );
}

/* ===============================================================
 * Messages de l'école aux parents (appels, justifications, emploi du temps)
 * ============================================================= */
const CLE_LUS = 'fs.parent.avisLus';
const lireLus = (): number[] => {
  try {
    return JSON.parse(localStorage.getItem(CLE_LUS) ?? '[]');
  } catch {
    return [];
  }
};
/** Messages destinés au parent (ses enfants, ou leurs classes), avec leur état lu / non lu. */
export function useAvisParent(ids: number[]) {
  const { etat } = useSecretariat();
  const [lus, setLus] = useState<number[]>(lireLus);
  useEffect(() => {
    const f = () => setLus(lireLus());
    window.addEventListener('fs:avis-parent', f);
    return () => window.removeEventListener('fs:avis-parent', f);
  }, []);
  const classes = etat.eleves.filter((e) => ids.includes(e.id)).map((e) => ({ id: e.id, classe: e.classe }));
  const liste = etat.avisParents
    .map((a) => ({ ...a, enfant: a.eleveId && ids.includes(a.eleveId) ? a.eleveId : classes.find((c) => c.classe === a.classe)?.id ?? null }))
    .filter((a) => (a.eleveId ? ids.includes(a.eleveId) : classes.some((c) => c.classe === a.classe)))
    .sort((a, b) => b.quand.localeCompare(a.quand));
  const marquer = (nouveaux: number[]) => {
    const tv = [...new Set([...lireLus(), ...nouveaux])];
    try {
      localStorage.setItem(CLE_LUS, JSON.stringify(tv));
    } catch {
      /* stockage indisponible */
    }
    setLus(tv);
    window.dispatchEvent(new Event('fs:avis-parent'));
  };
  return { liste, lus, nonLus: liste.filter((a) => !lus.includes(a.id)).length, marquer };
}
