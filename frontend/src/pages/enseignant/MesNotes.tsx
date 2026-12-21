import { cn } from '@/lib/utils';
import { AlertCircle, ArrowLeft, ArrowRight, History, Lock, Save, Send, Star, Users2, X } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button, Grade, Pill, Segmented, useToast, type PillTone } from '@/components/kit';
import { Bloc, Titre } from '@/components/espace';
import { appreciation, note } from '@/data/demo';
import { datesSaisie, isoMinute, type EtapeValidation, type Releve, type StatutReleve } from '../secretariat/donnees';
import { aujourdhui, useSecretariat, visibles } from '../secretariat/store';
import { useEnseignant } from './EspaceEnseignant';
import { MODE_API } from '@/lib/api';
import { MesNotesServeur } from './MesNotesServeur';
import { t } from '@/lib/langue';

/* =========================================================
 * Circuit des notes (décision 061)
 * L'enseignant travaille sur des RELEVÉS : une matière, une classe, une séquence.
 * Ce sont les mêmes relevés que l'administration valide (« Notes et validation »).
 * Côté base : un relevé = les évaluations d'une matière/classe/séquence, dont le
 * statut change ensemble (evaluations.statut, décision D3).
 * ======================================================= */
export const SEQUENCE_COURANTE = 2;
const SEQUENCES = [
  { n: 1, label: 'Séquence 1' },
  { n: 2, label: 'Séquence 2' },
  { n: 3, label: 'Séquence 3 · janvier', future: true },
];

/** Notes d'exemple (le relevé n'a pas encore de notes enregistrées dans la démonstration). */
const EXEMPLES = ['12', '14,5', '9', '16', '11,25', '8,5', '13', '17,75', '10,5', '6', '15,5', '12,75', '11', '13,5', '7,5', '14'];
function exemple(r: Releve, k: number, i: number) {
  const rempli = r.statut === 'non_commencee' ? false : r.statut === 'brouillon' ? i < r.notes : true;
  return rempli ? EXEMPLES[(r.id * 5 + k * 7 + i * 3) % EXEMPLES.length] : '';
}
/** Une note est toujours un nombre, 0 compris (décision 083) ; une case vide = pas encore de note. */
const lire = (v: string) => (v.trim() ? Number(v.replace(',', '.')) : null);
const erreurNote = (v: string) => {
  if (!v.trim()) return '';
  const n = lire(v)!;
  return Number.isNaN(n) || n < 0 || n > 20 ? 'Un nombre entre 0 et 20' : '';
};
const jourMois = (iso?: string) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '');
const jourMoisAn = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/** Les classes, matières et relevés de l'enseignant connecté, lus dans les données partagées. */
// eslint-disable-next-line react-refresh/only-export-components
export function useMesReleves() {
  const { profil } = useEnseignant();
  const { etat } = useSecretariat();
  const cle = `${profil.civilite} ${profil.nom}`;
  const estMoi = (p: string) => p === cle || p.startsWith(`${cle} `);
  const mesCreneaux = etat.creneaux.filter((c) => estMoi(c.prof));
  const voulues = new Set([...profil.affectations.map((a) => a.classe), ...mesCreneaux.map((c) => c.classe)]);
  const matieres = visibles(etat.matieres).filter((m) => estMoi(m.prof) && voulues.has(m.classe));
  const classes = visibles(etat.classes).map((c) => c.nom).filter((c) => matieres.some((m) => m.classe === c));
  const releves = etat.releves.filter((r) => estMoi(r.prof) && matieres.some((m) => m.classe === r.classe && m.nom === r.matiere));
  const elevesDe = (classe: string) => etat.eleves.filter((e) => e.classe === classe && e.etat === 'actif').sort((a, b) => `${a.nom} ${a.prenom}`.localeCompare(`${b.nom} ${b.prenom}`));
  const heures = (classe: string, matiere: string) =>
    mesCreneaux
      .filter((c) => c.classe === classe && c.matiere === matiere)
      .reduce((s, c) => {
        const [d, f] = c.plage.split(' – ').map((h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5)));
        return s + (f - d) / 60;
      }, 0) || profil.affectations.find((a) => a.classe === classe && a.matiere === matiere)?.heures || 0;
  const active = etat.anneesScolaires.find((a) => a.statut === 'active');
  /** Dates de saisie fixées par l'administration (décision 083), sinon les dates de la séquence. */
  const saisieDe = (n: number) => datesSaisie(active, n) ?? active?.sequences.find((s) => s.n === n) ?? null;
  const finSaisie = (n: number) => saisieDe(n)?.fin;
  /** Pourquoi la saisie de la séquence n est fermée aujourd'hui, ou null si elle est ouverte. */
  const saisieFermee = (n: number) => {
    const d = datesSaisie(active, n);
    if (!d) return null;
    if (aujourdhui() < d.debut) return `La saisie de la séquence ${n} ouvre le ${jourMoisAn(d.debut)}.`;
    if (aujourdhui() > d.fin) return `La saisie de la séquence ${n} s’est fermée le ${jourMoisAn(d.fin)} au soir : les élèves sans note ont reçu 0. Pour changer une note, voyez le secrétariat.`;
    return null;
  };
  return { cle, classes, matieres, releves, elevesDe, heures, finSaisie, saisieFermee };
}

/** Moyenne d'un relevé (moyenne des notes déjà tapées ; les cases vides ne comptent pas encore). */
function moyenneReleve(r: Releve, eleves: { id: number }[]) {
  const nums = eleves.flatMap((e, i) => r.evaluations.map((_, k) => lire(r.valeurs?.[`${k}:${e.id}`] ?? exemple(r, k, i)))).filter((n): n is number => n !== null && !Number.isNaN(n));
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
}

const ETATS: Record<StatutReleve, { label: string; tone: PillTone; ordre: number }> = {
  correction: { label: 'À corriger', tone: 'stylo', ordre: 0 },
  brouillon: { label: 'Brouillon', tone: 'encre', ordre: 1 },
  non_commencee: { label: 'À saisir', tone: 'neutre', ordre: 2 },
  soumise: { label: 'Soumise', tone: 'feutre', ordre: 3 },
  validee: { label: 'Validée', tone: 'valide', ordre: 4 },
};
const derniere = (r: Releve, action: EtapeValidation['action']) => [...r.historique].reverse().find((h) => h.action === action);

/* ===============================================================
 * Page « Mes notes »
 * ============================================================= */
function MesNotesDemo() {
  const { profil } = useEnseignant();
  const { releves, elevesDe, finSaisie } = useMesReleves();
  const [params, setParams] = useSearchParams();
  const [seq, setSeq] = useState(SEQUENCE_COURANTE);
  const ouvert = releves.find((r) => r.id === Number(params.get('releve')));
  const classe = params.get('classe');

  if (ouvert) return <FicheReleve key={ouvert.id} r={ouvert} onRetour={() => setParams(classe ? { classe } : {})} />;

  const lignes = releves.filter((r) => r.sequence === seq && (!classe || r.classe === classe)).sort((a, b) => ETATS[a.statut].ordre - ETATS[b.statut].ordre || a.classe.localeCompare(b.classe));
  const compte = (s: StatutReleve) => lignes.filter((r) => r.statut === s).length;
  const chiffres = [
    { label: 'À corriger', valeur: String(compte('correction')), ton: compte('correction') ? 'text-stylo' : 'text-encre' },
    { label: 'En saisie', valeur: String(compte('brouillon') + compte('non_commencee')), ton: 'text-encre' },
    { label: 'En attente de validation', valeur: String(compte('soumise')), ton: 'text-encre' },
    { label: 'Validés', valeur: `${compte('validee')} / ${lignes.length}`, ton: 'text-valide' },
  ];
  const fin = finSaisie(seq);

  return (
    <>
      <Titre titre={t('Mes notes')} texte={t('{civilite} {nom} {prenom} · 1er trimestre{v4}', { civilite: profil.civilite, nom: profil.nom, prenom: profil.prenom, v4: fin && seq === SEQUENCE_COURANTE ? t(' · fin de saisie le {date}', { date: jourMois(fin) }) : '' })} />
      <div role="tablist" aria-label={t('Séquence')} className="mb-5 flex flex-wrap gap-2">
        {SEQUENCES.map((s) => (
          <button
            key={s.n}
            role="tab"
            aria-selected={seq === s.n}
            disabled={s.future}
            onClick={() => setSeq(s.n)}
            className={cn(
              'min-h-10 cursor-pointer rounded-xl px-3.5 text-sm font-semibold ring-1 ring-inset transition-colors disabled:cursor-not-allowed',
              seq === s.n ? 'bg-brand-700 text-white ring-brand-700' : s.future ? 'bg-white/60 text-encre-pale ring-papier-ligne' : 'bg-white text-encre ring-papier-ligne hover:bg-papier',
            )}
          >
            {t(s.label)}
          </button>
        ))}
      </div>

      <dl className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {chiffres.map((c) => (
          <div key={c.label} className="rounded-2xl bg-white px-4 py-3 shadow-feuille">
            <dt className="text-[13px] text-encre-doux">{t(c.label)}</dt>
            <dd className={cn('mt-0.5 font-display text-xl font-bold chiffres', c.ton)}>{t(c.valeur)}</dd>
          </div>
        ))}
      </dl>

      {classe && (
        <p className="mb-3 flex items-center gap-2 text-sm text-encre-doux">
          {t('Classe :')}
          <span className="inline-flex items-center gap-1 rounded-full bg-brand-50 py-1 pl-3 pr-1 font-semibold text-brand-800">
            {t(classe)}
            <button onClick={() => setParams({})} className="grid size-6 cursor-pointer place-items-center rounded-full hover:bg-brand-100" aria-label={t('Voir toutes les classes')}>
              <X className="size-3.5" aria-hidden />
            </button>
          </span>
        </p>
      )}

      <section className="overflow-hidden rounded-[22px] bg-white shadow-feuille" aria-label={t('Relevés de la séquence {seq}', { seq })}>
        {lignes.length === 0 && <p className="p-6 text-encre-doux">{t('Aucun relevé pour cette séquence.')}</p>}
        <ul className="divide-y divide-papier-ligne/70">
          {lignes.map((r) => {
            const e = ETATS[r.statut];
            const corr = derniere(r, 'Correction demandée');
            const moy = r.statut === 'validee' ? moyenneReleve(r, elevesDe(r.classe)) : null;
            const info =
              r.statut === 'correction' ? (
                <span className="text-stylo-700">« {corr?.commentaire} » <span className="text-encre-doux">— {corr?.par}, {jourMois(corr?.quand)}</span></span>
              ) : r.statut === 'brouillon' ? (
                <span className="flex items-center gap-2.5">
                  <span className="h-1.5 w-24 shrink-0 overflow-hidden rounded-full bg-papier-2" aria-hidden><span className="block h-full bg-brand-700" style={{ width: `${(r.notes / Math.max(1, r.attendu)) * 100}%` }} /></span>
                  <span>{r.notes} / {r.attendu} {t('notes')}{r.statut === 'brouillon' && r.envoyees?.length ? t(' · {length} envoyées', { length: r.envoyees.length }) : ''} · {r.evaluations.join(', ')}</span>
                </span>
              ) : r.statut === 'non_commencee' ? (
                <span>{t('Aucune note saisie')}{fin && seq === SEQUENCE_COURANTE ? t(' · à rendre avant le {v1}', { v1: jourMois(fin) }) : ''}</span>
              ) : r.statut === 'soumise' ? (
                <span>{t('Soumise le')} {jourMois(r.historique.at(-1)?.quand)} {t('· en attente de l’administration')}</span>
              ) : (
                <span>{t('Validée le')} {jourMois(derniere(r, 'Validation')?.quand)}{moy !== null ? t(' · moyenne {v1}', { v1: note(moy) }) : ''} {t('· visible par les parents')}</span>
              );
            const action = r.statut === 'correction' ? 'Corriger' : r.statut === 'brouillon' ? 'Continuer' : r.statut === 'non_commencee' ? 'Saisir' : 'Voir';
            return (
              <li key={r.id} className="grid gap-x-5 gap-y-2 px-4 py-4 sm:px-6 md:grid-cols-[minmax(150px,1fr)_110px_minmax(0,2.2fr)_auto] md:items-center">
                <div className="flex items-start justify-between gap-3 md:block">
                  <div className="min-w-0">
                    <p className="font-semibold">{t(r.matiere)}</p>
                    <p className="text-[13px] text-encre-doux">{t(r.classe)} {t('· séquence')} {r.sequence}</p>
                  </div>
                  <span className="md:hidden"><Pill tone={e.tone}>{t(e.label)}</Pill></span>
                </div>
                <span className="hidden md:block"><Pill tone={e.tone}>{t(e.label)}</Pill></span>
                <div className="min-w-0 text-[13.5px] leading-snug text-encre-doux">{info}</div>
                <button
                  onClick={() => setParams({ ...(classe ? { classe } : {}), releve: String(r.id) })}
                  className={cn(
                    'inline-flex min-h-10 cursor-pointer items-center justify-center rounded-xl px-4 text-sm font-semibold',
                    action === 'Voir' ? 'bg-white text-encre ring-1 ring-inset ring-papier-ligne hover:bg-papier' : 'bg-brand-700 text-white hover:bg-brand-800',
                  )}
                  aria-label={t('{action} : {matiere}, {classe}, séquence {sequence}', { action, matiere: r.matiere, classe: r.classe, sequence: r.sequence })}
                >
                  {t(action)}
                </button>
              </li>
            );
          })}
        </ul>
      </section>
      <p className="mt-4 text-[13px] leading-relaxed text-encre-doux">{t('Une fois soumises, les notes sont verrouillées. L’administration les valide ou vous les renvoie avec un commentaire ; les parents ne les voient qu’après validation.')}</p>
    </>
  );
}

/* ===============================================================
 * Fiche d'un relevé : saisie, soumission, correction, consultation
 * ============================================================= */
function FicheReleve({ r, onRetour }: { r: Releve; onRetour: () => void }) {
  const toast = useToast();
  const { modifier } = useSecretariat();
  const { cle, elevesDe, saisieFermee } = useMesReleves();
  const eleves = useMemo(() => elevesDe(r.classe), [elevesDe, r.classe]);
  // Une seule évaluation par séquence (décision 083) ; d'anciennes données peuvent en avoir deux.
  const evals = r.evaluations.length ? r.evaluations : ['Composition'];
  const [k, setK] = useState(0);
  const [valeurs, setValeurs] = useState<Record<string, string>>(() => {
    const v: Record<string, string> = {};
    eleves.forEach((e, i) => evals.forEach((_, kk) => (v[`${kk}:${e.id}`] = r.valeurs?.[`${kk}:${e.id}`] ?? exemple(r, kk, i))));
    return v;
  });
  const [explication, setExplication] = useState('');
  const refs = useRef<(HTMLInputElement | null)[]>([]);

  // Un relevé renvoyé (« correction ») reste corrigeable, même après la date de fin.
  const fermee = r.statut === 'correction' ? null : saisieFermee(r.sequence);
  const modifiable = !fermee && (r.statut === 'non_commencee' || r.statut === 'brouillon' || r.statut === 'correction');
  const corr = r.statut === 'correction' ? derniere(r, 'Correction demandée') : undefined;
  const val = (kk: number, id: number) => valeurs[`${kk}:${id}`] ?? '';
  const vals = eleves.map((e) => val(k, e.id));
  const nums = vals.filter((v) => !erreurNote(v)).map(lire).filter((n): n is number => n !== null);
  const moy = nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : null;
  const complets = eleves.filter((e) => evals.every((_, kk) => val(kk, e.id) && !erreurNote(val(kk, e.id)))).length;
  const manquantes = eleves.reduce((s, e) => s + evals.filter((_, kk) => !val(kk, e.id)).length, 0);
  const invalides = eleves.reduce((s, e) => s + evals.filter((_, kk) => erreurNote(val(kk, e.id))).length, 0);
  const element = `${r.matiere}, ${r.classe}, séquence ${r.sequence}`;
  // Notes déjà envoyées : bloquées, sauf relevé renvoyé « à corriger » par le secrétariat (décision 083).
  const envoyees = r.statut === 'correction' ? [] : (r.envoyees ?? []);
  const verrou = (kk: number, id: number) => envoyees.includes(`${kk}:${id}`);
  const total = eleves.length * evals.length;
  const remplies = eleves.flatMap((e) => evals.map((_, kk) => `${kk}:${e.id}`)).filter((c) => (valeurs[c] ?? '').trim() && !erreurNote(valeurs[c] ?? ''));
  const nouvelles = remplies.filter((c) => !envoyees.includes(c)).length;
  /** Entrée / flèches : va à la prochaine case libre, en sautant les notes envoyées (bloquées). */
  const allerA = (depuis: number, pas: 1 | -1) => {
    for (let j = depuis + pas; j >= 0 && j < refs.current.length; j += pas) {
      const champ = refs.current[j];
      if (champ && !champ.disabled) { champ.focus(); champ.select(); return; }
    }
  };

  const enregistrer = () => {
    modifier('releves', r.id, { valeurs, evaluations: evals, notes: complets, statut: r.statut === 'non_commencee' ? 'brouillon' : r.statut }, { operation: 'Brouillon de notes', module: 'Notes', element, apres: `${complets}/${eleves.length} élèves notés` });
    toast(t('Brouillon enregistré. Personne d’autre ne le voit.'));
  };
  /** Envoie les notes tapées, même s'il en manque : elles partent chez la secrétaire et sont bloquées. */
  const envoyer = () => {
    const complet = manquantes === 0;
    const corrige = r.statut === 'correction';
    const action: EtapeValidation['action'] = !complet ? 'Envoi partiel' : corrige ? 'Nouvelle soumission' : 'Soumission';
    const commentaire = explication.trim() || (!complet ? `${remplies.length}/${total} notes envoyées` : '');
    const etape: EtapeValidation = { quand: isoMinute(new Date()), action, par: cle, ...(commentaire ? { commentaire } : {}) };
    modifier('releves', r.id, { valeurs, evaluations: evals, notes: complets, envoyees: remplies, statut: complet ? 'soumise' : 'brouillon', historique: [...r.historique, etape] }, { operation: action, module: 'Notes', element, apres: `${remplies.length}/${total} notes envoyées` });
    toast(complet ? (corrige ? t('Corrections envoyées à l’administration.') : t('Notes de {matiere}, {classe} soumises à l’administration.', { matiere: r.matiere, classe: r.classe })) : t('{nouvelles} note(s) envoyée(s). Il manque encore {manquantes} note(s) : ajoutez-les avant la fin de la saisie.', { nouvelles, manquantes }));
    onRetour();
  };

  return (
    <>
      <button onClick={onRetour} className="mb-4 inline-flex min-h-10 cursor-pointer items-center gap-1.5 rounded-lg pr-2 text-sm font-semibold text-brand-700 hover:underline">
        <ArrowLeft className="size-4" aria-hidden /> {t('Mes notes')}
      </button>
      <Titre titre={t(r.matiere)} texte={t('{classe} · séquence {sequence} · {length} élèves', { classe: r.classe, sequence: r.sequence, length: eleves.length })} action={<Pill tone={ETATS[r.statut].tone}>{t(ETATS[r.statut].label)}</Pill>} />

      {corr && (
        <div className="mb-5 flex gap-3 rounded-2xl bg-stylo-50 p-4 text-[14.5px] text-stylo-700" role="note">
          <AlertCircle className="mt-0.5 size-5 shrink-0" aria-hidden />
          <div>
            <p className="font-semibold">{t('Correction demandée par')} {t(corr.par)}{t(', le')} {jourMois(corr.quand)}</p>
            <p className="mt-0.5">« {corr.commentaire} »</p>
          </div>
        </div>
      )}
      {!modifiable && (
        <p className="mb-5 flex gap-2 rounded-2xl bg-papier-2 p-4 text-sm text-encre-doux">
          <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
          {fermee ?? (r.statut === 'soumise' ? t('Notes soumises : elles sont verrouillées pendant que l’administration les vérifie.') : t('Notes validées et visibles par les parents. Pour changer une note, l’administration doit rouvrir le relevé.'))}
        </p>
      )}

      <div className="grid gap-6 xl:grid-cols-[1fr_300px]">
        <section className="overflow-hidden rounded-[22px] bg-white shadow-feuille">
          <div className="flex flex-wrap items-center gap-3 p-5">
            {evals.length > 1 ? <Segmented label={t('Évaluation')} value={String(k)} onChange={(v) => setK(Number(v))} options={evals.map((e, i) => ({ value: String(i), label: e }))} /> : <p className="font-semibold">{t(evals[0])}</p>}
            <span className="text-[13px] text-encre-doux">{t('Une seule évaluation par séquence')}</span>
          </div>
          <ul className="seyes-clair border-t border-papier-ligne/70">
            {eleves.map((e, i) => {
              const v = val(k, e.id);
              const bloquee = verrou(k, e.id);
              const err = erreurNote(v);
              const n = lire(v);
              return (
                <li key={e.id} className="grid grid-cols-[2rem_1fr_6.5rem] items-center gap-3 border-b border-papier-ligne/50 py-2 pl-3 pr-4 sm:grid-cols-[2.25rem_1fr_7rem_6rem] sm:pl-5">
                  <span className="text-right text-xs font-semibold text-encre-pale chiffres">{i + 1}</span>
                  <label htmlFor={`n-${e.id}`} className="min-w-0 cursor-pointer truncate pl-5 text-[15px] font-medium sm:pl-6">{t(e.nom)} <span className="text-encre-doux">{t(e.prenom)}</span></label>
                  <div>
                    <input
                      ref={(el) => { refs.current[i] = el; }}
                      id={`n-${e.id}`}
                      inputMode="decimal"
                      autoComplete="off"
                      disabled={!modifiable || bloquee}
                      title={bloquee ? t('Note envoyée : pour la changer, voyez le secrétariat.') : undefined}
                      value={v}
                      onChange={(ev) => setValeurs({ ...valeurs, [`${k}:${e.id}`]: ev.target.value })}
                      onKeyDown={(ev) => {
                        const pas = ev.key === 'Enter' || ev.key === 'ArrowDown' ? 1 : ev.key === 'ArrowUp' ? -1 : 0;
                        if (pas) { ev.preventDefault(); allerA(i, pas); }
                      }}
                      aria-invalid={!!err}
                      aria-describedby={err ? `err-${e.id}` : bloquee ? `env-${e.id}` : undefined}
                      placeholder="—"
                      className={cn('h-11 w-full rounded-lg border bg-white text-center font-display text-[17px] font-bold chiffres focus:outline-none focus:ring-4 disabled:bg-papier disabled:text-encre-doux', err ? 'border-stylo text-stylo focus:ring-stylo/15' : n !== null && n < 10 ? 'border-papier-ligne text-stylo focus:border-brand-600 focus:ring-brand-600/[0.12]' : 'border-papier-ligne text-encre focus:border-brand-600 focus:ring-brand-600/[0.12]')}
                    />
                    {err && <p id={`err-${e.id}`} className="mt-0.5 text-center text-[11px] font-semibold text-stylo">{t(err)}</p>}
                    {/* Sur téléphone, la colonne « Envoyée » est cachée : on l'écrit sous la case. */}
                    {bloquee && <p id={`env-${e.id}`} className="mt-0.5 text-center text-[11px] text-encre-pale sm:sr-only">{t('Envoyée, non modifiable')}</p>}
                  </div>
                  {bloquee ? (
                    <span className="hidden items-center gap-1 text-[13px] text-encre-pale sm:flex"><Lock className="size-3.5" aria-hidden /> {t('Envoyée')}</span>
                  ) : (
                    <span className="hidden text-[13px] text-encre-doux sm:block">{n !== null && !err ? appreciation(n) : ''}</span>
                  )}
                </li>
              );
            })}
          </ul>
          {modifiable && (
            <p className="px-5 py-3 text-[13px] text-encre-doux">
              {t('Une note est toujours un nombre, 0 compris. Élève absent : laissez sa case vide, il composera plus tard. Plusieurs devoirs : faites le calcul et tapez une seule note. Vous pouvez envoyer une partie des notes maintenant et les autres plus tard ; une note envoyée est bloquée (cadenas). À la fin de la saisie, les élèves sans note reçoivent 0.')}
            </p>
          )}
        </section>

        <aside className="flex flex-col gap-4 xl:sticky xl:top-8 xl:self-start">
          <Bloc>
            <p className="text-[13px] font-medium text-encre-doux">{t('Moyenne ·')} {t(evals[k])}</p>
            <p className={cn('mt-1 font-display text-[40px] font-extrabold leading-none tracking-[-0.04em] chiffres', moy !== null && moy < 10 ? 'text-stylo' : 'text-encre')}>{moy !== null ? note(moy) : '—'}</p>
            <dl className="mt-4 flex flex-col gap-2 text-sm">
              <div className="flex justify-between"><dt className="text-encre-doux">{t('Élèves complets')}</dt><dd className="font-bold chiffres">{complets}/{eleves.length}</dd></div>
              <div className="flex justify-between"><dt className="text-encre-doux">{t('Sous la moyenne')}</dt><dd className="font-bold text-stylo chiffres">{nums.filter((x) => x < 10).length}</dd></div>
              <div className="flex justify-between"><dt className="text-encre-doux">{t('Sans note')}</dt><dd className="font-bold chiffres">{vals.filter((x) => !x.trim()).length}</dd></div>
              <div className="flex justify-between"><dt className="text-encre-doux">{t('Envoyées')}</dt><dd className="font-bold chiffres">{(r.envoyees ?? []).length}/{total}</dd></div>
            </dl>
          </Bloc>
          {modifiable && (
            <>
              {(manquantes > 0 || invalides > 0) && <p className="flex gap-2 rounded-xl bg-feutre-50 p-3.5 text-[13px]"><AlertCircle className="mt-0.5 size-4 shrink-0 text-feutre-700" aria-hidden />{invalides ? t('{invalides} note(s) à corriger. ', { invalides }) : ''}{manquantes ? t('{manquantes} note(s) manquante(s) : vous pouvez déjà envoyer les autres.', { manquantes }) : ''}</p>}
              {r.statut === 'correction' && (
                <div>
                  <label htmlFor="explication" className="field-label">{t('Ce que vous avez corrigé (facultatif)')}</label>
                  <textarea id="explication" rows={2} value={explication} onChange={(e) => setExplication(e.target.value)} className="field-input py-2.5" placeholder={t('Ex. Lignes 2 et 3 remises dans l’ordre.')} />
                </div>
              )}
              <Button variant="secondary" icon={Save} onClick={enregistrer}>{t('Enregistrer le brouillon')}</Button>
              <Button size="lg" icon={Send} disabled={invalides > 0 || (nouvelles === 0 && r.statut !== 'correction')} onClick={envoyer}>{r.statut === 'correction' ? t('Renvoyer à l’administration') : manquantes > 0 ? t('Envoyer les notes saisies') : t('Envoyer et soumettre')}</Button>
            </>
          )}
          {r.historique.length > 0 && (
            <Bloc titre={t('Historique')} icone={History}>
              <ol className="flex flex-col gap-3">
                {r.historique.map((h, i) => (
                  <li key={i} className="flex gap-3 text-[13.5px]">
                    <span className={cn('mt-1.5 size-2 shrink-0 rounded-full', h.action === 'Validation' ? 'bg-valide' : h.action === 'Correction demandée' ? 'bg-stylo' : 'bg-brand-600')} aria-hidden />
                    <div>
                      <p><b>{t(h.action)}</b> · {jourMois(h.quand)} {t('à')} {h.quand.slice(11, 16)}</p>
                      <p className="text-encre-doux">{t(h.par)}{h.commentaire ? ` : « ${h.commentaire} »` : ''}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </Bloc>
          )}
        </aside>
      </div>

    </>
  );
}

/* ===============================================================
 * Page « Mes classes » : matières, coefficients, heures, élèves
 * ============================================================= */
export function MesClasses() {
  const { titulaire } = useEnseignant();
  const { classes, matieres, releves, elevesDe, heures } = useMesReleves();
  const total = matieres.reduce((s, m) => s + heures(m.classe, m.nom), 0);
  return (
    <>
      <Titre titre={t('Mes classes')} texte={t('{length} classe{v2} · {v3} h de cours par semaine', { length: classes.length, v2: classes.length > 1 ? 's' : '', v3: total.toLocaleString('fr-FR') })} />
      <div className="grid gap-5 lg:grid-cols-2">
        {classes.map((c) => {
          const eleves = elevesDe(c);
          const aCorriger = releves.filter((r) => r.classe === c && r.statut === 'correction').length;
          return (
            <article key={c} className={cn('flex flex-col rounded-[22px] bg-white p-5 shadow-feuille sm:p-6', c === titulaire && 'ring-2 ring-feutre')}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <h2 className="font-display text-2xl font-extrabold tracking-[-0.02em]">{t(c)}</h2>
                <p className="flex items-center gap-1.5 text-[13px] text-encre-doux">
                  {eleves.length} {t('élèves')}
                  {c === titulaire && <><span aria-hidden>·</span><Star className="size-3.5 text-feutre-700" aria-hidden />{t('classe principale')}</>}
                </p>
              </div>
              <table className="mt-3 w-full text-left text-[14.5px]">
                <caption className="sr-only">{t('Vos matières en')} {t(c)}</caption>
                <thead className="sr-only"><tr><th>{t('Matière')}</th><th>{t('Coefficient')}</th><th>{t('Heures par semaine')}</th><th>{t('Moyenne de la séquence 1')}</th></tr></thead>
                <tbody className="divide-y divide-papier-ligne/70 border-y border-papier-ligne/70">
                  {matieres.filter((m) => m.classe === c).map((m) => {
                    const s1 = releves.find((r) => r.classe === c && r.matiere === m.nom && r.sequence === 1);
                    const moy = s1 && s1.statut === 'validee' ? moyenneReleve(s1, eleves) : null;
                    return (
                      <tr key={m.id}>
                        <th scope="row" className="py-2.5 pr-3 font-semibold">{t(m.nom)}</th>
                        <td className="whitespace-nowrap py-2.5 pr-3 text-encre-doux">{t('coef.')} {m.coef}</td>
                        <td className="whitespace-nowrap py-2.5 pr-3 text-encre-doux chiffres">{heures(c, m.nom).toLocaleString('fr-FR')} {t('h')}</td>
                        <td className="whitespace-nowrap py-2.5 text-right">{moy !== null ? <span className="inline-flex items-center gap-1.5"><span className="hidden text-[13px] text-encre-doux sm:inline">{t('séq. 1')}</span><Grade value={moy} size="sm" /></span> : <span className="text-encre-pale">—</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {aCorriger > 0 && <p className="mt-3 flex items-center gap-2 text-[13.5px] font-semibold text-stylo"><AlertCircle className="size-4" aria-hidden />{aCorriger} {t('relevé')}{aCorriger > 1 ? 's' : ''} {t('à corriger')}</p>}
              <div className="mt-4 flex flex-wrap gap-2">
                <Link to={`/enseignant/eleves?classe=${encodeURIComponent(c)}`} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-encre ring-1 ring-inset ring-papier-ligne hover:bg-papier"><Users2 className="size-4" aria-hidden />{t('Liste des élèves')}</Link>
                <Link to={`/enseignant/notes?classe=${encodeURIComponent(c)}`} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-encre ring-1 ring-inset ring-papier-ligne hover:bg-papier">{t('Mes notes')} <ArrowRight className="size-4" aria-hidden /></Link>
              </div>
            </article>
          );
        })}
      </div>
    </>
  );
}

/** Liste des élèves d'une classe (ouverte depuis « Mes classes »). */
export function ListeEleves() {
  const { classes, elevesDe } = useMesReleves();
  const [params, setParams] = useSearchParams();
  const demandee = params.get('classe') ?? '';
  const classe = classes.includes(demandee) ? demandee : classes[0];
  const [q, setQ] = useState('');
  const liste = classe ? elevesDe(classe).filter((e) => `${e.nom} ${e.prenom} ${e.matricule}`.toLowerCase().includes(q.toLowerCase())) : [];
  return (
    <>
      <Link to="/enseignant/classes" className="mb-4 inline-flex min-h-10 items-center gap-1.5 pr-2 text-sm font-semibold text-brand-700 hover:underline"><ArrowLeft className="size-4" aria-hidden /> {t('Mes classes')}</Link>
      <Titre titre={t('Liste des élèves')} texte={t('Les élèves de vos classes, par ordre alphabétique.')} />
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center">
        {classes.length > 0 && <Segmented label={t('Classe')} value={classe} onChange={(c) => setParams({ classe: c })} options={classes.map((c) => ({ value: c, label: c }))} />}
        <label className="relative block sm:ml-auto sm:w-72">
          <span className="sr-only">{t('Rechercher un élève')}</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Nom ou matricule')} className="field-input" />
        </label>
      </div>
      <Bloc>
        <p className="mb-3 text-sm text-encre-doux">{liste.length} {t('élève')}{liste.length > 1 ? 's' : ''} · {t(classe)}</p>
        <ol className="divide-y divide-papier-ligne/70">
          {liste.map((e, i) => (
            <li key={e.id} className="flex items-center gap-3.5 py-3">
              <span className="w-6 text-right text-xs font-semibold text-encre-pale chiffres">{i + 1}</span>
              <div className="min-w-0 flex-1"><p className="truncate font-semibold">{t(e.nom)} {t(e.prenom)}</p><p className="font-mono text-xs text-encre-pale">{t(e.matricule)}</p></div>
              <span className="hidden text-sm text-encre-doux sm:inline">{e.sexe === 'F' ? t('Fille') : t('Garçon')}</span>
            </li>
          ))}
        </ol>
      </Bloc>
    </>
  );
}

export function MesNotes() {
  return MODE_API ? <MesNotesServeur /> : <MesNotesDemo />;
}
