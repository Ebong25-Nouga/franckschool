import { Check, Download, Eye, FileText, RotateCcw, Send, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Titre } from '@/components/espace';
import { Button, EmptyState, Modal, Pill, Segmented, Table, Td, useToast } from '@/components/kit';
import { ErreurApi, telechargerFichier } from '@/lib/api';
import {
  bulletin, bulletins, changerAppreciation, cheminPdfBulletin, cheminPdfClasse, corrigerReleve, detailReleve, ETATS_RELEVE, modeleBulletin, preparerBulletins,
  publierBulletins, releves, rouvrirReleve, useSequences, validerReleve, virgule,
  type BulletinDetail, type BulletinResume, type DetailReleve, type LigneReleve, type ModeleServeur,
} from '@/lib/notesServeur';
import { anneeActive, chargerAnnees, chargerClasses, type ClasseServeur, type Periode } from '@/lib/structureServeur';
import { OngletsSequences } from '../enseignant/MesNotesServeur';
import { DatesSaisieNotes } from './DatesSaisie';
import { Champ, dateFr, Liste, Saisie, useDroit } from './commun';

/* Relevés de notes, validation, bulletins et modèle de bulletin en mode serveur (branchement du lot 4). */

const erreur = (e: unknown, defaut: string) => (e instanceof ErreurApi ? e.premier : defaut);

function useClasses() {
  const [classes, setClasses] = useState<ClasseServeur[]>([]);
  useEffect(() => {
    let actif = true;
    chargerClasses().then((l) => actif && setClasses(l)).catch(() => actif && setClasses([]));
    return () => { actif = false; };
  }, []);
  return classes;
}

/** Une action à la fois ; message du serveur en cas de refus. */
function useAction(apres: () => void) {
  const toast = useToast();
  const [occupe, setOccupe] = useState(false);
  const enCours = useRef(false);
  const agir = async (action: () => Promise<string>, defaut: string) => {
    if (enCours.current) return;
    enCours.current = true; setOccupe(true);
    try { toast(await action()); apres(); } catch (e) { toast(erreur(e, defaut)); } finally { enCours.current = false; setOccupe(false); }
  };
  return { occupe, agir };
}

/* ---------------- Relevés (suivi de la saisie, validation par la direction) ---------------- */
export function RelevesServeur({ sansTitre = false }: { sansTitre?: boolean }) {
  const toast = useToast();
  const { sequences, choisie, setChoisie } = useSequences();
  const classes = useClasses();
  const [classe, setClasse] = useState('');
  const [lignes, setLignes] = useState<LigneReleve[] | null>(null);
  const [ouvert, setOuvert] = useState<LigneReleve | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (choisie === null) return;
    let actif = true;
    releves(choisie, classe ? Number(classe) : undefined).then((r) => actif && setLignes(r.data))
      .catch((e: unknown) => { if (actif) { setLignes([]); toast(erreur(e, 'Relevés indisponibles.')); } });
    return () => { actif = false; };
  }, [choisie, classe, version, toast]);

  return (
    <>
      {!sansTitre && <Titre titre="Notes et validation" texte="Vérifiez les notes envoyées par les enseignants, validez-les ou demandez une correction." />}
      {sequences === null ? <p className="text-sm text-encre-doux">Chargement…</p> : sequences.length === 0 ? (
        <EmptyState icon={FileText} title="Pas d’année en cours" text="Ouvrez d’abord l’année scolaire et ses séquences." />
      ) : (
        <>
          <OngletsSequences sequences={sequences} choisie={choisie} onChoisir={setChoisie} />
          <div className="mb-4 max-w-xs"><Champ label="Classe"><Liste value={classe} onChange={(e) => setClasse(e.target.value)} options={[{ value: '', label: 'Toutes' }, ...classes.map((c) => ({ value: String(c.id), label: c.nom }))]} /></Champ></div>
          {lignes === null ? <p className="text-sm text-encre-doux">Chargement…</p> : lignes.length === 0 ? (
            <EmptyState icon={FileText} title="Aucun relevé" text="Aucune matière pour ce choix." />
          ) : (
            <Table caption="Relevés de notes" head={['Classe', 'Matière', 'Enseignant', 'État', 'Notes', '']}>
              {lignes.map((l) => (
                <tr key={l.matiere.id}>
                  <Td className="font-semibold">{l.classe.nom}</Td>
                  <Td>{l.matiere.nom}</Td>
                  <Td>{l.enseignant?.nom ?? <span className="text-encre-doux">Aucun</span>}</Td>
                  <Td><Pill tone={ETATS_RELEVE[l.etat].ton}>{ETATS_RELEVE[l.etat].label}</Pill></Td>
                  <Td className="chiffres">{l.notes_envoyees} / {l.notes_attendues}</Td>
                  <Td className="text-right">{l.evaluations > 0 && <Button size="sm" variant="secondary" icon={Eye} onClick={() => setOuvert(l)}>Voir</Button>}</Td>
                </tr>
              ))}
            </Table>
          )}
        </>
      )}
      {ouvert && choisie !== null && <FicheReleve ligne={ouvert} sequenceId={choisie} onClose={() => setOuvert(null)} onChange={() => setVersion((v) => v + 1)} />}
    </>
  );
}

function FicheReleve({ ligne, sequenceId, onClose, onChange }: { ligne: LigneReleve; sequenceId: number; onClose: () => void; onChange: () => void }) {
  const toast = useToast();
  const peut = useDroit();
  const [d, setD] = useState<DetailReleve | null>(null);
  const [motif, setMotif] = useState<{ quoi: 'corriger' | 'rouvrir'; texte: string } | null>(null);
  const [version, setVersion] = useState(0);
  const { occupe, agir } = useAction(() => { onChange(); setVersion((v) => v + 1); setMotif(null); });

  useEffect(() => {
    let actif = true;
    detailReleve(ligne.matiere.id, sequenceId).then((r) => actif && setD(r)).catch((e: unknown) => actif && toast(erreur(e, 'Relevé indisponible.')));
    return () => { actif = false; };
  }, [ligne.matiere.id, sequenceId, version, toast]);

  const m = ligne.matiere.id;
  const actions = peut('notes.valider') && d && (d.etat === 'soumise' || d.etat === 'validee');
  const pied = (
    <>
      <Button variant="secondary" disabled={occupe} onClick={onClose}>Fermer</Button>
      {actions && d.etat === 'soumise' && <Button variant="secondary" icon={X} disabled={occupe} onClick={() => setMotif({ quoi: 'corriger', texte: '' })}>Demander une correction</Button>}
      {actions && d.etat === 'validee' && <Button variant="secondary" icon={RotateCcw} disabled={occupe} onClick={() => setMotif({ quoi: 'rouvrir', texte: '' })}>Rouvrir</Button>}
      {actions && d.etat === 'soumise' && <Button variant="success" icon={Check} disabled={occupe} onClick={() => agir(async () => (await validerReleve(m, sequenceId)).message, 'Validation impossible.')}>Valider</Button>}
    </>
  );

  return (
    <Modal width="max-w-4xl" title={`${ligne.matiere.nom} · ${ligne.classe.nom}`} lead={d ? ETATS_RELEVE[d.etat].label : undefined} onClose={() => !occupe && onClose()} footer={pied}>
      {!d ? <p className="text-sm text-encre-doux">Chargement…</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-encre-doux"><th className="py-2 pr-3 font-semibold">Élève</th>{d.evaluations.map((e) => <th key={e.id} className="px-2 py-2 text-right font-semibold">{e.libelle}<span className="block text-xs font-normal">sur {virgule(e.note_sur)}</span></th>)}</tr></thead>
            <tbody className="divide-y divide-papier-ligne">
              {d.eleves.map((el) => (
                <tr key={el.inscription_id}>
                  <td className="py-2 pr-3 font-semibold">{el.eleve.nom} {el.eleve.prenom}</td>
                  {d.evaluations.map((e) => { const n = el.notes.find((x) => x.evaluation_id === e.id); return <td key={e.id} className="px-2 py-2 text-right chiffres">{n ? virgule(n.valeur) : '—'}</td>; })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {motif && (
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <Champ label={motif.quoi === 'corriger' ? 'Que faut-il corriger ?' : 'Pourquoi rouvrir ?'} className="flex-1"><Saisie value={motif.texte} maxLength={500} onChange={(e) => setMotif({ ...motif, texte: e.target.value })} placeholder="Exemple : une note manque" /></Champ>
          <Button variant="danger" disabled={!motif.texte.trim() || occupe}
            onClick={() => agir(async () => (motif.quoi === 'corriger' ? await corrigerReleve(m, sequenceId, motif.texte.trim()) : await rouvrirReleve(m, sequenceId, motif.texte.trim())).message, 'Action impossible.')}>
            {motif.quoi === 'corriger' ? 'Renvoyer à l’enseignant' : 'Rouvrir le relevé'}
          </Button>
        </div>
      )}
    </Modal>
  );
}

/* ---------------- Bulletins ---------------- */
export function BulletinsServeur() {
  const toast = useToast();
  const peut = useDroit();
  const classes = useClasses();
  const [trimestres, setTrimestres] = useState<Periode[]>([]);
  const [f, setF] = useState({ classe: '', trimestre: '' });
  const [liste, setListe] = useState<{ brouillons: number; publies: number; data: BulletinResume[] } | null>(null);
  const [vu, setVu] = useState<number | null>(null);
  const [version, setVersion] = useState(0);
  const { occupe, agir } = useAction(() => setVersion((v) => v + 1));

  useEffect(() => {
    let actif = true;
    chargerAnnees().then((l) => {
      if (!actif) return;
      const t = anneeActive(l)?.trimestres ?? [];
      setTrimestres(t);
      setF((x) => ({ ...x, trimestre: x.trimestre || String(t[0]?.id ?? '') }));
    }).catch(() => actif && setTrimestres([]));
    return () => { actif = false; };
  }, []);
  const classeId = f.classe || String(classes[0]?.id ?? '');
  useEffect(() => {
    if (!classeId || !f.trimestre) return;
    let actif = true;
    setListe(null);
    bulletins(Number(classeId), Number(f.trimestre)).then((r) => actif && setListe(r))
      .catch((e: unknown) => { if (actif) { setListe(null); toast(erreur(e, 'Bulletins indisponibles.')); } });
    return () => { actif = false; };
  }, [classeId, f.trimestre, version, toast]);

  const c = Number(classeId);
  const t = Number(f.trimestre);
  const pdf = (statut: 'brouillon' | 'publie') => agir(async () => {
    const nom = classes.find((x) => x.id === c)?.nom ?? 'classe';
    await telechargerFichier(cheminPdfClasse(c, t, statut), `${statut === 'publie' ? 'Bulletins' : 'Brouillons'} ${nom}.pdf`, 'Le fichier');
    return 'Téléchargement lancé.';
  }, 'Téléchargement impossible.');

  return (
    <>
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Champ label="Classe" className="w-48"><Liste value={classeId} onChange={(e) => setF({ ...f, classe: e.target.value })} options={classes.map((x) => ({ value: String(x.id), label: x.nom }))} /></Champ>
        <Champ label="Trimestre" className="w-48"><Liste value={f.trimestre} onChange={(e) => setF({ ...f, trimestre: e.target.value })} options={trimestres.map((x) => ({ value: String(x.id), label: x.libelle }))} /></Champ>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" icon={FileText} disabled={occupe || !c || !t} onClick={() => agir(async () => (await preparerBulletins(c, t)).message, 'Préparation impossible.')}>Préparer les bulletins</Button>
          {peut('bulletins.publier') && <Button icon={Send} disabled={occupe || !liste?.brouillons} onClick={() => agir(async () => (await publierBulletins(c, t)).message, 'Publication impossible.')}>Publier aux parents</Button>}
          <Button variant="secondary" icon={Download} disabled={occupe || !(liste?.brouillons || liste?.publies)} onClick={() => pdf(liste?.brouillons ? 'brouillon' : 'publie')}>PDF de la classe</Button>
        </div>
      </div>
      {!liste ? <p className="text-sm text-encre-doux">Choisissez une classe et un trimestre.</p> : liste.data.length === 0 ? (
        <EmptyState icon={FileText} title="Aucun bulletin" text="Quand toutes les notes du trimestre sont validées, cliquez sur « Préparer les bulletins »." />
      ) : (
        <Table caption="Bulletins de la classe" head={['Rang', 'Élève', 'Moyenne', 'Statut', '']}>
          {liste.data.map((b) => (
            <tr key={b.id}>
              <Td className="chiffres">{b.rang ?? '—'}{b.ex_aequo ? ' ex' : ''} / {b.effectif_classe}</Td>
              <Td className="font-semibold">{b.eleve.nom} {b.eleve.prenom}</Td>
              <Td className="chiffres">{virgule(b.moyenne_generale)} / 20</Td>
              <Td>{b.statut === 'publie' ? <Pill tone="valide">Publié{b.publie_at ? ` le ${dateFr(b.publie_at)}` : ''}</Pill> : <Pill tone="feutre">Brouillon</Pill>}</Td>
              <Td className="text-right"><Button size="sm" variant="secondary" icon={Eye} onClick={() => setVu(b.id)}>Voir</Button></Td>
            </tr>
          ))}
        </Table>
      )}
      {vu !== null && <FicheBulletin id={vu} onClose={() => setVu(null)} onChange={() => setVersion((v) => v + 1)} />}
    </>
  );
}

function FicheBulletin({ id, onClose, onChange }: { id: number; onClose: () => void; onChange: () => void }) {
  const toast = useToast();
  const [b, setB] = useState<BulletinDetail | null>(null);
  const [appreciation, setAppreciation] = useState('');
  const { occupe, agir } = useAction(onChange);

  useEffect(() => {
    let actif = true;
    bulletin(id).then((r) => { if (actif) { setB(r.data); setAppreciation(r.data.appreciation ?? ''); } }).catch((e: unknown) => actif && toast(erreur(e, 'Bulletin indisponible.')));
    return () => { actif = false; };
  }, [id, toast]);

  const telecharger = () => b && agir(async () => { await telechargerFichier(cheminPdfBulletin(b.id), `Bulletin ${b.eleve.nom} ${b.eleve.prenom}.pdf`, 'Le bulletin'); return 'Téléchargement lancé.'; }, 'Téléchargement impossible.');
  const chiffres: [string, string][] = b ? [
    ['Moyenne', `${virgule(b.moyenne_generale)} / 20`], ['Rang', `${b.rang ?? '—'} / ${b.effectif_classe}`],
    ['Moyenne de la classe', virgule(b.classe_chiffres.moyenne)], ['Réussite', b.classe_chiffres.taux_reussite === null ? '—' : `${virgule(b.classe_chiffres.taux_reussite)} %`],
  ] : [];
  return (
    <Modal width="max-w-3xl" title={b ? `${b.eleve.nom} ${b.eleve.prenom}` : 'Bulletin'} lead={b ? `${b.classe.nom} · ${b.trimestre.libelle}` : undefined} onClose={() => !occupe && onClose()}
      footer={<><Button variant="secondary" disabled={occupe} onClick={onClose}>Fermer</Button><Button icon={Download} disabled={!b || occupe} onClick={telecharger}>PDF</Button></>}>
      {!b ? <p className="text-sm text-encre-doux">Chargement…</p> : (
        <>
          <dl className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {chiffres.map(([l, v]) => <div key={l} className="rounded-2xl bg-papier px-3 py-2"><dt className="text-xs text-encre-doux">{l}</dt><dd className="font-display font-bold chiffres">{v}</dd></div>)}
          </dl>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-encre-doux"><th className="py-2 pr-3 font-semibold">Matière</th><th className="px-2 text-right font-semibold">Coef.</th><th className="px-2 text-right font-semibold">Moyenne</th><th className="px-2 text-right font-semibold">Rang</th></tr></thead>
              <tbody className="divide-y divide-papier-ligne">
                {b.lignes.map((l) => (
                  <tr key={l.matiere}><td className="py-2 pr-3">{l.matiere}{l.professeur && <span className="block text-xs text-encre-doux">{l.professeur}</span>}</td><td className="px-2 text-right chiffres">{l.coefficient}</td><td className="px-2 text-right chiffres">{virgule(l.moyenne)}</td><td className="px-2 text-right chiffres">{l.rang ?? '—'}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          {b.annuel && <p className="mt-3 text-sm">Moyenne de l’année : <strong className="chiffres">{virgule(b.annuel.moyenne)}</strong>{b.annuel.decision_libelle ? ` · ${b.annuel.decision_libelle}` : ''}</p>}
          {b.statut === 'brouillon' ? (
            <div className="mt-4 flex flex-wrap items-end gap-3">
              <Champ label="Appréciation" className="flex-1"><Saisie value={appreciation} maxLength={255} onChange={(e) => setAppreciation(e.target.value)} placeholder="Exemple : bon trimestre, continuez" /></Champ>
              <Button variant="secondary" disabled={!appreciation.trim() || occupe} onClick={() => agir(async () => (await changerAppreciation(b.id, appreciation.trim())).message, 'Enregistrement impossible.')}>Enregistrer</Button>
            </div>
          ) : b.appreciation && <p className="mt-4 text-sm">Appréciation : {b.appreciation}</p>}
        </>
      )}
    </Modal>
  );
}

/* ---------------- Page « Notes et bulletins » (secrétariat) / « Résultats » (direction) ---------------- */
export function NotesBulletinsServeur({ direction = false }: { direction?: boolean }) {
  const peut = useDroit();
  const [onglet, setOnglet] = useState<'releves' | 'bulletins'>('bulletins');
  // Les relevés se lisent avec le droit « notes.valider » (direction) ; sans lui, seulement les bulletins.
  const releves = peut('notes.valider');
  return (
    <>
      <Titre titre={direction ? 'Résultats et bulletins' : 'Notes et bulletins'} texte={peut('bulletins.publier') ? 'Préparez les bulletins de chaque classe, vérifiez-les, puis publiez-les aux parents.' : 'Préparez les bulletins de chaque classe et vérifiez les appréciations. La direction les publie ensuite aux parents.'} />
      {!direction && peut('notes') && <DatesSaisieNotes className="mb-6" />}
      {releves && <div className="mb-5"><Segmented label="Onglet" value={onglet} onChange={setOnglet} options={[{ value: 'bulletins', label: 'Bulletins' }, { value: 'releves', label: 'Saisie des notes' }]} /></div>}
      {onglet === 'releves' && releves ? <RelevesServeur sansTitre /> : <BulletinsServeur />}
    </>
  );
}

/* ---------------- Modèle de bulletin : lecture seule (il est préparé par FRANCK SCHOOL) ---------------- */
export function ModeleBulletinServeur() {
  const [modele, setModele] = useState<ModeleServeur | null | undefined>(undefined);
  useEffect(() => {
    let actif = true;
    modeleBulletin().then((r) => actif && setModele(r.data)).catch(() => actif && setModele(null));
    return () => { actif = false; };
  }, []);
  return (
    <>
      <Titre titre="Modèle de bulletin" texte="Le modèle de vos bulletins est préparé par l’équipe FRANCK SCHOOL à partir de votre bulletin papier." />
      <section className="rounded-[22px] bg-white p-6 shadow-feuille">
        {modele === undefined ? <p className="text-sm text-encre-doux">Chargement…</p> : modele === null ? (
          <p className="text-sm">Aucun modèle personnalisé pour l’instant : vos bulletins utilisent le modèle standard FRANCK SCHOOL. Pour avoir votre propre modèle, envoyez une photo de votre bulletin papier à l’équipe.</p>
        ) : (
          <p className="text-sm">Votre modèle personnalisé est en place (version {modele.version}{modele.valide_at ? `, validé le ${dateFr(modele.valide_at)}` : ''}). Tous les bulletins PDF l’utilisent.</p>
        )}
      </section>
    </>
  );
}
