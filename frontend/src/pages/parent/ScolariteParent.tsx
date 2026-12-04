/* eslint-disable react-refresh/only-export-components -- composants et calculs partagés par les pages parent */
import { cn } from '@/lib/utils';
import { AlertTriangle, ArrowRight, CalendarDays, CalendarX2, Camera, Check, Clock, FileText, Printer, X } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button, Feuille, Modal, Pill, useToast } from '@/components/kit';
import { entete, html, imprimer } from '@/lib/imprimer';
import { isoJour, jours, MOTIFS_JUSTIFICATION, plages, type Absence, type Creneau, type Etat, type Justification } from '../secretariat/donnees';
import { useSecretariat, visibles } from '../secretariat/store';
import { useEnfant } from './EspaceParent';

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
/** Jour de la semaine (Lundi…Vendredi) d'une date ; undefined le week-end. */
export const jourDe = (d: Date) => jours[(d.getDay() + 6) % 7] as Jour | undefined;
const hm = (iso: string) => iso.slice(11, 16);
const jjmm = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const dateLongue = (d: Date) => d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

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
        <h1 className="font-display text-[30px] font-bold leading-[1.1] tracking-[-0.03em] sm:text-[36px]">{titre}</h1>
        {texte && <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-encre-doux">{texte}</p>}
      </div>
      {action}
    </div>
  );
}
function Chiffre({ label, valeur, alerte }: { label: string; valeur: ReactNode; alerte?: boolean }) {
  return (
    <div className={cn('min-w-0 rounded-2xl bg-white px-4 py-3 shadow-feuille', alerte && 'ring-2 ring-inset ring-stylo/30')}>
      <p className="truncate text-[13px] text-encre-doux">{label}</p>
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
  const detail = e.appelLe ? `Appel fait à ${hm(e.appelLe)} par ${e.prof}` : `${e.c.prof} · ${e.c.salle}`;
  return (
    <li className={cn('flex items-center gap-3 rounded-2xl p-3 ring-1 ring-inset sm:gap-4 sm:px-4', signale ? 'bg-stylo-50/50 ring-stylo/30' : e.etat === 'en_cours' ? 'bg-brand-50/60 ring-brand-200' : 'bg-white ring-papier-ligne')}>
      <span className="w-12 shrink-0 font-display font-bold leading-tight text-brand-700 chiffres">{b.texteDebut}<span className="block text-xs font-medium text-encre-pale">{b.texteFin}</span></span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{e.c.matiere}</span>
        <span className="block text-[13px] leading-snug text-encre-doux">{avecAppel ? detail : `${e.c.prof} · ${e.c.salle}`}</span>
        {e.c.changement && e.c.modifieLe && recent(e.c.modifieLe) && <span className="block text-[12.5px] font-semibold text-[#B45309]">Horaire modifié le {jjmm(e.c.modifieLe)}</span>}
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
    <Bloc titre={titre} action={!titreCourt && <Link to="/parent/emploi-du-temps" className="text-sm font-semibold text-brand-700 hover:underline">Emploi du temps</Link>}>
      <p className="-mt-3 mb-3 text-[13px] text-encre-doux">
        {liste.length === 0
          ? 'Pas de cours.'
          : aujourdhui
            ? `${dateLongue(date)} · ${faits} appel${faits > 1 ? 's' : ''} sur ${liste.length}${signales.length ? ` · ${signales.length} ${signales.length > 1 ? 'signalements' : signales[0].etat === 'retard' ? 'retard' : 'absence'}` : ''}`
            : `Pas de cours aujourd’hui. Voici les cours de ${dateLongue(date)}.`}
      </p>
      {liste.length === 0 ? (
        <p className="rounded-xl bg-papier px-4 py-3 text-sm text-encre-doux">{etat.creneaux.some((c) => c.classe === eleve.classe) ? `${enfant.prenom} n’a pas cours ce jour-là.` : `L’emploi du temps de la ${eleve.classe} n’est pas encore publié par l’école.`}</p>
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
                <b className="text-encre">{eleve.prenom} {x.etat === 'retard' ? `est arrivé${fille ? 'e' : ''} en retard` : `est absent${fille ? 'e' : ''}`}</b> au cours de {x.c.matiere} ({x.c.plage}{x.minutesRetard ? `, ${x.minutesRetard} min` : ''}). Signalé par {x.prof} à {x.appelLe && hm(x.appelLe)}.
                {presents.length > 0 && <> {fille ? 'Elle' : 'Il'} était présent{fille ? 'e' : ''} en {presents.join(', ')}.</>}
                {statut === 'en_attente' && <> <b className="text-brand-700">Votre justification est en attente.</b></>}
              </p>
            </div>
            {statut === 'non_justifiee' && x.absence && (
              <Link to={`/parent/presences?justifier=${x.absence.id}`} className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-brand-700 px-4 text-sm font-semibold text-white hover:bg-brand-800 sm:ml-2">
                Justifier <ArrowRight className="size-4" aria-hidden />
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
  const { etat, eleve, classe, creneaux } = useEleve();
  const { date, aujourdhui } = jourScolaire();
  const jourActuel = jourDe(date)!;
  const [jour, setJour] = useState<Jour>(jourActuel);
  const [semaine, setSemaine] = useState(false);
  if (!eleve) return null;
  const fille = eleve.sexe === 'F';
  const cellule = (j: string, p: string) => creneaux.find((c) => c.jour === j && c.plage === p);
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
        <Titre titre="Emploi du temps" texte={eleve.classe} />
        <Bloc>
          <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
            <span className="grid size-14 place-items-center rounded-2xl bg-papier text-encre-doux"><CalendarX2 className="size-7" aria-hidden /></span>
            <p className="font-display text-xl font-bold">Pas encore publié</p>
            <p className="max-w-md text-[15px] text-encre-doux">L’école n’a pas encore créé l’emploi du temps de la {eleve.classe}. Vous recevrez une notification dès qu’il sera disponible.</p>
          </div>
        </Bloc>
      </>
    );

  const imprimerGrille = () =>
    imprimer(`Emploi du temps ${eleve.classe}`, `${entete(`Emploi du temps de la ${eleve.classe}`)}
      <p>${html(`${eleve.prenom} ${eleve.nom}`)} · ${html(classe?.salle ?? '')} · ${creneaux.length} cours par semaine</p>
      <table><tr><th>Horaire</th>${jours.map((j) => `<th>${j}</th>`).join('')}</tr>
      ${plages.map((p) => `<tr><th>${p}</th>${jours.map((j) => { const c = cellule(j, p); return `<td>${c ? `<b>${html(c.matiere)}</b><br/>${html(c.prof)}<br/><small>${html(c.salle)}</small>` : ''}</td>`; }).join('')}</tr>`).join('')}
      </table>`);

  return (
    <>
      <Titre
        titre="Emploi du temps"
        texte={<>{eleve.classe}{classe?.salle ? ` · ${classe.salle}` : ''}{majLe ? ` · mis à jour par l’école le ${jjmm(majLe)} à ${hm(majLe)}` : ''}</>}
        action={<Button variant="secondary" icon={Printer} onClick={imprimerGrille}>Imprimer ou PDF</Button>}
      />
      {changements.map((c) => (
        <p key={c.id} className="mb-4 flex gap-3 rounded-2xl bg-orange-50 px-4 py-3 text-[14.5px] text-[#6B3A00]">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span><b>Changement :</b> {c.matiere} a lieu le {c.jour.toLowerCase()} {c.plage}. {c.changement}. Modifié le {jjmm(c.modifieLe!)}.</span>
        </p>
      ))}
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Chiffre label="Cours par semaine" valeur={creneaux.length} />
        <Chiffre label="Heures par semaine" valeur={`${creneaux.length * 2} h`} />
        <Chiffre label="Matières" valeur={new Set(creneaux.map((c) => c.matiere)).size} />
        <Chiffre label="Professeur principal" valeur={<span className="text-[17px]">{classe?.pp ?? '—'}</span>} />
      </div>

      {/* Grand écran : la semaine en grille */}
      <section className="hidden rounded-[22px] bg-white p-4 shadow-feuille xl:block">
        <div className="grid grid-cols-[96px_repeat(5,minmax(0,1fr))] gap-2">
          <span />
          {jours.map((j) => (
            <p key={j} className={cn('rounded-xl px-2 py-2 text-center text-sm font-bold', j === jourActuel && aujourdhui ? 'bg-brand-700 text-white' : 'text-encre-doux')}>
              {j}{j === jourActuel && aujourdhui ? ' · aujourd’hui' : ''}
            </p>
          ))}
          {plages.map((p) => (
            <div key={p} className="contents">
              <p className="flex items-center text-[13px] font-semibold text-encre-doux chiffres">{p}</p>
              {jours.map((j) => {
                const c = cellule(j, p);
                if (!c) return <div key={j} className="grid min-h-24 place-items-center rounded-xl bg-[repeating-linear-gradient(135deg,var(--color-papier)_0_8px,white_8px_16px)] text-xs text-encre-pale ring-1 ring-inset ring-papier-ligne/60">Pas de cours</div>;
                const actif = c.id === enCours;
                const modifie = c.modifieLe && c.changement && recent(c.modifieLe);
                return (
                  <div key={j} className={cn('relative min-h-24 rounded-xl p-3', actif ? 'bg-brand-700 text-white' : j === jourActuel && aujourdhui ? 'bg-brand-50 ring-1 ring-inset ring-brand-200' : 'bg-papier', modifie && 'ring-2 ring-inset ring-[#F5B94A]')}>
                    {actif && <span className="absolute right-2 top-2 rounded-full bg-white px-2 py-0.5 text-[10.5px] font-bold text-brand-700">En cours</span>}
                    {modifie && !actif && <span className="absolute right-2 top-2 rounded-full bg-orange-50 px-2 py-0.5 text-[10.5px] font-bold text-[#B45309]">Modifié</span>}
                    <p className={cn('pr-12 text-[14px] font-bold leading-snug', actif ? 'text-white' : 'text-encre')}>{c.matiere}</p>
                    <p className={cn('mt-1 text-xs', actif ? 'text-brand-100' : 'text-encre-doux')}>{c.prof}</p>
                    <p className={cn('text-xs', actif ? 'text-brand-100' : 'text-encre-pale')}>{c.salle}</p>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </section>

      {/* Téléphone et tablette : un jour à la fois, ou toute la semaine en liste */}
      <div className="xl:hidden">
        {!semaine && (
          <div role="tablist" aria-label="Jour" className="mb-4 grid grid-cols-5 gap-1.5">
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
              {semaine && <h2 className="mb-2 font-display text-[17px] font-bold">{j}</h2>}
              {liste.length === 0 ? (
                <p className="rounded-xl bg-white px-4 py-3 text-sm text-encre-doux shadow-feuille">Pas de cours le {j.toLowerCase()}.</p>
              ) : (
                <ul className="flex flex-col gap-2">{liste.map((x) => <LigneCours key={x.c.id} e={x.c.id === enCours && x.etat === 'a_venir' ? { ...x, etat: 'en_cours' } : x} fille={fille} avecAppel={aujourdhui && j === jourActuel} />)}</ul>
              )}
            </section>
          );
        })}
        <Button variant="secondary" icon={CalendarDays} className="w-full sm:w-auto" onClick={() => setSemaine(!semaine)}>{semaine ? 'Voir jour par jour' : 'Voir toute la semaine'}</Button>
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
  return (TRIMESTRES.find((t) => auj <= t.fin) ?? TRIMESTRES[2]).id;
};
/** Durée d'une absence en heures (« Journée » : tous les cours du jour). */
function heuresAbsence(a: Absence, creneaux: Creneau[]) {
  if (a.type === 'retard') return 0;
  if (a.creneau === 'Journée') {
    const j = jourDe(new Date(`${a.date}T12:00`));
    return creneaux.filter((c) => c.jour === j).length * 2 || 6;
  }
  const b = bornes(a.creneau);
  return Math.max(1, Math.round((b.fin - b.debut) / 60));
}
const dateCourte = (iso: string) => {
  const d = new Date(`${iso}T12:00`);
  if (iso === isoJour(new Date())) return 'Aujourd’hui';
  const hier = new Date();
  hier.setDate(hier.getDate() - 1);
  if (iso === isoJour(hier)) return 'Hier';
  const t = d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: '2-digit' }).replace(/\s(\d{2})$/, '/$1');
  return t.charAt(0).toUpperCase() + t.slice(1);
};

export function PresencesParent() {
  const { etat, eleve, creneaux } = useEleve();
  const [params, setParams] = useSearchParams();
  const [trimestre, setTrimestre] = useState(trimestreActuel);
  const [aJustif, setAJustif] = useState<number | null>(() => Number(params.get('justifier')) || null);
  useEffect(() => {
    if (params.get('justifier')) setParams({}, { replace: true });
  }, [params, setParams]);
  const t = TRIMESTRES.find((x) => x.id === trimestre)!;
  const liste = useMemo(
    () => (eleve ? visibles(etat.absences).filter((a) => a.eleveId === eleve.id && a.date >= t.debut && a.date <= t.fin).sort((a, b) => b.date.localeCompare(a.date) || b.creneau.localeCompare(a.creneau)) : []),
    [etat.absences, eleve, t],
  );
  if (!eleve) return null;
  const fille = eleve.sexe === 'F';
  const absences = liste.filter((a) => a.type === 'absence');
  const heures = absences.reduce((s, a) => s + heuresAbsence(a, creneaux), 0);
  // Heures de cours prévues depuis le début du trimestre (jusqu'à aujourd'hui)
  let prevues = 0;
  const fin = new Date(`${(isoJour(new Date()) < t.fin ? isoJour(new Date()) : t.fin)}T12:00`);
  for (let d = new Date(`${t.debut}T12:00`); d <= fin; d.setDate(d.getDate() + 1)) prevues += creneaux.filter((c) => c.jour === jourDe(d)).length * 2;
  const taux = prevues ? Math.max(0, Math.round((1 - heures / prevues) * 100)) : null;
  const nonJustifiees = liste.filter((a) => a.statut === 'non_justifiee').length;
  const absenceJ = aJustif ? etat.absences.find((a) => a.id === aJustif && a.eleveId === eleve.id) : undefined;

  return (
    <>
      <Titre
        titre="Présences et absences"
        texte={`${eleve.prenom} · ${eleve.classe} · ${t.label}`}
        action={
          <label className="w-full sm:w-auto">
            <span className="sr-only">Période</span>
            <select className="field-input sm:w-48" value={trimestre} onChange={(e) => setTrimestre(Number(e.target.value))}>
              {TRIMESTRES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
            </select>
          </label>
        }
      />
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Chiffre label="Taux de présence" valeur={taux === null ? '—' : `${taux} %`} />
        <Chiffre label="Heures d’absence" valeur={`${heures} h`} />
        <Chiffre label="Retards" valeur={liste.length - absences.length} />
        <Chiffre label="Non justifiées" valeur={nonJustifiees} alerte={nonJustifiees > 0} />
      </div>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[1.5fr_1fr] [&>*]:min-w-0">
        <Bloc titre="Historique">
          {liste.length === 0 ? (
            <p className="rounded-xl bg-papier px-4 py-6 text-center text-[15px] text-encre-doux">Aucune absence ni aucun retard sur ce trimestre. Bravo à {eleve.prenom} !</p>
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
                        <p className="text-[14.5px]">{a.creneau}{a.matiere && a.matiere !== '—' ? ` · ${a.matiere}` : ''}</p>
                        <p className="text-[13px] text-encre-doux">{a.type === 'retard' ? `Retard · ${a.duree ?? ''}` : `Absence · ${heuresAbsence(a, creneaux)} h`}</p>
                        {st === 'refusee' && j?.motifRefus && <p className="text-[13px] text-[#B45309]">Refusée par l’école : « {j.motifRefus} »</p>}
                        {(st === 'justifiee' || st === 'en_attente') && (a.motif || j) && <p className="text-[13px] text-encre-pale">{st === 'en_attente' ? `Envoyée le ${jjmm(j?.envoyeLe ?? a.date)} · ` : ''}{a.motif ?? j?.motif}</p>}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 pl-[124px] sm:pl-0">
                      <Pill tone={info.tone}>{info.label}</Pill>
                      {(st === 'non_justifiee' || st === 'refusee') && (
                        <Button size="sm" variant={st === 'refusee' ? 'secondary' : 'primary'} onClick={() => setAJustif(a.id)}>{st === 'refusee' ? 'Renvoyer' : 'Justifier'}</Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Bloc>
        <div className="flex flex-col gap-4">
          <BlocAujourdhui titreCourt />
          <p className="px-1 text-[13px] leading-relaxed text-encre-doux">Une absence est comptée quand l’enseignant la signale à l’appel. Une erreur ? Contactez le secrétariat : seule l’école peut corriger un appel.</p>
        </div>
      </div>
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
    toast('Justification envoyée. L’école va la vérifier.');
    onClose();
  };
  const titre = a.type === 'retard' ? 'Justifier le retard' : 'Justifier l’absence';
  const lead = `${prenom} · ${dateCourte(a.date).toLowerCase()} · ${a.creneau}${a.matiere !== '—' ? ` · ${a.matiere}` : ''}`;
  const corps = (
    <div className={cn(telephone && 'px-4 pb-4')}>
      {telephone && <p className="-mt-1 mb-3 text-[13px] text-encre-doux">{lead}</p>}
      <fieldset>
        <legend className="field-label">Motif <span className="text-stylo">*</span></legend>
        <div className="mt-1 flex flex-wrap gap-2">
          {MOTIFS_JUSTIFICATION.map((m) => (
            <label key={m} className={cn('cursor-pointer rounded-full px-3.5 py-2 text-[14px] font-semibold ring-inset transition-colors has-[:focus-visible]:ring-brand-500', motif === m ? 'bg-brand-50 text-brand-800 ring-2 ring-brand-700' : 'ring-1 ring-papier-ligne hover:ring-brand-300')}>
              <input type="radio" name="motif" value={m} checked={motif === m} onChange={() => setMotif(m)} className="sr-only" />
              {m}
            </label>
          ))}
        </div>
        {essai && !motif && <p className="mt-1.5 text-[13px] font-medium text-stylo">Choisissez un motif.</p>}
      </fieldset>
      <label className="mt-4 block">
        <span className="field-label">Message à l’école{motif === 'Autre' && <span className="text-stylo"> *</span>}</span>
        <textarea rows={3} value={message} onChange={(e) => setMessage(e.target.value)} className="field-input min-h-20 py-2.5" placeholder="Ex. : elle avait de la fièvre, je suis venue la chercher." />
        {essai && motif === 'Autre' && message.trim().length < 5 && <span className="mt-1 block text-[13px] font-medium text-stylo">Expliquez le motif en quelques mots.</span>}
      </label>
      <div className="mt-4">
        <span className="field-label">Justificatif (facultatif)</span>
        {fichier ? (
          <p className="flex items-center gap-3 rounded-xl bg-papier px-3.5 py-3 text-[14px]">
            <FileText className="size-5 shrink-0 text-brand-700" aria-hidden />
            <span className="min-w-0 flex-1 truncate">{fichier.nom} · {(fichier.taille / 1048576).toFixed(1).replace('.', ',')} Mo</span>
            <button type="button" onClick={() => setFichier(null)} className="cursor-pointer text-sm font-semibold text-stylo hover:underline">Retirer</button>
          </p>
        ) : (
          <label className="flex cursor-pointer flex-col items-center gap-1 rounded-xl border-2 border-dashed border-papier-ligne px-4 py-4 text-center text-[14px] text-encre-doux hover:border-brand-300 has-[:focus-visible]:border-brand-500">
            <Camera className="size-5 text-brand-700" aria-hidden />
            <span className="font-semibold text-brand-800">Prendre en photo ou choisir un fichier</span>
            <span className="text-[12.5px]">Certificat médical, mot signé… (photo ou PDF, 5 Mo max.)</span>
            <input
              type="file"
              accept="image/*,application/pdf"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                if (f.size > TAILLE_MAX) return setErreur('Fichier trop lourd : 5 Mo maximum.');
                setErreur('');
                setFichier({ nom: f.name, taille: f.size });
              }}
            />
          </label>
        )}
        {erreur && <p className="mt-1.5 text-[13px] font-medium text-stylo">{erreur}</p>}
      </div>
      <p className="mt-4 rounded-xl bg-brand-50 px-3.5 py-3 text-[13px] text-brand-900">La secrétaire vérifie, puis accepte ou refuse. Vous recevez la réponse en notification.</p>
    </div>
  );
  if (telephone)
    return (
      <Feuille titre={titre} onClose={onClose} pied={<Button className="w-full" onClick={envoyer}>Envoyer à l’école</Button>}>
        {corps}
      </Feuille>
    );
  return (
    <Modal title={titre} lead={lead} onClose={onClose} width="max-w-lg" footer={<><Button variant="secondary" onClick={onClose}>Annuler</Button><Button onClick={envoyer}>Envoyer à l’école</Button></>}>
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
    const t = [...new Set([...lireLus(), ...nouveaux])];
    try {
      localStorage.setItem(CLE_LUS, JSON.stringify(t));
    } catch {
      /* stockage indisponible */
    }
    setLus(t);
    window.dispatchEvent(new Event('fs:avis-parent'));
  };
  return { liste, lus, nonLus: liste.filter((a) => !lus.includes(a.id)).length, marquer };
}
