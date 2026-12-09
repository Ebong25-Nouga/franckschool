import { OngletsPresence } from './Appels';
import { BellRing, CalendarCheck2, Check, CheckCircle2, ChevronDown, Coffee, Eraser, Paperclip, Pencil, Plus, Printer, Trash2, XCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Chiffre, Titre } from '@/components/espace';
import { Button, EmptyState, IconButton, Modal, Pill, SearchInput, Segmented, Table, Td, useToast } from '@/components/kit';
import { entete, html, imprimer } from '@/lib/imprimer';
import { cn } from '@/lib/utils';
import { BoutonsRetrait, Champ, ChoisirEleve, dateFr, Grille, Liste, ModalMotif, nomEleve, Note, Saisie } from './commun';
import { isoMinute, jours, plages, type Absence, type Creneau, type Justification, type Pause, type StatutAbsence } from './donnees';
import { aujourdhui, useSecretariat, visibles } from './store';

const tonAbsence: Record<StatutAbsence, 'stylo' | 'feutre' | 'valide'> = { non_justifiee: 'stylo', en_attente: 'feutre', justifiee: 'valide' };
const libAbsence: Record<StatutAbsence, string> = { non_justifiee: 'Non justifiée', en_attente: 'Justificatif à vérifier', justifiee: 'Justifiée' };

/* =========================================================
 * Absences et retards
 * ======================================================= */
export function Absences() {
  const { etat, modifier, retirer } = useSecretariat();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [aVerifier, setAVerifier] = useState<Justification | null>(null);
  const justifDe = (a: Absence) => (a.statut === 'en_attente' ? etat.justifications.find((j) => j.absenceId === a.id && j.statut === 'en_attente') : undefined);
  const [nouvelle, setNouvelle] = useState(params.get('nouvelle') === '1');
  const [edition, setEdition] = useState<Absence | null>(null);
  const [justifier, setJustifier] = useState<Absence | null>(null);
  const [type, setType] = useState<'tous' | 'absence' | 'retard'>('tous');
  const [statut, setStatut] = useState('Tous');
  const [classe, setClasse] = useState('Toutes');
  const [q, setQ] = useState('');
  useEffect(() => {
    if (params.get('nouvelle')) setParams({}, { replace: true });
  }, [params, setParams]);

  const el = (id: number) => etat.eleves.find((e) => e.id === id);
  const toutes = visibles(etat.absences);
  const t = q.trim().toLowerCase();
  const liste = toutes
    .filter((a) => type === 'tous' || a.type === type)
    .filter((a) => statut === 'Tous' || libAbsence[a.statut] === statut)
    .filter((a) => classe === 'Toutes' || el(a.eleveId)?.classe === classe)
    .filter((a) => { const e = el(a.eleveId); return !t || (e && `${e.nom} ${e.prenom} ${e.matricule}`.toLowerCase().includes(t)); })
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);

  const rapport = () =>
    imprimer('Rapport des absences', `${entete('Rapport des absences et retards')}
      <p>Filtre : ${html(classe === 'Toutes' ? 'toutes les classes' : classe)} · ${html(type === 'tous' ? 'absences et retards' : type + 's')} · ${html(statut)}</p>
      <table><tr><th>Date</th><th>Élève</th><th>Classe</th><th>Type</th><th>Créneau</th><th>Statut</th><th>Motif</th></tr>
      ${liste.map((a) => { const e = el(a.eleveId); return `<tr><td>${dateFr(a.date)}</td><td>${html(e ? nomEleve(e) : '')}</td><td>${html(e?.classe ?? '')}</td><td>${a.type === 'retard' ? 'Retard ' + html(a.duree ?? '') : 'Absence'}</td><td>${html(a.creneau)}</td><td>${libAbsence[a.statut]}</td><td>${html(a.motif ?? '')}</td></tr>`; }).join('')}
      </table><p class="gras">Total : ${liste.length} · non justifiées : ${liste.filter((a) => a.statut === 'non_justifiee').length}</p>`);

  return (
    <>
      <Titre titre="Absences et retards" texte="Enregistrez les absences et retards, justifiez-les et imprimez les rapports par classe ou par élève." action={<div className="flex flex-wrap gap-2"><Button variant="secondary" icon={Printer} onClick={rapport}>Rapport</Button><Button icon={Plus} onClick={() => setNouvelle(true)}>Signaler</Button></div>} />
      <OngletsPresence />
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <Chiffre label="Aujourd’hui" valeur={String(toutes.filter((a) => a.date === aujourdhui()).length)} icone={CalendarCheck2} />
        <Chiffre label="Non justifiées" valeur={String(toutes.filter((a) => a.statut === 'non_justifiee').length)} icone={CalendarCheck2} ton="stylo" />
        <Chiffre label="Justificatifs à vérifier" valeur={String(toutes.filter((a) => a.statut === 'en_attente').length)} icone={CalendarCheck2} ton="feutre" />
      </div>
      <section className="rounded-[22px] bg-white shadow-feuille">
        <div className="flex flex-col gap-4 p-5 sm:p-6">
          <Segmented label="Type" value={type} onChange={setType} options={[{ value: 'tous', label: 'Tous' }, { value: 'absence', label: 'Absences' }, { value: 'retard', label: 'Retards' }]} />
          <div className="grid gap-3 md:grid-cols-[1.5fr_1fr_1fr]">
            <SearchInput value={q} onChange={setQ} label="Rechercher un élève" placeholder="Nom ou matricule de l’élève" />
            <Liste aria-label="Classe" value={classe} onChange={(e) => setClasse(e.target.value)} options={['Toutes', ...visibles(etat.classes).map((c) => c.nom)]} />
            <Liste aria-label="Statut" value={statut} onChange={(e) => setStatut(e.target.value)} options={['Tous', ...Object.values(libAbsence)]} />
          </div>
        </div>
        {liste.length === 0 ? <EmptyState icon={CalendarCheck2} title="Aucune absence" text="Rien ne correspond à ces critères." /> : (
          <Table caption="Absences et retards" head={['Date', 'Élève', 'Type', 'Créneau et matière', 'Statut', { label: 'Actions', sr: true }]} minWidth={900}>
            {liste.map((a) => {
              const e = el(a.eleveId);
              return (
                <tr key={a.id}>
                  <Td className="whitespace-nowrap chiffres">{dateFr(a.date)}</Td>
                  <Td><p className="font-semibold">{e && nomEleve(e)}</p><p className="text-xs text-encre-doux">{e?.classe}</p></Td>
                  <Td>{a.type === 'retard' ? <Pill tone="orange">Retard {a.duree}</Pill> : <Pill tone="encre">Absence</Pill>}</Td>
                  <Td><p>{a.creneau}</p><p className="text-xs text-encre-doux">{a.matiere}</p></Td>
                  <Td><Pill tone={tonAbsence[a.statut]}>{libAbsence[a.statut]}</Pill>{a.motif && <p className="mt-1 max-w-56 truncate text-xs text-encre-doux">{a.motif}</p>}{justifDe(a) && <p className="mt-0.5 text-xs font-semibold text-feutre-700">Envoyée par le parent</p>}</Td>
                  <Td className="text-right">
                    <div className="flex items-center justify-end">
                      {justifDe(a) ? <Button size="sm" variant="secondary" icon={CheckCircle2} onClick={() => setAVerifier(justifDe(a) ?? null)}>Vérifier</Button> : a.statut !== 'justifiee' && <Button size="sm" variant="quiet" icon={CheckCircle2} onClick={() => setJustifier(a)}>Justifier</Button>}
                      <IconButton icon={Pencil} label="Modifier" onClick={() => setEdition(a)} />
                      <BoutonsRetrait quoi="cette absence" onRetirer={(mode, motif) => (retirer('absences', a.id, mode, motif, { module: 'Absences', element: `${e && nomEleve(e)}, ${dateFr(a.date)}` }), toast('Fait. L’administrateur peut restaurer cette absence.'))} />
                    </div>
                  </Td>
                </tr>
              );
            })}
          </Table>
        )}
      </section>
      {aVerifier && <VerifierJustification j={aVerifier} onClose={() => setAVerifier(null)} />}
      {(nouvelle || edition) && <EditionAbsence a={edition} onClose={() => (setNouvelle(false), setEdition(null))} />}
      {justifier && (
        <ModalMotif
          titre="Justifier l’absence"
          texte="Indiquez le justificatif présenté (certificat médical, mot du parent…)."
          bouton="Justifier"
          rappel={false}
          onValider={(motif) => {
            const e = el(justifier.eleveId);
            modifier('absences', justifier.id, { statut: 'justifiee', motif }, { operation: 'Justification', module: 'Absences', element: `${e && nomEleve(e)}, ${dateFr(justifier.date)}`, avant: libAbsence[justifier.statut], apres: 'Justifiée', motif });
            toast('Absence justifiée.');
          }}
          onClose={() => setJustifier(null)}
        />
      )}
    </>
  );
}

/** La secrétaire lit la justification envoyée par le parent, puis l'accepte ou la refuse (motif obligatoire). */
function VerifierJustification({ j, onClose }: { j: Justification; onClose: () => void }) {
  const { etat, traiterJustification } = useSecretariat();
  const toast = useToast();
  const [refus, setRefus] = useState(false);
  const [motif, setMotif] = useState('');
  const abs = etat.absences.find((a) => a.id === j.absenceId);
  const e = etat.eleves.find((x) => x.id === j.eleveId);
  const decider = (d: 'acceptee' | 'refusee') => {
    traiterJustification(j.id, d, d === 'refusee' ? motif.trim() : undefined);
    toast(d === 'acceptee' ? 'Justification acceptée. Le parent est prévenu.' : 'Justification refusée. Le parent est prévenu.');
    onClose();
  };
  return (
    <Modal
      title="Justification du parent"
      lead={`${e ? nomEleve(e) : ''} · ${e?.classe ?? ''} · ${abs ? `${dateFr(abs.date)}, ${abs.creneau}` : ''}`}
      onClose={onClose}
      footer={refus ? (
        <><Button variant="secondary" onClick={() => setRefus(false)}>Retour</Button><Button variant="danger" icon={XCircle} disabled={motif.trim().length < 3} onClick={() => decider('refusee')}>Confirmer le refus</Button></>
      ) : (
        <><Button variant="secondary" icon={XCircle} onClick={() => setRefus(true)}>Refuser</Button><Button icon={CheckCircle2} onClick={() => decider('acceptee')}>Accepter la justification</Button></>
      )}
    >
      <dl className="grid gap-3 text-sm sm:grid-cols-[140px_1fr]">
        <dt className="text-encre-doux">Concerne</dt><dd className="font-semibold">{abs ? `${abs.type === 'retard' ? `Retard ${abs.duree ?? ''}` : 'Absence'} · ${abs.matiere}` : '—'}</dd>
        <dt className="text-encre-doux">Envoyée par</dt><dd>{j.parent}, le {dateFr(j.envoyeLe.slice(0, 10))} à {j.envoyeLe.slice(11, 16)}</dd>
        <dt className="text-encre-doux">Motif</dt><dd className="font-semibold">{j.motif}</dd>
        {j.message && <><dt className="text-encre-doux">Message</dt><dd className="whitespace-pre-line">{j.message}</dd></>}
        <dt className="text-encre-doux">Pièce jointe</dt><dd>{j.fichier ? <span className="inline-flex items-center gap-1.5"><Paperclip className="size-4 text-encre-doux" aria-hidden />{j.fichier.nom} <span className="text-encre-doux">({j.fichier.taille})</span></span> : <span className="text-encre-doux">Aucune</span>}</dd>
      </dl>
      {refus && (
        <div className="mt-5">
          <Champ label="Motif du refus" aide="Le parent verra ce motif."><Saisie autoFocus value={motif} onChange={(x) => setMotif(x.target.value)} placeholder="Ex. : certificat illisible, merci de le renvoyer" /></Champ>
        </div>
      )}
    </Modal>
  );
}

function EditionAbsence({ a, onClose }: { a: Absence | null; onClose: () => void }) {
  const { etat, ajouter, modifier, utilisateur } = useSecretariat();
  const toast = useToast();
  const [f, setF] = useState({ eleveId: a?.eleveId ?? null as number | null, type: a?.type ?? 'absence', date: a?.date ?? aujourdhui(), creneau: a?.creneau ?? '07:30 – 12:00', matiere: a?.matiere ?? '', duree: a?.duree ?? '', statut: a?.statut ?? 'non_justifiee' as StatutAbsence, motif: a?.motif ?? '' });
  const [essai, setEssai] = useState(false);
  const futur = f.date > aujourdhui();
  const ok = f.eleveId && f.date && !futur && f.creneau.trim() && (f.type === 'absence' || f.duree.trim());
  const e = etat.eleves.find((x) => x.id === f.eleveId);
  const enregistrer = () => {
    setEssai(true);
    if (!ok || !e) return;
    const d = { eleveId: e.id, type: f.type as Absence['type'], date: f.date, creneau: f.creneau.trim(), matiere: f.matiere.trim() || '—', duree: f.type === 'retard' ? f.duree.trim() : undefined, statut: f.statut, motif: f.motif.trim() || undefined };
    if (a) {
      modifier('absences', a.id, d, { operation: 'Modification', module: 'Absences', element: `${nomEleve(e)}, ${dateFr(a.date)}`, avant: `${a.type}, ${a.creneau}, ${libAbsence[a.statut]}`, apres: `${d.type}, ${d.creneau}, ${libAbsence[d.statut]}` });
      toast('Absence modifiée.');
    } else {
      ajouter('absences', { ...d, auteur: utilisateur, etat: 'actif' }, { operation: 'Enregistrement', module: 'Absences', element: `${d.type === 'retard' ? 'Retard' : 'Absence'} de ${nomEleve(e)} (${e.classe}), ${dateFr(d.date)}` });
      toast(`${d.type === 'retard' ? 'Retard' : 'Absence'} enregistré(e). Le parent sera prévenu par le serveur.`);
    }
    onClose();
  };
  return (
    <Modal title={a ? 'Modifier' : 'Signaler une absence ou un retard'} onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Annuler</Button><Button onClick={enregistrer}>Enregistrer</Button></>}>
      <div className="space-y-4">
        {a ? <p className="rounded-xl bg-papier px-4 py-3 text-sm font-semibold">{e && `${nomEleve(e)} · ${e.classe}`}</p> : <ChoisirEleve valeur={f.eleveId} onChange={(id) => setF({ ...f, eleveId: id })} />}
        {essai && !f.eleveId && <p className="text-[13px] font-medium text-stylo">Choisissez un élève.</p>}
        <Segmented label="Type" value={f.type} onChange={(v) => setF({ ...f, type: v })} options={[{ value: 'absence', label: 'Absence' }, { value: 'retard', label: 'Retard' }]} />
        <Grille>
          <Champ label="Date" erreur={futur && 'La date ne peut pas être dans le futur.'}><Saisie type="date" max={aujourdhui()} value={f.date} onChange={(x) => setF({ ...f, date: x.target.value })} /></Champ>
          <Champ label={f.type === 'retard' ? 'Heure d’arrivée' : 'Créneau'}><Saisie value={f.creneau} onChange={(x) => setF({ ...f, creneau: x.target.value })} placeholder={f.type === 'retard' ? '07:52' : '07:30 – 12:00 ou Journée'} /></Champ>
          {f.type === 'retard' && <Champ label="Durée du retard" erreur={essai && !f.duree.trim() && 'Indiquez la durée.'}><Saisie value={f.duree} onChange={(x) => setF({ ...f, duree: x.target.value })} placeholder="20 min" /></Champ>}
          <Champ label="Matière(s) manquée(s)"><Saisie value={f.matiere} onChange={(x) => setF({ ...f, matiere: x.target.value })} placeholder="Mathématiques, Anglais" /></Champ>
          <Champ label="Statut"><Liste value={f.statut} onChange={(x) => setF({ ...f, statut: x.target.value as StatutAbsence })} options={Object.entries(libAbsence).map(([value, label]) => ({ value, label }))} /></Champ>
          <Champ label="Motif ou justificatif"><Saisie value={f.motif} onChange={(x) => setF({ ...f, motif: x.target.value })} /></Champ>
        </Grille>
      </div>
    </Modal>
  );
}

/* =========================================================
 * Emplois du temps des classes
 * ======================================================= */
/** Nom court utilisé dans les créneaux (« M. ESSOMBA ») pour un enseignant. */
// eslint-disable-next-line react-refresh/only-export-components
export const cleProf = (e: { civilite: string; nom: string }) => `${e.civilite} ${e.nom}`;
const duProf = (c: Creneau, cle: string) => c.prof === cle || c.prof.startsWith(`${cle} `);
const HEURES_PLAGE = 2;

/* Heures et pauses (décision 073) : une pause vaut pour toutes les classes de l'école. */
const HEURE_MIN = '06:00';
const HEURE_MAX = '20:00';
const enMinutes = (h: string) => {
  const [a, b] = h.split(':').map(Number);
  return a * 60 + b;
};
const bornes = (plage: string) => plage.split(' – ') as [string, string];
const seCroisent = (d1: string, f1: string, d2: string, f2: string) => enMinutes(d1) < enMinutes(f2) && enMinutes(d2) < enMinutes(f1);
/** La pause qui tombe pendant ce cours, s'il y en a une. */
const pausePendant = (pauses: Pause[], jour: string, plage: string) => pauses.find((x) => x.jour === jour && seCroisent(x.debut, x.fin, ...bornes(plage)));
const textePause = (x: Pause) => `la pause « ${x.libelle} » (${x.jour.toLowerCase()} ${x.debut} – ${x.fin})`;

/** Lignes de la grille : les horaires de cours et les pauses, dans l'ordre de la journée. */
function lignesDeLaGrille(pauses: Pause[]) {
  const vues = new Set<string>();
  const lignesPauses = pauses
    .filter((x) => !vues.has(`${x.debut}|${x.fin}`) && vues.add(`${x.debut}|${x.fin}`))
    .map((x) => ({ type: 'pause' as const, cle: `${x.debut}|${x.fin}`, debut: x.debut, fin: x.fin, horaire: `${x.debut} – ${x.fin}` }));
  const lignesCours = plages.map((p) => ({ type: 'cours' as const, cle: p, plage: p, debut: bornes(p)[0], horaire: p }));
  return [...lignesCours, ...lignesPauses].sort((a, b) => enMinutes(a.debut) - enMinutes(b.debut));
}

/** Liste déroulante avec une information à droite de chaque choix (classes ou enseignants). */
function Selecteur({ label, valeur, options, onChange }: { label: string; valeur: string; options: { value: string; label: string; info: string }[]; onChange: (v: string) => void }) {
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
    <div ref={zone} className="relative w-full sm:w-[360px]">
      <span id="sel-edt" className="field-label">{label}</span>
      <button type="button" aria-haspopup="listbox" aria-expanded={ouvert} aria-labelledby="sel-edt" onClick={() => setOuvert(!ouvert)} className={cn('field-input flex cursor-pointer items-center justify-between gap-2 text-left font-semibold', ouvert && 'ring-2 ring-brand-700')}>
        <span className="truncate">{choisi?.label ?? '—'}</span>
        <ChevronDown className={cn('size-4 shrink-0 text-brand-700 transition-transform', ouvert && 'rotate-180')} aria-hidden />
      </button>
      {ouvert && (
        <ul role="listbox" aria-labelledby="sel-edt" className="absolute inset-x-0 top-full z-20 mt-2 max-h-80 overflow-y-auto rounded-2xl bg-white p-1.5 shadow-leve ring-1 ring-papier-ligne">
          {options.map((o) => (
            <li key={o.value} role="option" aria-selected={o.value === valeur}>
              <button type="button" onClick={() => (onChange(o.value), setOuvert(false))} className={cn('flex w-full cursor-pointer items-center justify-between gap-3 rounded-[10px] px-3 py-2.5 text-left text-[14.5px] hover:bg-papier', o.value === valeur && 'bg-brand-50 font-bold text-brand-900')}>
                <span className="flex min-w-0 items-center gap-1.5">{o.value === valeur && <Check className="size-4 shrink-0" aria-hidden />}<span className="truncate">{o.label}</span></span>
                <span className="shrink-0 text-[12.5px] font-normal text-encre-doux">{o.info}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Emplois du temps (décision 036).
 * Secrétaire avec l'accès « Création des emplois du temps » : crée la grille de chaque classe.
 * Administrateur (lectureSeule) : consulte et imprime, par classe ou par enseignant.
 * L'emploi du temps d'un enseignant est déduit automatiquement de celui des classes.
 */
export function EmploisDuTemps({ lectureSeule = false }: { lectureSeule?: boolean }) {
  const { etat, ajouter, modifier, enlever, avertirParents } = useSecretariat();
  const toast = useToast();
  const [params] = useSearchParams();
  const classes = visibles(etat.classes);
  const profs = visibles(etat.enseignants);
  const [vue, setVue] = useState<'classe' | 'prof'>(params.get('vue') === 'prof' ? 'prof' : 'classe');
  const [classe, setClasse] = useState(() => classes.find((c) => c.nom === 'Tle C')?.nom ?? classes[0]?.nom ?? '');
  const [prof, setProf] = useState(() => {
    const p = profs.find((e) => etat.creneaux.some((c) => duProf(c, cleProf(e)))) ?? profs[0];
    return p ? cleProf(p) : '';
  });
  const [ajout, setAjout] = useState<{ jour: Creneau['jour']; plage: Creneau['plage'] } | null>(null);
  const [edition, setEdition] = useState<Creneau | null>(null);
  const [aSupprimer, setASupprimer] = useState<Creneau | null>(null);
  const [aVider, setAVider] = useState<Creneau['jour'] | null>(null);
  const enseignant = profs.find((e) => cleProf(e) === prof);
  const nomProf = enseignant ? `${enseignant.civilite} ${enseignant.nom} ${enseignant.prenom}` : prof;
  const creneaux = vue === 'classe' ? etat.creneaux.filter((c) => c.classe === classe) : etat.creneaux.filter((c) => duProf(c, prof));
  const cellule = (jour: string, plage: string) => creneaux.find((c) => c.jour === jour && c.plage === plage);
  const lignes = lignesDeLaGrille(etat.pauses);
  const pauseDeLaLigne = (jour: string, debut: string, fin: string) => etat.pauses.find((x) => x.jour === jour && x.debut === debut && x.fin === fin);
  const modifiable = !lectureSeule;
  const titreGrille = vue === 'classe' ? `Emploi du temps de la ${classe}` : `Emploi du temps de ${nomProf}`;
  const ligne1 = (c: Creneau) => (vue === 'classe' ? c.matiere : c.classe);
  const ligne2 = (c: Creneau) => (vue === 'classe' ? c.prof : c.matiere);

  const chiffres: [string, string | number][] =
    vue === 'classe'
      ? [['Heures par semaine', `${creneaux.length * HEURES_PLAGE} h`], ['Matières', new Set(creneaux.map((c) => c.matiere)).size], ['Professeur principal', classes.find((c) => c.nom === classe)?.pp ?? '—']]
      : [['Heures par semaine', `${creneaux.length * HEURES_PLAGE} h`], ['Classes', [...new Set(creneaux.map((c) => c.classe))].join(', ') || '—'], ['Cours par semaine', creneaux.length]];

  const imprimerGrille = () =>
    imprimer(titreGrille, `${entete(titreGrille)}
      <p>${chiffres.map(([k, v]) => `${html(k)} : <b>${html(v)}</b>`).join(' · ')}</p>
      <table><tr><th>Horaire</th>${jours.map((j) => `<th>${j}</th>`).join('')}</tr>
      ${lignes.map((l) => `<tr><th>${l.horaire}</th>${jours.map((j) => {
        if (l.type === 'pause') { const x = pauseDeLaLigne(j, l.debut, l.fin); return `<td>${x ? `<i>${html(x.libelle)}</i>` : ''}</td>`; }
        const c = cellule(j, l.plage);
        return `<td>${c ? `<b>${html(ligne1(c))}</b><br/>${html(ligne2(c))}<br/><small>${html(c.salle)}</small>` : ''}</td>`;
      }).join('')}</tr>`).join('')}
      </table>`);

  const retirerCreneau = (c: Creneau) => {
    // Un créneau d'emploi du temps n'est pas une donnée historique : on le retire, la trace reste au journal
    enlever('creneaux', c.id, { operation: 'Suppression de cours', module: 'Emplois du temps', element: `${c.classe}, ${c.jour} ${c.plage}`, avant: `${c.matiere}, ${c.prof}, ${c.salle}` });
    toast('Cours supprimé de l’emploi du temps.');
  };

  /** « Vider la journée » : retire d'un coup tous les cours de la classe ce jour-là. */
  const viderJournee = (jour: Creneau['jour'], prevenir: boolean) => {
    const aRetirer = etat.creneaux.filter((c) => c.classe === classe && c.jour === jour);
    aRetirer.forEach((c) => enlever('creneaux', c.id, { operation: 'Journée vidée', module: 'Emplois du temps', element: `${c.classe}, ${c.jour} ${c.plage}`, avant: `${c.matiere}, ${c.prof}, ${c.salle}` }));
    if (prevenir) avertirParents({ type: 'emploi', classe, titre: 'Emploi du temps modifié', texte: `Les cours du ${jour.toLowerCase()} de la ${classe} sont retirés. Le nouvel emploi du temps de ce jour suivra.`, lien: '/parent/emploi-du-temps' });
    toast(`${aRetirer.length} cours retiré${aRetirer.length > 1 ? 's' : ''} du ${jour.toLowerCase()}.`);
  };

  const optionsClasses = classes.map((c) => {
    const n = etat.creneaux.filter((x) => x.classe === c.nom).length;
    return { value: c.nom, label: c.nom, info: n ? `${n} cours` : 'pas encore créé' };
  });
  const optionsProfs = profs.map((e) => {
    const n = etat.creneaux.filter((x) => duProf(x, cleProf(e))).length;
    return { value: cleProf(e), label: `${e.civilite} ${e.nom} ${e.prenom}`, info: n ? `${n * HEURES_PLAGE} h / semaine` : 'aucun cours' };
  });

  return (
    <>
      <Titre
        titre="Emplois du temps"
        texte={lectureSeule ? 'Consultez l’emploi du temps de chaque classe et de chaque enseignant. Ils sont créés par les secrétaires qui ont l’accès.' : 'Créez les emplois du temps, par classe ou par enseignant : un cours ajouté d’un côté apparaît aussitôt de l’autre. Les conflits de classe, d’enseignant et de salle sont bloqués.'}
      />
      {lectureSeule && (
        <div className="mb-5">
          <Note><b>Consultation seule.</b> Pour créer ou modifier, donnez l’accès « Création des emplois du temps » à une secrétaire dans <Link to="/direction/secretaires" className="font-semibold underline">Secrétaires</Link>.</Note>
        </div>
      )}
      <section className="mb-5 flex flex-col gap-5 rounded-[22px] bg-white p-5 shadow-feuille sm:flex-row sm:items-end sm:p-6">
        <div>
          <p className="field-label">1. Voir</p>
          <Segmented label="Voir" value={vue} onChange={setVue} options={[{ value: 'classe', label: 'Par classe' }, { value: 'prof', label: 'Par enseignant' }]} />
        </div>
        {vue === 'classe' ? (
          <Selecteur key="classe" label="2. Choisir une classe" valeur={classe} options={optionsClasses} onChange={setClasse} />
        ) : (
          <Selecteur key="prof" label="2. Choisir un enseignant" valeur={prof} options={optionsProfs} onChange={setProf} />
        )}
      </section>

      <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-white px-4 py-3 shadow-feuille sm:px-5">
        <p className="flex items-center gap-2 text-sm font-bold"><Coffee className="size-4 text-brand-700" aria-hidden />Pauses de l’école</p>
        <p className="order-last flex min-w-0 basis-full flex-wrap gap-x-3 gap-y-1 text-[13px] text-encre-doux sm:order-none sm:basis-auto sm:flex-1">
          {grouperPauses(etat.pauses).map((g) => (
            <span key={`${g.libelle}|${g.debut}|${g.fin}`} className="whitespace-nowrap">{g.libelle} <span className="chiffres">{g.debut} – {g.fin}</span></span>
          ))}
          {etat.pauses.length === 0 && 'Aucune pause'}
        </p>
        <a href="#pauses-ecole" className="ml-auto inline-flex min-h-9 items-center gap-1 rounded-lg px-2.5 text-sm font-semibold text-brand-800 hover:bg-brand-50 sm:ml-0">
          {modifiable ? 'Gérer les pauses' : 'Voir les pauses'}<ChevronDown className="size-4" aria-hidden />
        </a>
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-[21px] font-bold">{titreGrille}</h2>
        <Button variant="secondary" icon={Printer} onClick={imprimerGrille} disabled={!creneaux.length}>Imprimer</Button>
      </div>
      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-3">
        {chiffres.map(([k, v], i) => (
          <div key={k} className={cn('min-w-0 rounded-2xl bg-white px-4 py-3 shadow-feuille sm:px-5 sm:py-4', i === 2 && 'col-span-2 sm:col-span-1')}>
            <p className="text-[12.5px] text-encre-doux sm:text-[13px]">{k}</p>
            <p className="truncate font-display text-[18px] font-extrabold sm:text-[22px]">{v}</p>
          </div>
        ))}
      </div>

      <section className="overflow-x-auto rounded-[22px] bg-white p-4 shadow-feuille sm:p-5">
        <div className="grid min-w-[820px] grid-cols-[110px_repeat(5,minmax(0,1fr))] gap-2">
          <span />
          {jours.map((j) => {
            const nb = vue === 'classe' ? creneaux.filter((c) => c.jour === j).length : 0;
            return (
              <div key={j} className="flex flex-col items-center gap-1 px-2 py-1">
                <p className="text-center text-sm font-bold">{j}</p>
                {modifiable && nb > 0 && (
                  <button onClick={() => setAVider(j)} className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-lg px-2 text-xs font-semibold text-stylo hover:bg-papier" aria-label={`Vider la journée du ${j} pour la ${classe}`}>
                    <Eraser className="size-3.5" aria-hidden />Vider la journée
                  </button>
                )}
              </div>
            );
          })}
          {lignes.map((l) =>
            l.type === 'pause' ? (
              <div key={l.cle} className="contents">
                <p className="flex items-center px-2 text-[13px] font-semibold text-encre-doux chiffres">{l.horaire}</p>
                {jours.map((j) => {
                  const x = pauseDeLaLigne(j, l.debut, l.fin);
                  return x ? (
                    <div key={j} className="flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-papier px-2 text-xs font-semibold text-encre-doux ring-1 ring-inset ring-papier-ligne"><Coffee className="size-3.5" aria-hidden />{x.libelle}</div>
                  ) : (
                    <span key={j} />
                  );
                })}
              </div>
            ) : (
            <div key={l.cle} className="contents">
              <p className="flex items-center px-2 text-[13px] font-semibold text-encre-doux chiffres">{l.horaire}</p>
              {jours.map((j) => {
                const p = l.plage;
                const c = cellule(j, p);
                if (c)
                  return (
                    <div key={j} className="flex min-h-24 flex-col rounded-xl bg-brand-50 p-3 shadow-[inset_3px_0_0] shadow-brand-700 ring-1 ring-inset ring-brand-100">
                      <p className="text-[14px] font-bold leading-snug text-brand-900">{ligne1(c)}</p>
                      <p className="mt-1 text-xs text-brand-800">{ligne2(c)}</p>
                      <p className="text-xs text-encre-doux">{c.salle}</p>
                      {modifiable && (
                        <div className="mt-auto flex flex-wrap gap-1 pt-2">
                          <button onClick={() => setEdition(c)} className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-lg bg-white px-2 text-xs font-semibold text-brand-800 ring-1 ring-inset ring-brand-100 hover:ring-brand-300" aria-label={`Modifier ${c.matiere}, ${c.classe}, ${j} ${p}`}><Pencil className="size-3.5" aria-hidden />Modifier</button>
                          <button onClick={() => setASupprimer(c)} className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-lg bg-white px-2 text-xs font-semibold text-stylo ring-1 ring-inset ring-brand-100 hover:ring-stylo/40" aria-label={`Supprimer ${c.matiere}, ${c.classe}, ${j} ${p}`}><Trash2 className="size-3.5" aria-hidden />Supprimer</button>
                        </div>
                      )}
                    </div>
                  );
                const enPause = pausePendant(etat.pauses, j, p);
                if (enPause)
                  return (
                    <div key={j} className="flex min-h-24 items-center justify-center gap-1.5 rounded-xl bg-papier px-2 text-center text-xs font-semibold text-encre-doux ring-1 ring-inset ring-papier-ligne" title={`Pas de cours : ${textePause(enPause)}`}><Coffee className="size-3.5 shrink-0" aria-hidden />{enPause.libelle}</div>
                  );
                return modifiable ? (
                  <button key={j} onClick={() => setAjout({ jour: j, plage: p })} className="grid min-h-24 cursor-pointer place-items-center rounded-xl border border-dashed border-papier-ligne text-encre-pale transition-colors hover:border-brand-300 hover:bg-brand-50/40 hover:text-brand-700" aria-label={`Ajouter un cours le ${j}, ${p}`}>
                    <Plus className="size-5" />
                  </button>
                ) : (
                  <div key={j} className="grid min-h-24 place-items-center rounded-xl bg-[repeating-linear-gradient(135deg,var(--color-papier)_0_8px,white_8px_16px)] text-xs text-encre-pale ring-1 ring-inset ring-papier-ligne/60">Libre</div>
                );
              })}
            </div>
            ),
          )}
        </div>
      </section>
      {creneaux.length === 0 && (
        <div className="mt-4">
          <Note>{vue === 'classe' ? `La ${classe} n’a pas encore d’emploi du temps.` : `${nomProf} n’a encore aucun cours.`}{modifiable ? ' Cliquez sur une case « + » pour ajouter un cours.' : ''}</Note>
        </div>
      )}
      {!lectureSeule && <p className="mt-3 text-[13px] text-encre-doux">{vue === 'classe' ? 'Cliquez sur une case « + » pour ajouter un cours. Chaque cours peut être modifié (matière, jour, horaire, salle) ou supprimé.' : 'Cliquez sur une case « + » pour donner un cours à cet enseignant dans l’une de ses classes. Chaque cours peut être modifié ou supprimé ; le changement apparaît aussi dans l’emploi du temps de la classe.'}</p>}
      <PausesEcole modifiable={modifiable} />
      {aVider && <ViderJournee classe={classe} jour={aVider} cours={creneaux.filter((c) => c.jour === aVider)} onClose={() => setAVider(null)} onValider={(prevenir) => viderJournee(aVider, prevenir)} />}
      {edition && (
        <AjoutCreneau
          existant={edition}
          classe={vue === 'classe' ? classe : undefined}
          prof={vue === 'prof' ? prof : undefined}
          jour={edition.jour}
          plage={edition.plage}
          onClose={() => setEdition(null)}
          onAjout={(c, prevenir) => {
            const avant = `${edition.jour} ${edition.plage} · ${edition.classe}, ${edition.matiere}, ${edition.salle}`;
            const apres = `${c.jour} ${c.plage} · ${c.classe}, ${c.matiere}, ${c.salle}`;
            if (avant === apres) return toast('Aucun changement.');
            const changement = `Avant : ${edition.jour.toLowerCase()} ${edition.plage}${edition.matiere !== c.matiere ? `, ${edition.matiere}` : ''}${edition.salle !== c.salle ? `, ${edition.salle}` : ''}`;
            modifier('creneaux', edition.id, { ...c, modifieLe: isoMinute(new Date()), changement }, { operation: 'Modification de cours', module: 'Emplois du temps', element: `${edition.classe}, ${edition.matiere}`, avant, apres: prevenir ? `${apres} · parents prévenus` : apres });
            if (prevenir) avertirParents({ type: 'emploi', classe: c.classe, titre: 'Emploi du temps modifié', texte: `${c.matiere} : désormais le ${c.jour.toLowerCase()} ${c.plage}, ${c.salle} (avant : ${edition.jour.toLowerCase()} ${edition.plage}).`, lien: '/parent/emploi-du-temps' });
            toast(prevenir ? 'Cours modifié. Les parents de la classe sont prévenus.' : 'Cours modifié.');
          }}
        />
      )}
      {aSupprimer && (
        <Modal
          title="Supprimer ce cours ?"
          lead={`${aSupprimer.matiere} · ${aSupprimer.classe} · ${aSupprimer.prof} · ${aSupprimer.jour}, ${aSupprimer.plage}`}
          onClose={() => setASupprimer(null)}
          footer={<><Button variant="secondary" onClick={() => setASupprimer(null)}>Annuler</Button><Button variant="danger" icon={Trash2} onClick={() => { retirerCreneau(aSupprimer); setASupprimer(null); }}>Supprimer</Button></>}
        >
          <p className="text-sm text-encre-doux">Le cours disparaît de l’emploi du temps de la classe et de celui de l’enseignant. La suppression est notée dans le journal.</p>
        </Modal>
      )}
      {ajout && (
        <AjoutCreneau
          classe={vue === 'classe' ? classe : undefined}
          prof={vue === 'prof' ? prof : undefined}
          {...ajout}
          onClose={() => setAjout(null)}
          onAjout={(c, prevenir) => {
            const premier = !etat.creneaux.some((x) => x.classe === c.classe);
            ajouter('creneaux', c, { operation: 'Ajout de créneau', module: 'Emplois du temps', element: `${c.classe}, ${c.jour} ${c.plage}`, apres: `${c.matiere}, ${c.prof}, ${c.salle}` });
            if (prevenir) avertirParents({ type: 'emploi', classe: c.classe, titre: premier ? 'Emploi du temps disponible' : 'Emploi du temps modifié', texte: premier ? `L’emploi du temps de la ${c.classe} est en ligne.` : `Nouveau cours : ${c.matiere}, le ${c.jour.toLowerCase()} ${c.plage}, ${c.salle}.`, lien: '/parent/emploi-du-temps' });
            toast(prevenir ? 'Cours ajouté. Les parents de la classe sont prévenus.' : 'Cours ajouté à l’emploi du temps.');
          }}
        />
      )}
    </>
  );
}

/** Ajout d'un cours, depuis la grille d'une classe (classe connue) ou d'un enseignant (enseignant connu). */
function AjoutCreneau({ existant, classe: classeFixe, prof: profFixe, jour: jourInitial, plage: plageInitiale, onClose, onAjout }: { existant?: Creneau; classe?: string; prof?: string; jour: Creneau['jour']; plage: Creneau['plage']; onClose: () => void; onAjout: (c: Omit<Creneau, 'id'>, prevenir: boolean) => void }) {
  const [prevenir, setPrevenir] = useState(true);
  const [jour, setJour] = useState<Creneau['jour']>(jourInitial);
  const [plage, setPlage] = useState<Creneau['plage']>(plageInitiale);
  const autre = (c: Creneau) => c.id !== existant?.id;
  const { etat } = useSecretariat();
  const toutes = visibles(etat.matieres);
  const duProfM = (m: { prof: string }) => !profFixe || m.prof === profFixe || m.prof.startsWith(`${profFixe} `);
  // Depuis un enseignant : seulement les classes où il enseigne
  const classesPossibles = classeFixe ? [classeFixe] : [...new Set(toutes.filter(duProfM).map((m) => m.classe))];
  const [classe, setClasse] = useState(existant?.classe ?? classesPossibles[0] ?? '');
  const matieres = toutes.filter((m) => m.classe === classe && duProfM(m));
  const [matiere, setMatiere] = useState(existant?.matiere ?? matieres[0]?.nom ?? '');
  const m = matieres.find((x) => x.nom === matiere) ?? matieres[0];
  const salleDe = (c: string) => visibles(etat.classes).find((x) => x.nom === c)?.salle ?? '';
  const [salle, setSalle] = useState(existant?.salle ?? salleDe(classe));
  const prof = m?.prof ?? '';
  const conflitClasse = etat.creneaux.find((c) => autre(c) && c.classe === classe && c.jour === jour && c.plage === plage);
  const conflitProf = prof && etat.creneaux.find((c) => autre(c) && c.jour === jour && c.plage === plage && c.prof === prof);
  const conflitSalle = salle && etat.creneaux.find((c) => autre(c) && c.jour === jour && c.plage === plage && c.salle === salle && c.classe !== classe);
  const conflitPause = pausePendant(etat.pauses, jour, plage);
  const ok = m && prof && !conflitClasse && !conflitProf && !conflitSalle && !conflitPause;
  const changerClasse = (c: string) => {
    setClasse(c);
    setMatiere(toutes.find((x) => x.classe === c && duProfM(x))?.nom ?? '');
    setSalle(salleDe(c));
  };
  return (
    <Modal title={existant ? 'Modifier le cours' : 'Ajouter un cours'} lead={existant ? `${existant.matiere} · ${existant.classe} · ${existant.jour}, ${existant.plage}` : `${classeFixe ?? profFixe} · ${jour}, ${plage}`} onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Annuler</Button><Button disabled={!ok} onClick={() => m && (onAjout({ classe, jour, plage, matiere: m.nom, prof, salle: salle.trim() || '—' }, prevenir), onClose())}>{existant ? 'Enregistrer' : 'Ajouter'}</Button></>}>
      {classesPossibles.length === 0 ? <Note ton="feutre">Cet enseignant n’a aucune matière attribuée. Attribuez-lui d’abord une matière dans « Matières ».</Note> : matieres.length === 0 && classeFixe ? <Note ton="feutre">Cette classe n’a pas de matière. Ajoutez d’abord ses matières.</Note> : (
        <div className="space-y-4">
          {existant && (
            <Grille>
              <Champ label="Jour"><Liste value={jour} onChange={(e) => setJour(e.target.value as Creneau['jour'])} options={[...jours]} /></Champ>
              <Champ label="Horaire"><Liste value={plage} onChange={(e) => setPlage(e.target.value as Creneau['plage'])} options={[...plages]} /></Champ>
            </Grille>
          )}
          {!classeFixe && <Champ label="Classe" aide="Les classes où cet enseignant a une matière."><Liste value={classe} onChange={(e) => changerClasse(e.target.value)} options={classesPossibles} /></Champ>}
          <Champ label="Matière"><Liste value={m?.nom ?? ''} onChange={(e) => setMatiere(e.target.value)} options={matieres.map((x) => x.nom)} /></Champ>
          <Champ label="Enseignant" aide="L’enseignant de la matière dans cette classe."><Saisie value={prof || 'À attribuer dans « Matières »'} readOnly className="bg-papier" /></Champ>
          <Champ label="Salle"><Saisie value={salle} onChange={(e) => setSalle(e.target.value)} /></Champ>
          {conflitClasse && <Note ton="feutre">Conflit : la {classe} a déjà {conflitClasse.matiere} à ce moment.</Note>}
          {conflitProf && <Note ton="feutre">Conflit : {prof} a déjà cours en {conflitProf.classe} à ce moment ({conflitProf.matiere}).</Note>}
          {conflitSalle && <Note ton="feutre">Conflit : la {salle} est occupée par la {conflitSalle.classe} à ce moment.</Note>}
          {conflitPause && <Note ton="feutre">C’est {textePause(conflitPause)} : aucun cours à ce moment.</Note>}
          {!prof && <Note ton="feutre">Attribuez d’abord un enseignant à cette matière.</Note>}
          {classe && (
            <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-papier px-4 py-3 text-sm">
              <input type="checkbox" checked={prevenir} onChange={(x) => setPrevenir(x.target.checked)} className="mt-0.5 size-4 accent-brand-700" />
              <span><span className="inline-flex items-center gap-1.5 font-semibold"><BellRing className="size-4 text-brand-700" aria-hidden />Prévenir les parents de la {classe}</span><span className="block text-xs text-encre-doux">Ils reçoivent une notification dans leur espace parent.</span></span>
            </label>
          )}
        </div>
      )}
    </Modal>
  );
}

/** Confirmation de « Vider la journée » : liste des cours retirés, parents prévenus au choix. */
function ViderJournee({ classe, jour, cours, onClose, onValider }: { classe: string; jour: Creneau['jour']; cours: Creneau[]; onClose: () => void; onValider: (prevenir: boolean) => void }) {
  const [prevenir, setPrevenir] = useState(true);
  return (
    <Modal
      title={`Vider le ${jour.toLowerCase()} ?`}
      lead={`${classe} · ${cours.length} cours`}
      onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Annuler</Button><Button variant="danger" icon={Eraser} onClick={() => (onValider(prevenir), onClose())}>Vider la journée</Button></>}
    >
      <ul className="mb-4 space-y-1 text-sm">
        {cours.map((c) => <li key={c.id}><span className="chiffres text-encre-doux">{c.plage}</span> · <b>{c.matiere}</b> · {c.prof}</li>)}
      </ul>
      <p className="mb-4 text-sm text-encre-doux">Ces cours disparaissent de l’emploi du temps de la classe et de celui des enseignants. Vous pourrez ensuite ajouter les nouveaux cours de ce jour. Chaque retrait est noté dans le journal.</p>
      <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-papier px-4 py-3 text-sm">
        <input type="checkbox" checked={prevenir} onChange={(x) => setPrevenir(x.target.checked)} className="mt-0.5 size-4 accent-brand-700" />
        <span className="inline-flex items-center gap-1.5 font-semibold"><BellRing className="size-4 text-brand-700" aria-hidden />Prévenir les parents de la {classe}</span>
      </label>
    </Modal>
  );
}

/** Une pause telle que la secrétaire la voit : même nom et mêmes heures, sur un ou plusieurs jours. */
interface GroupePause {
  libelle: string;
  debut: string;
  fin: string;
  pauses: Pause[];
}
function grouperPauses(pauses: Pause[]): GroupePause[] {
  const groupes = new Map<string, GroupePause>();
  pauses.forEach((x) => {
    const cle = `${x.libelle}|${x.debut}|${x.fin}`;
    const g = groupes.get(cle) ?? { libelle: x.libelle, debut: x.debut, fin: x.fin, pauses: [] };
    groupes.set(cle, { ...g, pauses: [...g.pauses, x] });
  });
  const ordreJour = (j: string) => jours.indexOf(j as Creneau['jour']);
  return [...groupes.values()]
    .map((g) => ({ ...g, pauses: [...g.pauses].sort((a, b) => ordreJour(a.jour) - ordreJour(b.jour)) }))
    .sort((a, b) => enMinutes(a.debut) - enMinutes(b.debut));
}
const joursDe = (g: GroupePause) => (g.pauses.length === jours.length ? 'Du lundi au vendredi' : g.pauses.map((x) => x.jour).join(', '));

/** Pauses de l'école : les mêmes pour toutes les classes. La secrétaire les ajoute, modifie ou supprime ici. */
function PausesEcole({ modifiable }: { modifiable: boolean }) {
  const { etat, enlever } = useSecretariat();
  const toast = useToast();
  const groupes = grouperPauses(etat.pauses);
  const [formulaire, setFormulaire] = useState<GroupePause | 'nouvelle' | null>(null);
  const [aSupprimer, setASupprimer] = useState<GroupePause | null>(null);
  const supprimer = (g: GroupePause) => {
    g.pauses.forEach((x) => enlever('pauses', x.id, { operation: 'Suppression de pause', module: 'Emplois du temps', element: `${x.libelle}, ${x.jour}`, avant: `${x.debut} – ${x.fin}` }));
    toast(`Pause « ${g.libelle} » supprimée.`);
  };
  return (
    <section id="pauses-ecole" className="mt-6 scroll-mt-24 rounded-[22px] bg-white p-5 shadow-feuille sm:p-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-[21px] font-bold">Pauses de l’école</h2>
          <p className="text-[13px] text-encre-doux">Les mêmes pour toutes les classes. Pendant une pause, aucun cours ne peut être placé.</p>
        </div>
        {modifiable && <Button icon={Plus} onClick={() => setFormulaire('nouvelle')}>Ajouter une pause</Button>}
      </div>
      {groupes.length === 0 ? (
        <Note>Aucune pause pour l’instant.{modifiable ? ' Cliquez sur « Ajouter une pause ».' : ''}</Note>
      ) : (
        <ul className="divide-y divide-papier-ligne">
          {groupes.map((g) => (
            <li key={`${g.libelle}|${g.debut}|${g.fin}`} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="flex min-w-0 items-center gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-papier text-encre-doux"><Coffee className="size-4" aria-hidden /></span>
                <div className="min-w-0">
                  <p className="font-semibold">{g.libelle} <span className="chiffres font-normal text-encre-doux">· {g.debut} – {g.fin}</span></p>
                  <p className="text-[13px] text-encre-doux">{joursDe(g)}</p>
                </div>
              </div>
              {modifiable && (
                <div className="flex gap-1">
                  <button onClick={() => setFormulaire(g)} className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-sm font-semibold text-brand-800 hover:bg-brand-50" aria-label={`Modifier la pause ${g.libelle}`}><Pencil className="size-4" aria-hidden />Modifier</button>
                  <button onClick={() => setASupprimer(g)} className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-lg px-2.5 text-sm font-semibold text-stylo hover:bg-papier" aria-label={`Supprimer la pause ${g.libelle}`}><Trash2 className="size-4" aria-hidden />Supprimer</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {formulaire && <FormPause groupe={formulaire === 'nouvelle' ? undefined : formulaire} onClose={() => setFormulaire(null)} />}
      {aSupprimer && (
        <Modal
          title="Supprimer cette pause ?"
          lead={`${aSupprimer.libelle} · ${aSupprimer.debut} – ${aSupprimer.fin} · ${joursDe(aSupprimer)}`}
          onClose={() => setASupprimer(null)}
          footer={<><Button variant="secondary" onClick={() => setASupprimer(null)}>Annuler</Button><Button variant="danger" icon={Trash2} onClick={() => { supprimer(aSupprimer); setASupprimer(null); }}>Supprimer</Button></>}
        >
          <p className="text-sm text-encre-doux">La pause disparaît de l’emploi du temps de toutes les classes. Des cours pourront ensuite être placés à ce moment. La suppression est notée dans le journal.</p>
        </Modal>
      )}
    </section>
  );
}

const DUREE_PAUSE = 15;
const enHeure = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
/**
 * Premier quart d'heure sans cours ni pause, tous les jours, pour ouvrir le formulaire sans message d'erreur.
 * On cherche d'abord après les cours (15:00), puis depuis le début de la journée.
 */
function premierMomentLibre(pauses: Pause[], creneaux: Creneau[]) {
  const libre = (m: number) => {
    const d = enHeure(m);
    const f = enHeure(m + DUREE_PAUSE);
    return !pauses.some((x) => seCroisent(d, f, x.debut, x.fin)) && !creneaux.some((c) => seCroisent(d, f, ...bornes(c.plage)));
  };
  const apresMidi = enMinutes('15:00');
  const debutsPossibles = Array.from({ length: (enMinutes(HEURE_MAX) - enMinutes(HEURE_MIN)) / DUREE_PAUSE }, (_, i) => enMinutes(HEURE_MIN) + i * DUREE_PAUSE);
  const ordre = [...debutsPossibles.filter((m) => m >= apresMidi), ...debutsPossibles.filter((m) => m < apresMidi)];
  const m = ordre.find(libre) ?? apresMidi;
  return { debut: enHeure(m), fin: enHeure(m + DUREE_PAUSE) };
}

/** Ajout ou modification d'une pause, sur un ou plusieurs jours, en tout ou rien. */
function FormPause({ groupe, onClose }: { groupe?: GroupePause; onClose: () => void }) {
  const { etat, ajouter, modifier, enlever } = useSecretariat();
  const toast = useToast();
  const [libelle, setLibelle] = useState(groupe?.libelle ?? 'Pause');
  const [libre] = useState(() => premierMomentLibre(etat.pauses, etat.creneaux));
  const [debut, setDebut] = useState(groupe?.debut ?? libre.debut);
  const [fin, setFin] = useState(groupe?.fin ?? libre.fin);
  const [choisis, setChoisis] = useState<Creneau['jour'][]>(groupe ? groupe.pauses.map((x) => x.jour) : [...jours]);
  const mesIds = new Set(groupe?.pauses.map((x) => x.id) ?? []);
  const heureValide = (h: string) => /^\d{2}:\d{2}$/.test(h);

  // Tous les contrôles, dans l'ordre : le premier problème trouvé est affiché
  const erreur = (() => {
    if (!libelle.trim()) return 'Donnez un nom à la pause (par exemple « Récréation »).';
    if (!heureValide(debut) || !heureValide(fin)) return 'Indiquez l’heure de début et l’heure de fin.';
    if (enMinutes(fin) <= enMinutes(debut)) return 'L’heure de fin doit venir après l’heure de début.';
    if (enMinutes(debut) < enMinutes(HEURE_MIN) || enMinutes(fin) > enMinutes(HEURE_MAX)) return `Une pause se place entre ${HEURE_MIN} et ${HEURE_MAX}.`;
    if (!choisis.length) return 'Choisissez au moins un jour.';
    const autrePause = etat.pauses.find((x) => !mesIds.has(x.id) && choisis.includes(x.jour) && seCroisent(debut, fin, x.debut, x.fin));
    if (autrePause) return `Elle croise ${textePause(autrePause)}.`;
    const cours = etat.creneaux.filter((c) => choisis.includes(c.jour) && seCroisent(debut, fin, ...bornes(c.plage)));
    if (cours.length) {
      const liste = cours.slice(0, 3).map((c) => `${c.classe} (${c.jour.toLowerCase()} ${c.plage}, ${c.matiere})`).join(' ; ');
      return `Des cours sont déjà placés à ce moment : ${liste}${cours.length > 3 ? ` et ${cours.length - 3} autre${cours.length - 3 > 1 ? 's' : ''}` : ''}. Déplacez-les ou videz la journée d’abord.`;
    }
    return null;
  })();

  const enregistrer = () => {
    if (erreur) return;
    const nom = libelle.trim();
    const existantes = groupe?.pauses ?? [];
    existantes.forEach((x) => {
      if (!choisis.includes(x.jour)) return enlever('pauses', x.id, { operation: 'Suppression de pause', module: 'Emplois du temps', element: `${x.libelle}, ${x.jour}`, avant: `${x.debut} – ${x.fin}` });
      if (x.libelle !== nom || x.debut !== debut || x.fin !== fin)
        modifier('pauses', x.id, { libelle: nom, debut, fin }, { operation: 'Modification de pause', module: 'Emplois du temps', element: `${nom}, ${x.jour}`, avant: `${x.libelle}, ${x.debut} – ${x.fin}`, apres: `${nom}, ${debut} – ${fin}` });
    });
    choisis
      .filter((j) => !existantes.some((x) => x.jour === j))
      .forEach((jour) => ajouter('pauses', { jour, debut, fin, libelle: nom }, { operation: 'Ajout de pause', module: 'Emplois du temps', element: `${nom}, ${jour}`, apres: `${debut} – ${fin}` }));
    toast(groupe ? `Pause « ${nom} » modifiée.` : `Pause « ${nom} » ajoutée pour toutes les classes.`);
    onClose();
  };

  const basculer = (j: Creneau['jour']) => setChoisis(choisis.includes(j) ? choisis.filter((x) => x !== j) : jours.filter((x) => x === j || choisis.includes(x)));
  return (
    <Modal
      title={groupe ? 'Modifier la pause' : 'Ajouter une pause'}
      lead="Elle vaut pour toutes les classes de l’école."
      onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Annuler</Button><Button disabled={!!erreur} onClick={enregistrer}>{groupe ? 'Enregistrer' : 'Ajouter'}</Button></>}
    >
      <div className="space-y-4">
        <Champ label="Nom de la pause"><Saisie value={libelle} onChange={(e) => setLibelle(e.target.value)} placeholder="Récréation" maxLength={60} /></Champ>
        <Grille>
          <Champ label="Début"><Saisie type="time" value={debut} min={HEURE_MIN} max={HEURE_MAX} onChange={(e) => setDebut(e.target.value)} /></Champ>
          <Champ label="Fin"><Saisie type="time" value={fin} min={HEURE_MIN} max={HEURE_MAX} onChange={(e) => setFin(e.target.value)} /></Champ>
        </Grille>
        <fieldset>
          <legend className="field-label">Jours</legend>
          <div className="flex flex-wrap gap-2">
            {jours.map((j) => (
              <label key={j} className={cn('inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-xl px-3 text-sm font-semibold ring-1 ring-inset', choisis.includes(j) ? 'bg-brand-50 text-brand-900 ring-brand-300' : 'bg-white text-encre-doux ring-papier-ligne')}>
                <input type="checkbox" checked={choisis.includes(j)} onChange={() => basculer(j)} className="size-4 accent-brand-700" />{j}
              </label>
            ))}
          </div>
        </fieldset>
        {erreur && <Note ton="feutre">{erreur}</Note>}
      </div>
    </Modal>
  );
}
