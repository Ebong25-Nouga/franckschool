import { cn } from '@/lib/utils';
import { Check, ChevronDown, Clock, FlaskConical, Lock, UserCheck } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, EmptyState, Modal, Pill, SearchInput, useToast, type PillTone } from '@/components/kit';
import { Titre } from '@/components/espace';
import { heureSimulee, lundiDe, maintenant, simulerHeure } from '@/lib/horloge';
import { useEnseignant } from './EspaceEnseignant';
import { isoJour, isoMinute, jours as joursSemaine, type Appel, type Creneau, type Signale } from '../secretariat/donnees';
import { useSecretariat, visibles } from '../secretariat/store';
import { AppelsEnseignants } from '../secretariat/Appels';
import { MODE_API } from '@/lib/api';
import { AppelServeur } from './AppelServeur';
import { t } from '@/lib/langue';

/* =========================================================
 * Faire l'appel (décision 038)
 * - Un appel par cours de l'emploi du temps et par date, fait par l'enseignant du cours.
 * - Seuls ses jours de cours de la semaine sont proposés ; les jours à venir sont verrouillés.
 * - Un cours s'ouvre à son heure de début ; l'appel se corrige jusqu'à la fin de la journée.
 * - Les jours passés se consultent seulement. Les absences et retards vont à la secrétaire.
 * ======================================================= */

const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const dateCourte = (d: Date) => `${d.getDate() === 1 ? '1er' : d.getDate()} ${MOIS[d.getMonth()]}`;
const minutesDe = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};
const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`;
const MINUTES_RETARD = [5, 10, 15, 20, 30, 45, 60];

type EtatCours = 'fait' | 'a_faire' | 'avenir' | 'manque';
const badgeCours: Record<EtatCours, { texte: string; tone: PillTone }> = {
  fait: { texte: 'Appel fait', tone: 'valide' },
  a_faire: { texte: 'À faire', tone: 'encre' },
  avenir: { texte: 'À venir', tone: 'neutre' },
  manque: { texte: 'Non fait', tone: 'stylo' },
};

interface JourCours {
  jour: (typeof joursSemaine)[number];
  date: Date;
  iso: string;
  quand: 'passe' | 'aujourdhui' | 'avenir';
  cours: Creneau[];
}

/** Jours de cours de l'enseignant cette semaine, avec l'état de l'appel de chaque cours. */
export function useAppels() {
  const { profil } = useEnseignant();
  const { etat } = useSecretariat();
  const [now, setNow] = useState(maintenant);
  useEffect(() => {
    const tv = window.setInterval(() => setNow(maintenant()), 30_000);
    return () => window.clearInterval(tv);
  }, []);
  const cle = `${profil.civilite} ${profil.nom}`;
  const aujourdhui = isoJour(now);
  const lundi = lundiDe(now);
  const jours: JourCours[] = joursSemaine
    .map((jour, i) => {
      const date = new Date(lundi);
      date.setDate(lundi.getDate() + i);
      const iso = isoJour(date);
      const cours = etat.creneaux.filter((c) => c.jour === jour && (c.prof === cle || c.prof.startsWith(`${cle} `))).sort((a, b) => a.plage.localeCompare(b.plage));
      return { jour, date, iso, quand: iso < aujourdhui ? 'passe' : iso === aujourdhui ? 'aujourdhui' : 'avenir', cours } as JourCours;
    })
    .filter((j) => j.cours.length);
  const appelDe = (c: Creneau, iso: string) => etat.appels.find((a) => a.creneauId === c.id && a.date === iso);
  const etatDe = (c: Creneau, j: JourCours): EtatCours => {
    if (appelDe(c, j.iso)) return 'fait';
    if (j.quand === 'passe') return 'manque';
    if (j.quand === 'avenir') return 'avenir';
    return now.getHours() * 60 + now.getMinutes() >= minutesDe(c.plage.split(' – ')[0]) ? 'a_faire' : 'avenir';
  };
  const duJour = jours.find((j) => j.quand === 'aujourdhui');
  const aFaire = duJour ? duJour.cours.filter((c) => etatDe(c, duJour) === 'a_faire') : [];
  return { now, setNow, jours, appelDe, etatDe, aFaire };
}

/* ---------- Liste déroulante avec options verrouillées ---------- */
interface Option {
  value: string;
  label: string;
  detail: string;
  badge: { texte: string; tone: PillTone };
  verrou?: boolean;
  /** Texte du bouton une fois choisi (sinon : label) */
  resume?: string;
}
function Choix({ id, label, aide, valeur, options, onChange, note, className }: { id: string; label: string; aide?: string; valeur: string; options: Option[]; onChange: (v: string) => void; note?: string; className?: string }) {
  const [ouvert, setOuvert] = useState(false);
  const zone = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ouvert) return;
    const fermer = (e: MouseEvent) => !zone.current?.contains(e.target as Node) && setOuvert(false);
    const echap = (e: KeyboardEvent) => e.key === 'Escape' && setOuvert(false);
    document.addEventListener('mousedown', fermer);
    document.addEventListener('keydown', echap);
    return () => {
      document.removeEventListener('mousedown', fermer);
      document.removeEventListener('keydown', echap);
    };
  }, [ouvert]);
  const choisi = options.find((o) => o.value === valeur);
  return (
    <div ref={zone} className={cn('relative min-w-0', className)}>
      <span id={`${id}-l`} className="field-label">
        {t(label)} {aide && <span className="font-medium text-encre-pale">· {t(aide)}</span>}
      </span>
      <button type="button" aria-haspopup="listbox" aria-expanded={ouvert} aria-labelledby={`${id}-l`} onClick={() => setOuvert(!ouvert)} className={cn('field-input flex cursor-pointer items-center justify-between gap-2 text-left font-semibold', ouvert && 'ring-2 ring-brand-700')}>
        <span className="truncate">{choisi?.resume ?? choisi?.label ?? '—'}</span>
        <span className="flex shrink-0 items-center gap-2">
          {choisi && <span className="hidden sm:inline"><Pill tone={choisi.badge.tone} dot={false}>{t(choisi.badge.texte)}</Pill></span>}
          <ChevronDown className={cn('size-4 text-brand-700 transition-transform', ouvert && 'rotate-180')} aria-hidden />
        </span>
      </button>
      {ouvert && (
        <ul role="listbox" aria-labelledby={`${id}-l`} className="absolute inset-x-0 top-full z-20 mt-2 max-h-96 overflow-y-auto rounded-2xl bg-white p-1.5 shadow-leve ring-1 ring-papier-ligne sm:min-w-[340px]">
          {options.map((o) => (
            <li key={o.value} role="option" aria-selected={o.value === valeur} aria-disabled={o.verrou}>
              <button
                type="button"
                disabled={o.verrou}
                onClick={() => (onChange(o.value), setOuvert(false))}
                className={cn('flex w-full items-center justify-between gap-3 rounded-[10px] px-3 py-2.5 text-left', o.verrou ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:bg-papier', o.value === valeur && 'bg-brand-50')}
              >
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 text-[14.5px] font-bold text-encre">
                    {o.verrou ? <Lock className="size-3.5 shrink-0" aria-hidden /> : o.value === valeur ? <Check className="size-4 shrink-0 text-brand-700" aria-hidden /> : null}
                    <span className="truncate">{t(o.label)}</span>
                  </span>
                  <span className="block truncate text-[13px] text-encre-doux">{t(o.detail)}</span>
                </span>
                <Pill tone={o.badge.tone} dot={false}>{t(o.badge.texte)}</Pill>
              </button>
            </li>
          ))}
          {note && <li className="px-3 pb-1.5 pt-2 text-[12.5px] text-encre-pale">{t(note)}</li>}
        </ul>
      )}
    </div>
  );
}

/* ---------- Page ---------- */
export default function FaireAppel() {
  return MODE_API ? <AppelServeur /> : <FaireAppelDemo />;
}

function FaireAppelDemo() {
  const appels = useAppels();
  const simulee = heureSimulee();
  const { now, setNow } = appels;
  return (
    <>
      <Titre titre={t('Faire l’appel')} texte={t('Choisissez le cours, puis marquez les absents et les retards. Chaque cours a son propre appel.')} />
      {/* Une heure simulée change : on repart du jour et du cours par défaut */}
      <Contenu key={simulee ? isoMinute(now) : 'reel'} {...appels} />
      <Simulation now={now} simulee={simulee} onChange={(d) => (simulerHeure(d), setNow(maintenant()))} />
    </>
  );
}

function Contenu({ now, jours, appelDe, etatDe }: ReturnType<typeof useAppels>) {
  const aujourdhui = jours.find((j) => j.quand === 'aujourdhui');
  const parDefaut = aujourdhui ?? [...jours].reverse().find((j) => j.quand === 'passe') ?? jours[0];
  const [jourIso, setJourIso] = useState(parDefaut?.iso ?? '');
  const jour = jours.find((j) => j.iso === jourIso) ?? parDefaut;
  const coursParDefaut = (j?: JourCours) => (j ? (j.cours.find((c) => etatDe(c, j) === 'a_faire') ?? j.cours.find((c) => etatDe(c, j) !== 'avenir') ?? j.cours[0])?.id : undefined);
  const [coursId, setCoursId] = useState(() => coursParDefaut(jour));
  const cours = jour?.cours.find((c) => c.id === coursId) ?? jour?.cours.find((c) => c.id === coursParDefaut(jour));
  const [modifie, setModifie] = useState(false);
  const [enAttente, setEnAttente] = useState<{ jour: string; cours?: number } | null>(null);

  const aller = (cible: { jour: string; cours?: number }) => {
    const j = jours.find((x) => x.iso === cible.jour);
    setJourIso(cible.jour);
    setCoursId(cible.cours ?? coursParDefaut(j));
    setModifie(false);
  };
  const demander = (cible: { jour: string; cours?: number }) => (modifie ? setEnAttente(cible) : aller(cible));

  const optionsJours: Option[] = jours.map((j) => {
    const faits = j.cours.filter((c) => appelDe(c, j.iso)).length;
    return {
      value: j.iso,
      label: `${j.jour} ${dateCourte(j.date)}`,
      detail: j.quand === 'avenir' ? 'Pas encore arrivé' : j.quand === 'aujourdhui' ? `Aujourd’hui · ${j.cours.length} cours` : `${faits} appel${faits > 1 ? 's' : ''} fait${faits > 1 ? 's' : ''} sur ${j.cours.length} · consultation`,
      badge: j.quand === 'avenir' ? { texte: 'Pas encore', tone: 'neutre' } : j.quand === 'aujourdhui' ? { texte: 'Aujourd’hui', tone: 'encre' } : { texte: 'Passé', tone: faits < j.cours.length ? 'stylo' : 'valide' },
      verrou: j.quand === 'avenir',
    };
  });
  const sansCours = joursSemaine.filter((n) => !jours.some((j) => j.jour === n));
  const optionsCours: Option[] = (jour?.cours ?? []).map((c) => {
    const e = etatDe(c, jour!);
    const debut = c.plage.split(' – ')[0];
    return { value: String(c.id), label: `${c.plage} · ${c.classe}`, resume: `${c.plage} · ${c.classe} · ${c.matiere} · ${c.salle}`, detail: `${c.matiere} · ${c.salle}${e === 'avenir' ? ` · s’ouvre à ${debut}` : ''}`, badge: badgeCours[e], verrou: e === 'avenir' };
  });

  return (
    <>
      {jours.length === 0 ? (
        <section className="rounded-[22px] bg-white shadow-feuille">
          <EmptyState icon={UserCheck} title={t('Aucun cours dans votre emploi du temps')} text="L’appel se fait sur les cours que la secrétaire a placés dans l’emploi du temps. Rien n’y figure encore pour vous." />
        </section>
      ) : (
        <>
          {!jours.some((j) => j.quand === 'aujourdhui') && (
            <p role="status" className="mb-4 flex items-start gap-2.5 rounded-2xl bg-feutre-50 px-4 py-3 text-[14.5px] text-feutre-700">
              <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>{t('Vous n’avez')} <b>{t('pas cours aujourd’hui')}</b> {t(': les appels passés se consultent seulement. Le bouton')} <b>{t('« Valider l’appel »')}</b> {t('apparaît le jour de vos cours, dès que le cours a commencé.')}</span>
            </p>
          )}
          <section className="mb-5 rounded-[22px] bg-white p-5 shadow-feuille sm:p-6">
            <div className="grid gap-4 md:grid-cols-[300px_minmax(0,1fr)]">
              <Choix id="appel-jour" label={t('1. Jour')} aide={t('mes jours de cours')} valeur={jour?.iso ?? ''} options={optionsJours} onChange={(v) => v !== jour?.iso && demander({ jour: v })} note={sansCours.length ? `${sansCours.join(', ')} : pas de cours, ${sansCours.length > 1 ? 'ils n’apparaissent' : 'il n’apparaît'} pas.` : undefined} />
              <Choix id="appel-cours" label={t('2. Choisir le cours')} aide={t('{v1} cours ce jour', { v1: jour?.cours.length ?? 0 })} valeur={String(cours?.id ?? '')} options={optionsCours} onChange={(v) => Number(v) !== cours?.id && demander({ jour: jour!.iso, cours: Number(v) })} />
            </div>
          </section>
          {jour && cours && <Feuille key={`${cours.id}|${jour.iso}|${appelDe(cours, jour.iso)?.modifieLe ?? appelDe(cours, jour.iso)?.valideLe ?? ''}`} cours={cours} jour={jour} etatCours={etatDe(cours, jour)} appel={appelDe(cours, jour.iso)} now={now} onModifie={setModifie} />}
        </>
      )}

      {enAttente && (
        <Modal title={t('Quitter cet appel ?')} lead="Vos changements sur la liste ne sont pas encore enregistrés." onClose={() => setEnAttente(null)} footer={<><Button variant="secondary" onClick={() => setEnAttente(null)}>{t('Rester')}</Button><Button variant="danger" onClick={() => (aller(enAttente), setEnAttente(null))}>{t('Quitter sans enregistrer')}</Button></>}>
          <p className="text-encre-doux">{t('Si vous changez de jour ou de cours maintenant, les absents et retards que vous venez de marquer seront perdus.')}</p>
        </Modal>
      )}
    </>
  );
}

/* ---------- Feuille d'appel d'un cours ---------- */
type Marque = { statut: 'present' | 'absent' | 'retard'; minutes: number };

function Feuille({ cours, jour, etatCours, appel, now, onModifie }: { cours: Creneau; jour: JourCours; etatCours: EtatCours; appel?: Appel; now: Date; onModifie: (v: boolean) => void }) {
  const { etat, enregistrerAppel } = useSecretariat();
  const toast = useToast();
  const eleves = useMemo(() => visibles(etat.eleves).filter((e) => e.classe === cours.classe && e.situation === 'inscrit').sort((a, b) => `${a.nom} ${a.prenom}`.localeCompare(`${b.nom} ${b.prenom}`)), [etat.eleves, cours.classe]);
  const depart = useMemo(() => {
    const m: Record<number, Marque> = {};
    appel?.signales.forEach((s) => (m[s.eleveId] = { statut: s.statut, minutes: s.minutes ?? 15 }));
    return m;
  }, [appel]);
  const [marques, setMarques] = useState<Record<number, Marque>>(depart);
  const [q, setQ] = useState('');
  const modifie = JSON.stringify(marques) !== JSON.stringify(depart);
  useEffect(() => onModifie(modifie), [modifie, onModifie]);
  useEffect(() => () => onModifie(false), [onModifie]);

  const editable = jour.quand === 'aujourdhui' && (etatCours === 'a_faire' || etatCours === 'fait');
  const debut = cours.plage.split(' – ')[0];
  const enTete = (
    <div className="flex flex-wrap items-center justify-between gap-3 p-5 sm:px-6">
      <div className="min-w-0">
        <h2 className="font-display text-xl font-bold">{t(cours.classe)} · {t(cours.matiere)}</h2>
        <p className="text-sm text-encre-doux">{t(jour.jour)} {dateCourte(jour.date)} · {t(cours.plage)} · {t(cours.salle)} · {eleves.length} {t('élève')}{eleves.length > 1 ? 's' : ''}</p>
      </div>
      {(editable || appel) && (
        <div className="flex flex-wrap gap-2" aria-live="polite">
          <Pill tone="valide" dot={false}>{pluriel(eleves.filter((e) => !marques[e.id]).length, 'présent')}</Pill>
          <Pill tone="stylo" dot={false}>{pluriel(Object.values(marques).filter((m) => m.statut === 'absent').length, 'absent')}</Pill>
          <Pill tone="orange" dot={false}>{pluriel(Object.values(marques).filter((m) => m.statut === 'retard').length, 'retard')}</Pill>
        </div>
      )}
    </div>
  );

  if (etatCours === 'avenir')
    return (
      <section className="rounded-[22px] bg-white shadow-feuille">
        {enTete}
        <EmptyState icon={Lock} title={t('Ce cours n’a pas encore commencé')} text={`L’appel s’ouvrira à ${debut}, à l’heure du début du cours.`} />
      </section>
    );
  if (etatCours === 'manque')
    return (
      <section className="rounded-[22px] bg-white shadow-feuille">
        {enTete}
        <EmptyState icon={Clock} title={t('Appel non fait')} text="Ce jour est passé : l’appel ne peut plus être fait. La secrétaire voit ce cours comme « non fait »." />
      </section>
    );

  const tv = q.trim().toLowerCase();
  const liste = eleves.filter((e) => !tv || `${e.nom} ${e.prenom} ${e.matricule}`.toLowerCase().includes(tv));
  const marquer = (id: number, statut: Marque['statut']) =>
    setMarques((m) => {
      const n = { ...m };
      if (statut === 'present') delete n[id];
      else n[id] = { statut, minutes: m[id]?.minutes ?? 15 };
      return n;
    });

  const valider = () => {
    const signales: Signale[] = Object.entries(marques).map(([id, m]) => ({ eleveId: Number(id), statut: m.statut as Signale['statut'], minutes: m.statut === 'retard' ? m.minutes : undefined }));
    enregistrerAppel({ creneauId: cours.id, date: jour.iso, classe: cours.classe, matiere: cours.matiere, salle: cours.salle, plage: cours.plage, prof: cours.prof, effectif: eleves.length, signales }, isoMinute(now));
    const a = signales.filter((s) => s.statut === 'absent').length;
    const r = signales.length - a;
    toast(`${appel ? 'Appel corrigé' : 'Appel validé'} : ${pluriel(a, 'absent')}, ${pluriel(r, 'retard')}.${signales.length ? ' La secrétaire est informée.' : ''}`);
  };

  return (
    <section className="rounded-[22px] bg-white shadow-feuille">
      {enTete}
      <div className="flex flex-col gap-3 border-t border-papier-ligne/70 bg-papier px-5 py-3 text-[14px] text-encre-doux sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <p>
          {!editable ? (
            <><Lock className="mr-1 inline size-3.5" aria-hidden />{t('Appel du')} {jour.jour.toLowerCase()}{t(', validé à')} {appel!.valideLe.slice(11, 16)}{appel!.modifieLe ? t(', corrigé à {v1}', { v1: appel!.modifieLe.slice(11, 16) }) : ''}{t('. Verrouillé : consultation seulement.')}</>
          ) : appel ? (
            <>{t('Appel validé à')} <b className="text-encre">{appel.valideLe.slice(11, 16)}</b>{appel.modifieLe ? t(', corrigé à {v1}', { v1: appel.modifieLe.slice(11, 16) }) : ''}{t('. Vous pouvez le corriger jusqu’à ce soir.')}</>
          ) : (
            <>{t('Tous les élèves sont')} <b className="text-encre">{t('présents')}</b> {t('au départ : touchez seulement les absents et les retards.')}</>
          )}
        </p>
        {eleves.length > 8 && <SearchInput value={q} onChange={setQ} label={t('Chercher un élève')} placeholder={t('Chercher un élève')} className="sm:max-w-64" />}
      </div>

      {eleves.length === 0 ? (
        <EmptyState icon={UserCheck} title={t('Aucun élève inscrit')} text="Cette classe n’a pas encore d’élève inscrit." />
      ) : (
        <ul>
          {liste.map((e) => {
            const m = marques[e.id];
            const s = m?.statut ?? 'present';
            return (
              <li key={e.id} className={cn('flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-papier-ligne/70 px-4 py-3 sm:flex-nowrap sm:px-6', s === 'absent' && 'bg-stylo-50/60', s === 'retard' && 'bg-orange-50/60')}>
                <span className="w-6 shrink-0 text-[13px] text-encre-pale chiffres">{eleves.indexOf(e) + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{t(e.nom)} {t(e.prenom)}</p>
                  <p className="text-[12.5px] text-encre-pale chiffres">{t(e.matricule)}</p>
                </div>
                {s === 'retard' && (
                  <label className="shrink-0">
                    <span className="sr-only">{t('Minutes de retard de')} {t(e.nom)} {t(e.prenom)}</span>
                    <select disabled={!editable} value={m!.minutes} onChange={(ev) => setMarques((x) => ({ ...x, [e.id]: { statut: 'retard', minutes: Number(ev.target.value) } }))} className="h-9 rounded-lg border border-orange/40 bg-white px-2 text-[13.5px] font-semibold text-orange disabled:opacity-70">
                      {MINUTES_RETARD.map((n) => <option key={n} value={n}>{n} {t('min')}</option>)}
                    </select>
                  </label>
                )}
                <div role="radiogroup" aria-label={t('Présence de {nom} {prenom}', { nom: e.nom, prenom: e.prenom })} className="ml-auto flex shrink-0 gap-1.5 max-sm:w-full max-sm:pl-9">
                  {([['present', 'Présent', 'bg-valide text-white'], ['absent', 'Absent', 'bg-stylo text-white'], ['retard', 'Retard', 'bg-orange text-white']] as const).map(([v, l, actif]) => (
                    <button key={v} type="button" role="radio" aria-checked={s === v} disabled={!editable} onClick={() => marquer(e.id, v)} className={cn('min-h-10 flex-1 rounded-[9px] px-3 text-[13.5px] font-semibold transition-colors sm:flex-none', s === v ? actif : 'bg-papier-2 text-encre-doux', editable ? 'cursor-pointer' : 'cursor-not-allowed opacity-55', editable && s !== v && 'hover:bg-papier-ligne')}>
                      {t(l)}
                    </button>
                  ))}
                </div>
              </li>
            );
          })}
          {liste.length === 0 && <li className="border-t border-papier-ligne/70 px-6 py-6 text-center text-sm text-encre-doux">{t('Aucun élève ne correspond à «')} {t(q)} ».</li>}
        </ul>
      )}

      {editable && eleves.length > 0 && (
        <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 rounded-b-[22px] border-t border-papier-ligne bg-white px-5 py-4 sm:px-6">
          <p className="text-[13.5px] text-encre-doux">{eleves.length} {t('élèves · vous pourrez corriger cet appel jusqu’à la fin de la journée.')}</p>
          <Button icon={Check} onClick={valider} disabled={!!appel && !modifie}>{appel ? t('Enregistrer la correction') : t('Valider l’appel')}</Button>
        </div>
      )}
    </section>
  );
}

/* ---------- Démonstration : simuler un jour et une heure de cours ---------- */
function Simulation({ now, simulee, onChange }: { now: Date; simulee: boolean; onChange: (d: Date | null) => void }) {
  const reel = new Date();
  const weekend = reel.getDay() === 0 || reel.getDay() === 6;
  // En semaine : aujourd'hui et les jours suivants ; le week-end : la semaine qui vient
  const lundi = lundiDe(reel);
  if (weekend) lundi.setDate(lundi.getDate() + 7);
  const jours = joursSemaine
    .map((nom, i) => {
      const d = new Date(lundi);
      d.setDate(lundi.getDate() + i);
      return { nom, d };
    })
    .filter(({ d }) => isoJour(d) >= isoJour(reel));
  const [jour, setJour] = useState(() => isoJour(now));
  const [heure, setHeure] = useState(() => (simulee ? `${String(now.getHours()).padStart(2, '0')}:${now.getMinutes() < 30 ? '00' : '30'}` : '10:30'));
  const [ouvert, setOuvert] = useState(simulee);
  const heures = Array.from({ length: 22 }, (_, i) => `${String(7 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
  const appliquer = () => {
    const [h, m] = heure.split(':').map(Number);
    const d = new Date(`${jour}T00:00:00`);
    d.setHours(h, m);
    onChange(d);
  };
  return (
    <aside className="mt-10 border-t border-dashed border-papier-ligne pt-4 text-[13.5px] text-encre-doux">
      <button type="button" aria-expanded={ouvert} onClick={() => setOuvert(!ouvert)} className="flex cursor-pointer items-center gap-2 font-semibold text-encre-doux hover:text-brand-700">
        <FlaskConical className="size-4" aria-hidden />{t('Démonstration : changer le jour et l’heure')}{simulee && <span className="font-normal"> {t('· heure simulée')}</span>}
        <ChevronDown className={cn('size-4 transition-transform', ouvert && 'rotate-180')} aria-hidden />
      </button>
      {ouvert && (
        <div className="mt-3 rounded-[18px] border border-dashed border-papier-ligne bg-white/60 p-4">
          <p>
            {t('Ce réglage existe seulement dans la démonstration et')} <b className="text-encre">{t('disparaîtra avec le serveur')}</b>{t('. Il permet d’essayer l’appel un jour de cours, à une heure où le cours a commencé. Heure utilisée :')} <b className="text-encre">{t(joursSemaine[(now.getDay() + 6) % 7]) ?? (now.getDay() === 0 ? t('Dimanche') : t('Samedi'))} {dateCourte(now)}, {String(now.getHours()).padStart(2, '0')}:{String(now.getMinutes()).padStart(2, '0')}</b>
            {simulee ? t(' (simulée).') : t(' (heure réelle).')}
          </p>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1">
              <span className="text-[12.5px] font-semibold text-encre">{t('Jour')}</span>
              <select value={jour} onChange={(e) => setJour(e.target.value)} className="h-10 rounded-lg border border-papier-ligne bg-white px-2 text-encre">
                {!jours.some((j) => isoJour(j.d) === jour) && <option value={jour} disabled>—</option>}
                {jours.map((j) => <option key={j.nom} value={isoJour(j.d)}>{t(j.nom)} {dateCourte(j.d)}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-[12.5px] font-semibold text-encre">{t('Heure')}</span>
              <select value={heure} onChange={(e) => setHeure(e.target.value)} className="h-10 rounded-lg border border-papier-ligne bg-white px-2 text-encre">
                {heures.map((h) => <option key={h} value={h}>{t(h)}</option>)}
              </select>
            </label>
            <Button size="sm" variant="secondary" onClick={appliquer} disabled={!jours.some((j) => isoJour(j.d) === jour)}>{t('Simuler')}</Button>
            {simulee && <Button size="sm" variant="ghost" onClick={() => onChange(null)}>{t('Revenir à l’heure réelle')}</Button>}
          </div>
        </div>
      )}
    </aside>
  );
}

/** Titulaire : les appels de sa classe principale, en consultation seulement. */
export function AppelsClasse() {
  const { titulaire } = useEnseignant();
  if (!titulaire) return <EmptyState icon={Lock} title={t('Réservé au titulaire')} text="Cette page montre les appels de la classe principale du titulaire." />;
  return <AppelsEnseignants lectureSeule classe={titulaire} />;
}
