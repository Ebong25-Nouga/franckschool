/**
 * Lot 9e : espace parent branché sur le serveur.
 * Mes enfants, Informations scolaires, Emploi du temps, Présences (avec justification),
 * Notes et bulletins, Reçus. Chaque page lit seulement les enfants reliés au compte.
 */
import { CalendarCheck2, ChevronLeft, ChevronRight, Download, FileBadge2, Paperclip, Receipt } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Link } from 'react-router-dom';
import { Titre } from '@/components/espace';
import { Button, Modal, Pill, Segmented, useToast } from '@/components/kit';
import { api, ecole, ErreurApi, telechargerFichier } from '@/lib/api';
import { BoutonRecu, type DossierServeur, fcfa } from '@/lib/caisseServeur';
import { type BulletinDetail, virgule } from '@/lib/notesServeur';
import { AttenteServeur, useServeur } from '@/lib/serveur';
import { Champ, dateFr } from '../secretariat/commun';
import { t } from '@/lib/langue';

interface Enfant { id: number; nom: string; prenom: string; classe: string | null }
type StatutCours = 'present' | 'absent' | 'retard' | 'a_venir' | 'pas_d_appel';
interface Justification { id: number; libelle_motif: string; message: string | null; statut: 'en_attente' | 'acceptee' | 'refusee'; motif_refus: string | null; envoyee_le: string | null }
interface Absence {
  id: number; type: 'absence' | 'retard'; date_absence: string; heure_debut: string; heure_fin: string; duree_minutes: number;
  matiere: string | null; statut: 'non_justifiee' | 'en_attente' | 'justifiee'; justification: Justification | null;
}
interface Semaine {
  semaine: string;
  classe: { id: number; nom: string } | null;
  jours: { date: string; jour: string; cours: { heure_debut: string; heure_fin: string; matiere: string | null; statut: StatutCours; minutes_retard: number | null }[] }[];
  absences: Absence[];
  bilan: { minutes_absence: number; retards: number; non_justifiees: number } | null;
}

const message = (x: unknown, defaut: string) => (x instanceof ErreurApi ? x.premier : defaut);
const heures = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${String(m % 60).padStart(2, '0')}` : ''}`);
const lundiDe = (iso: string, decalage: number) => {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + decalage * 7);
  return d.toISOString().slice(0, 10);
};

function Carte({ titre, icone: Icone, children, action }: { titre?: string; icone?: typeof Receipt; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="min-w-0 rounded-[22px] bg-white p-5 shadow-feuille sm:p-6">
      {(titre || action) && <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h2 className="flex items-center gap-2 font-display text-lg font-bold">{Icone && <Icone className="size-5 text-brand-700" aria-hidden />}{titre}</h2>{action}</div>}
      {children}
    </section>
  );
}
const Vide = ({ children }: { children: ReactNode }) => <p className="rounded-[22px] bg-white p-6 text-sm text-encre-doux shadow-feuille">{children}</p>;
const AUCUN_ENFANT = 'Aucun enfant n’est relié à votre compte. Adressez-vous au secrétariat de l’école.';

/** Les enfants du compte, et le choix de l'enfant affiché (bouton seulement s'il y en a plusieurs). */
function AvecEnfant({ titre, texte, children }: { titre: string; texte: (e: Enfant) => string; children: (e: Enfant) => ReactNode }) {
  const lecture = useServeur<Enfant[]>(ecole('/parent/eleves'));
  const [choisi, setChoisi] = useState<number | null>(null);
  const enfants = lecture.donnees ?? [];
  const enfant = enfants.find((e) => e.id === choisi) ?? enfants[0];
  return (
    <>
      <Titre titre={t(titre)} texte={enfant ? texte(enfant) : undefined} action={enfants.length > 1 && enfant ? <Segmented label={t('Enfant')} value={String(enfant.id)} onChange={(v) => setChoisi(Number(v))} options={enfants.map((e) => ({ value: String(e.id), label: e.prenom }))} /> : undefined} />
      <AttenteServeur {...lecture}>{() => (enfant ? <div key={enfant.id}>{children(enfant)}</div> : <Vide>{t(AUCUN_ENFANT)}</Vide>)}</AttenteServeur>
    </>
  );
}

/* ---------------- Mes enfants ---------------- */

export function MesEnfantsServeur() {
  const lecture = useServeur<Enfant[]>(ecole('/parent/eleves'));
  return (
    <>
      <Titre titre={t('Mes enfants')} texte={t('Les enfants reliés à votre compte par le secrétariat de l’école.')} />
      <AttenteServeur {...lecture}>{(enfants) => enfants.length === 0 ? <Vide>{t(AUCUN_ENFANT)}</Vide> : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {enfants.map((e) => (
            <li key={e.id} className="rounded-[22px] bg-white p-5 shadow-feuille">
              <p className="font-display text-lg font-bold">{t(e.prenom)} {t(e.nom)}</p>
              <p className="text-sm text-encre-doux">{e.classe ? t('Classe : {classe}', { classe: e.classe }) : t('Pas encore inscrit cette année')}</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {[['/parent/presences', 'Présences'], ['/parent/notes', 'Notes et bulletins'], ['/parent/paiements', 'Paiements']].map(([to, l]) => (
                  <Link key={to} to={to} className="inline-flex min-h-10 items-center rounded-[10px] bg-papier px-3 text-sm font-semibold hover:bg-papier-2">{t(l)}</Link>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}</AttenteServeur>
    </>
  );
}

/* ---------------- Semaine (emploi du temps et présences) ---------------- */

const STATUTS: Record<StatutCours, { label: string; ton: 'valide' | 'stylo' | 'feutre' | 'neutre' }> = {
  present: { label: 'Présent', ton: 'valide' }, absent: { label: 'Absent', ton: 'stylo' }, retard: { label: 'En retard', ton: 'feutre' },
  a_venir: { label: 'À venir', ton: 'neutre' }, pas_d_appel: { label: 'Appel non fait', ton: 'neutre' },
};

function useSemaine(eleveId: number) {
  const [semaine, setSemaine] = useState('');
  const lecture = useServeur<Semaine>(ecole(`/parent/eleves/${eleveId}/presences${semaine ? `?semaine=${semaine}` : ''}`), { sansEnveloppe: true });
  const lundi = lecture.donnees?.semaine;
  const navigation = lundi && (
    <div className="flex items-center gap-2">
      <Button size="sm" variant="secondary" icon={ChevronLeft} aria-label={t('Semaine précédente')} onClick={() => setSemaine(lundiDe(lundi, -1))} />
      <span className="text-sm font-semibold">{t('Semaine du')} {dateFr(lundi)}</span>
      <Button size="sm" variant="secondary" icon={ChevronRight} aria-label={t('Semaine suivante')} onClick={() => setSemaine(lundiDe(lundi, 1))} />
    </div>
  );
  return { lecture, navigation };
}

function GrilleSemaine({ s, avecAppel }: { s: Semaine; avecAppel: boolean }) {
  const jours = s.jours.filter((j) => j.cours.length > 0);
  if (jours.length === 0) return <p className="text-sm text-encre-doux">{t('Aucun cours prévu cette semaine.')}</p>;
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {jours.map((j) => (
        <div key={j.date} className="rounded-2xl border border-papier-ligne p-4">
          <p className="font-semibold capitalize">{t(j.jour)} <span className="font-normal text-encre-doux">{dateFr(j.date)}</span></p>
          <ul className="mt-2 divide-y divide-papier-ligne/70">
            {j.cours.map((c) => (
              <li key={`${c.heure_debut}-${c.matiere ?? ""}`} className="flex items-center gap-3 py-2 text-sm">
                <span className="w-24 shrink-0 chiffres text-encre-doux">{c.heure_debut.slice(0, 5)}–{c.heure_fin.slice(0, 5)}</span>
                <span className="min-w-0 flex-1 font-medium">{c.matiere ?? '—'}</span>
                {avecAppel && <Pill tone={STATUTS[c.statut].ton}>{t(STATUTS[c.statut].label)}{c.statut === 'retard' && c.minutes_retard ? t(' ({minutes_retard} min)', { minutes_retard: c.minutes_retard }) : ''}</Pill>}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

export function EmploiDuTempsServeur() {
  return <AvecEnfant titre={t('Emploi du temps')} texte={(e) => `Les cours de ${e.prenom}${e.classe ? ` en ${e.classe}` : ''}, semaine par semaine.`}>{(e) => <EmploiDuTemps eleveId={e.id} />}</AvecEnfant>;
}
function EmploiDuTemps({ eleveId }: { eleveId: number }) {
  const { lecture, navigation } = useSemaine(eleveId);
  return <Carte titre={t('Cours de la semaine')} action={navigation}><AttenteServeur {...lecture}>{(s) => (s.classe ? <GrilleSemaine s={s} avecAppel={false} /> : <p className="text-sm text-encre-doux">{t('Pas encore inscrit cette année.')}</p>)}</AttenteServeur></Carte>;
}

export function PresencesServeur() {
  return <AvecEnfant titre={t('Présences et absences')} texte={(e) => `Chaque cours de ${e.prenom} : présent, absent ou en retard. Justifiez une absence en deux minutes.`}>{(e) => <Presences enfant={e} />}</AvecEnfant>;
}
function Presences({ enfant }: { enfant: Enfant }) {
  const { lecture, navigation } = useSemaine(enfant.id);
  const [justifier, setJustifier] = useState<Absence | null>(null);
  return (
    <AttenteServeur {...lecture}>{(s) => !s.classe || !s.bilan ? <Vide>{t('Pas encore inscrit cette année.')}</Vide> : (
      <div className="space-y-6">
        <dl className="grid grid-cols-3 gap-3">
          {[['Absences', heures(s.bilan.minutes_absence)], ['Retards', String(s.bilan.retards)], ['À justifier', String(s.bilan.non_justifiees)]].map(([l, v]) => (
            <div key={l} className="rounded-2xl bg-white px-4 py-3 shadow-feuille"><dt className="text-xs text-encre-doux">{t(l)}</dt><dd className="font-display text-xl font-bold chiffres">{t(v)}</dd></div>
          ))}
        </dl>
        <Carte titre={t('La semaine')} icone={CalendarCheck2} action={navigation}><GrilleSemaine s={s} avecAppel /></Carte>
        <Carte titre={t('Absences et retards de l’année')}>
          {s.absences.length === 0 ? <p className="text-sm text-encre-doux">{t('Aucune absence ni aucun retard.')}</p> : (
            <ul className="divide-y divide-papier-ligne/70">
              {[...s.absences].reverse().map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{a.type === 'absence' ? t('Absence') : t('Retard')} · {dateFr(a.date_absence)} · {a.heure_debut.slice(0, 5)}–{a.heure_fin.slice(0, 5)}</p>
                    <p className="text-[13px] text-encre-doux">{a.matiere ?? t('Cours')} · {heures(a.duree_minutes)}{a.justification ? ` · ${a.justification.libelle_motif}` : ''}{a.justification?.statut === 'refusee' && a.justification.motif_refus ? t(' · refusée : {motif_refus}', { motif_refus: a.justification.motif_refus }) : ''}</p>
                  </div>
                  {a.statut === 'justifiee' && <Pill tone="valide">{t('Justifiée')}</Pill>}
                  {a.statut === 'en_attente' && <Pill tone="feutre">{t('Justification envoyée')}</Pill>}
                  {a.statut === 'non_justifiee' && <Button size="sm" onClick={() => setJustifier(a)}>{a.justification?.statut === 'refusee' ? t('Justifier à nouveau') : t('Justifier')}</Button>}
                </li>
              ))}
            </ul>
          )}
        </Carte>
        {justifier && <Justifier absence={justifier} prenom={enfant.prenom} onClose={() => setJustifier(null)} onEnvoye={() => { setJustifier(null); lecture.recharger(); }} />}
      </div>
    )}</AttenteServeur>
  );
}

const MOTIFS = [['maladie', 'Maladie'], ['rendez_vous_medical', 'Rendez-vous médical'], ['raison_familiale', 'Raison familiale'], ['transport', 'Problème de transport'], ['autre', 'Autre']] as const;
const TAILLE_MAX = 5 * 1024 * 1024;

function Justifier({ absence, prenom, onClose, onEnvoye }: { absence: Absence; prenom: string; onClose: () => void; onEnvoye: () => void }) {
  const toast = useToast();
  const [motif, setMotif] = useState('');
  const [texte, setTexte] = useState('');
  const [fichier, setFichier] = useState<File | null>(null);
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const envoyer = async () => {
    if (!motif) return setErreur(t('Choisissez le motif.'));
    if (motif === 'autre' && !texte.trim()) return setErreur(t('Pour « Autre », expliquez en quelques mots.'));
    if (fichier && fichier.size > TAILLE_MAX) return setErreur(t('Le justificatif ne doit pas dépasser 5 Mo.'));
    const corps = new FormData();
    corps.append('motif', motif);
    if (texte.trim()) corps.append('message', texte.trim());
    if (fichier) corps.append('piece_jointe', fichier);
    setEnvoi(true);
    setErreur('');
    try {
      await api(ecole(`/absences/${absence.id}/justifications`), 'POST', corps);
      toast(t('Justification envoyée. Le secrétariat vous répond dans l’application.'));
      onEnvoye();
    } catch (x) {
      setErreur(message(x, 'Envoi impossible. Vérifiez la connexion internet.'));
    } finally {
      setEnvoi(false);
    }
  };
  return (
    <Modal title={t('Justifier l’{v1} de {prenom}', { v1: absence.type === 'absence' ? 'absence' : 'arrivée en retard', prenom })} lead={`${dateFr(absence.date_absence)} · ${absence.heure_debut.slice(0, 5)}–${absence.heure_fin.slice(0, 5)}${absence.matiere ? ` · ${absence.matiere}` : ''}`} onClose={() => !envoi && onClose()}
      footer={<><Button variant="secondary" disabled={envoi} onClick={onClose}>{t('Annuler')}</Button><Button disabled={envoi} onClick={envoyer}>{envoi ? t('Envoi…') : t('Envoyer')}</Button></>}>
      <div className="space-y-4">
        <fieldset>
          <legend className="mb-2 text-sm font-semibold">{t('Motif')}</legend>
          <div className="flex flex-wrap gap-2">
            {MOTIFS.map(([v, l]) => (
              <button key={v} type="button" aria-pressed={motif === v} onClick={() => setMotif(v)} className={`min-h-10 cursor-pointer rounded-xl px-3 text-sm font-semibold ring-1 ring-inset ${motif === v ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white ring-papier-ligne hover:ring-brand-300'}`}>{t(l)}</button>
            ))}
          </div>
        </fieldset>
        <Champ label={motif === 'autre' ? t('Explication') : t('Message (facultatif)')}><textarea value={texte} maxLength={1000} rows={3} onChange={(e) => setTexte(e.target.value)} className="w-full rounded-[10px] bg-white px-3 py-2 text-sm ring-1 ring-inset ring-papier-ligne focus:outline-none focus:ring-2 focus:ring-brand-500" /></Champ>
        <label className="inline-flex min-h-10 max-w-full cursor-pointer items-center gap-2 rounded-[10px] bg-white px-3.5 text-sm font-semibold ring-1 ring-inset ring-papier-ligne hover:ring-brand-300 focus-within:ring-2 focus-within:ring-brand-500">
          <Paperclip className="size-4 shrink-0" aria-hidden /><span className="truncate">{fichier ? t(fichier.name) : t('Joindre un justificatif (facultatif)')}</span>
          <input type="file" accept="image/jpeg,image/png,application/pdf" className="sr-only" onChange={(e) => setFichier(e.target.files?.[0] ?? null)} />
        </label>
        <p className="text-xs text-encre-doux">{t('Photo ou PDF, 5 Mo au plus. Exemple : la photo du certificat médical.')}</p>
        {erreur && <p role="alert" className="text-sm font-semibold text-stylo">{t(erreur)}</p>}
      </div>
    </Modal>
  );
}

/* ---------------- Informations scolaires ---------------- */

export function InformationsServeur() {
  return <AvecEnfant titre={t('Informations scolaires')} texte={(e) => `La classe de ${e.prenom} et ses matières.`}>{(e) => <Informations enfant={e} />}</AvecEnfant>;
}
function Informations({ enfant }: { enfant: Enfant }) {
  const lecture = useServeur<Semaine>(ecole(`/parent/eleves/${enfant.id}/presences`), { sansEnveloppe: true });
  return (
    <AttenteServeur {...lecture}>{(s) => {
      const matieres = [...new Set(s.jours.flatMap((j) => j.cours.map((c) => c.matiere)).filter((m): m is string => !!m))].sort();
      return (
        <div className="grid gap-6 lg:grid-cols-[1fr_1.4fr]">
          <Carte titre={s.classe?.nom ?? t('Pas encore inscrit')}>
            <p className="text-sm text-encre-doux">{s.classe ? t('{prenom} {nom} est inscrit en {nom3} cette année.', { prenom: enfant.prenom, nom: enfant.nom, nom3: s.classe.nom }) : t('L’inscription de cette année n’est pas encore faite.')}</p>
            <Link to="/parent/emploi-du-temps" className="mt-4 inline-flex min-h-10 items-center rounded-[10px] bg-papier px-3 text-sm font-semibold hover:bg-papier-2">{t('Voir l’emploi du temps')}</Link>
          </Carte>
          <Carte titre={t('Matières de la classe')}>
            {matieres.length === 0 ? <p className="text-sm text-encre-doux">{t('L’emploi du temps n’est pas encore publié.')}</p> : (
              <ul className="flex flex-wrap gap-2">{matieres.map((m) => <li key={m} className="rounded-xl bg-papier px-3 py-1.5 text-sm font-medium">{t(m)}</li>)}</ul>
            )}
          </Carte>
        </div>
      );
    }}</AttenteServeur>
  );
}

/* ---------------- Notes et bulletins ---------------- */

export function NotesBulletinsServeur() {
  return <AvecEnfant titre={t('Notes et bulletins')} texte={(e) => `Les bulletins de ${e.prenom}, publiés par l’école à la fin de chaque trimestre.`}>{(e) => <Bulletins enfant={e} />}</AvecEnfant>;
}
function Bulletins({ enfant }: { enfant: Enfant }) {
  const lecture = useServeur<BulletinDetail[]>(ecole(`/parent/eleves/${enfant.id}/bulletins`));
  const [choisi, setChoisi] = useState<number | null>(null);
  return (
    <AttenteServeur {...lecture}>{(liste) => {
      if (liste.length === 0) return <Vide>{t('Aucun bulletin publié pour le moment. Vous serez prévenu dès que l’école publie celui du trimestre.')}</Vide>;
      const b = liste.find((x) => x.id === choisi) ?? liste[liste.length - 1];
      return (
        <div className="space-y-4">
          {liste.length > 1 && <Segmented label={t('Trimestre')} value={String(b.id)} onChange={(v) => setChoisi(Number(v))} options={liste.map((x) => ({ value: String(x.id), label: x.trimestre.libelle }))} />}
          <FicheBulletin b={b} eleveId={enfant.id} />
        </div>
      );
    }}</AttenteServeur>
  );
}

function FicheBulletin({ b, eleveId }: { b: BulletinDetail; eleveId: number }) {
  const toast = useToast();
  const [envoi, setEnvoi] = useState(false);
  const telecharger = async () => {
    setEnvoi(true);
    try {
      await telechargerFichier(ecole(`/parent/eleves/${eleveId}/bulletins/${b.id}/pdf`), `Bulletin ${b.eleve.prenom} ${b.trimestre.libelle}.pdf`, 'Le bulletin');
    } catch (x) {
      toast(message(x, 'Téléchargement impossible.'));
    } finally {
      setEnvoi(false);
    }
  };
  const chiffres: [string, string][] = [
    ['Moyenne', `${virgule(b.moyenne_generale)} / 20`], ['Rang', `${b.rang ?? '—'}${b.ex_aequo ? ' ex æquo' : ''} / ${b.effectif_classe}`],
    ['Moyenne de la classe', virgule(b.classe_chiffres.moyenne)], ['Meilleure moyenne', virgule(b.classe_chiffres.premier)],
  ];
  return (
    <Carte titre={`${b.trimestre.libelle} · ${b.classe.nom}`} icone={FileBadge2} action={<Button size="sm" icon={Download} disabled={envoi} onClick={telecharger}>{envoi ? t('Téléchargement…') : t('Bulletin PDF')}</Button>}>
      <dl className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {chiffres.map(([l, v]) => <div key={l} className="rounded-2xl bg-papier px-3 py-2"><dt className="text-xs text-encre-doux">{t(l)}</dt><dd className="font-display font-bold chiffres">{t(v)}</dd></div>)}
      </dl>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[420px] text-sm">
          <caption className="sr-only">{t('Moyennes par matière')}</caption>
          <thead><tr className="text-left text-encre-doux"><th className="py-2 pr-3 font-semibold">{t('Matière')}</th><th className="px-2 text-right font-semibold">{t('Coef.')}</th><th className="px-2 text-right font-semibold">{t('Moyenne')}</th><th className="px-2 text-right font-semibold">{t('Classe')}</th><th className="px-2 text-right font-semibold">{t('Rang')}</th></tr></thead>
          <tbody className="divide-y divide-papier-ligne">
            {b.lignes.map((l) => (
              <tr key={l.matiere}><td className="py-2 pr-3">{t(l.matiere)}{l.professeur && <span className="block text-xs text-encre-doux">{t(l.professeur)}</span>}</td><td className="px-2 text-right chiffres">{l.coefficient}</td><td className="px-2 text-right font-semibold chiffres">{virgule(l.moyenne)}</td><td className="px-2 text-right chiffres text-encre-doux">{virgule(l.moyenne_classe)}</td><td className="px-2 text-right chiffres">{l.rang ?? '—'}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      {b.annuel && <p className="mt-3 text-sm">{t('Moyenne de l’année :')} <strong className="chiffres">{virgule(b.annuel.moyenne)}</strong>{b.annuel.decision_libelle ? ` · ${b.annuel.decision_libelle}` : ''}</p>}
      {b.appreciation && <p className="mt-3 text-sm">{t('Appréciation :')} {t(b.appreciation)}</p>}
    </Carte>
  );
}

/* ---------------- Reçus ---------------- */

export function RecusServeur() {
  return <AvecEnfant titre={t('Reçus')} texte={(e) => `Les reçus des paiements de la scolarité de ${e.prenom}. Chaque reçu se télécharge en PDF.`}>{(e) => <Recus eleveId={e.id} />}</AvecEnfant>;
}
function Recus({ eleveId }: { eleveId: number }) {
  const lecture = useServeur<DossierServeur | null>(ecole(`/parent/eleves/${eleveId}/scolarite`));
  return (
    <AttenteServeur {...lecture}>{(d) => {
      const recus = (d?.paiements ?? []).filter((p) => p.recu);
      if (recus.length === 0) return <Vide>{t('Aucun reçu pour le moment. Un reçu apparaît ici après chaque paiement.')}</Vide>;
      return (
        <Carte titre={t('{length} reçu{v2}', { length: recus.length, v2: recus.length > 1 ? 's' : '' })} icone={Receipt}>
          <ul className="divide-y divide-papier-ligne/70">
            {[...recus].reverse().map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                <div className="min-w-0 flex-1"><p className="font-semibold">{t('Reçu n°')} {t(p.recu!.numero)}</p><p className="text-[13px] text-encre-doux">{dateFr(p.date.slice(0, 10))} · {t(p.mode)}</p></div>
                <span className="font-display font-bold chiffres">{fcfa(p.montant)}</span>
                <BoutonRecu chemin={ecole(`/parent/eleves/${eleveId}/recus/${p.recu!.id}/pdf`)} numero={p.recu!.numero} />
              </li>
            ))}
          </ul>
        </Carte>
      );
    }}</AttenteServeur>
  );
}

/* ---------------- Accueil (lot 9e-3) ---------------- */

const aujourdhuiIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Accueil parent : une carte par enfant (reste à payer, absences à justifier, cours du jour). */
export function AccueilParentServeur() {
  const lecture = useServeur<(Enfant & { absences_a_justifier?: number })[]>(ecole('/parent/eleves'));
  return (
    <>
      <Titre titre={t('Accueil')} texte={t('Ce qu’il faut savoir aujourd’hui pour chaque enfant.')} />
      <AttenteServeur {...lecture}>{(enfants) => enfants.length === 0 ? <Vide>{t(AUCUN_ENFANT)}</Vide> : (
        <div className="grid gap-5">{enfants.map((e) => <CarteEnfant key={e.id} enfant={e} absences={e.absences_a_justifier ?? 0} />)}</div>
      )}</AttenteServeur>
    </>
  );
}

function CarteEnfant({ enfant, absences }: { enfant: Enfant; absences: number }) {
  const scolarite = useServeur<DossierServeur | null>(ecole(`/parent/eleves/${enfant.id}/scolarite`));
  const semaine = useServeur<Semaine>(ecole(`/parent/eleves/${enfant.id}/presences`), { sansEnveloppe: true });
  const situation = scolarite.donnees?.situation;
  const cours = semaine.donnees?.jours.find((j) => j.date === aujourdhuiIso())?.cours ?? [];
  return (
    <Carte titre={`${enfant.prenom} ${enfant.nom}`} action={<span className="text-sm text-encre-doux">{enfant.classe ?? t('Pas encore inscrit cette année')}</span>}>
      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-2xl bg-papier p-4">
          <p className="text-[13px] text-encre-doux">{t('Reste à payer')}</p>
          {scolarite.erreur ? <p className="text-sm text-stylo">{t(scolarite.erreur)}</p> : (
            <>
              <p className="font-display text-xl font-bold chiffres">{situation ? fcfa(situation.reste) : scolarite.donnees === null ? '—' : '…'}</p>
              {situation?.prochaine && <p className="mt-1 text-[13px] text-encre-doux">{t(situation.prochaine.libelle)} : {fcfa(situation.prochaine.reste)} {t('avant le')} {dateFr(situation.prochaine.date_limite)}</p>}
            </>
          )}
          <Link to="/parent/paiements" className="mt-2 inline-block text-sm font-semibold text-brand-700 hover:underline">{t('Paiements')}</Link>
        </div>
        <div className="rounded-2xl bg-papier p-4">
          <p className="text-[13px] text-encre-doux">{t('Absences et retards à justifier')}</p>
          <p className={`font-display text-xl font-bold chiffres ${absences ? 'text-stylo' : ''}`}>{absences}</p>
          <Link to="/parent/presences" className="mt-2 inline-block text-sm font-semibold text-brand-700 hover:underline">{absences ? t('Justifier') : t('Présences')}</Link>
        </div>
        <div className="rounded-2xl bg-papier p-4">
          <p className="flex items-center gap-1.5 text-[13px] text-encre-doux"><CalendarCheck2 className="size-4" aria-hidden /> {t('Cours d’aujourd’hui')}</p>
          {semaine.erreur ? <p className="text-sm text-stylo">{t(semaine.erreur)}</p> : cours.length === 0 ? <p className="mt-1 text-sm">{semaine.donnees ? t('Pas de cours aujourd’hui.') : '…'}</p> : (
            <ul className="mt-1 space-y-1 text-sm">
              {cours.map((c) => (
                <li key={`${c.heure_debut}-${c.matiere ?? ''}`} className="flex gap-2"><span className="chiffres text-encre-doux">{c.heure_debut.slice(0, 5)}</span><span className="min-w-0 flex-1 truncate">{c.matiere ?? '—'}</span>{c.statut !== 'a_venir' && c.statut !== 'pas_d_appel' && <Pill tone={STATUTS[c.statut].ton}>{t(STATUTS[c.statut].label)}</Pill>}</li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Carte>
  );
}
