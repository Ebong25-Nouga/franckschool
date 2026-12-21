import { ArrowLeft, Plus, Send, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Titre } from '@/components/espace';
import { Button, EmptyState, Modal, Pill, Table, Td, useToast } from '@/components/kit';
import { ErreurApi } from '@/lib/api';
import {
  creerEvaluation, enregistrerNotes, ETATS_RELEVE, evaluationsDe, mesReleves, notesDe, soumettreReleve, supprimerEvaluation, TYPES_EVALUATION, virgule,
  useSequences, type EvaluationServeur, type LigneReleve, type NoteEleve, type SequenceInfo, type TypeEvaluation,
} from '@/lib/notesServeur';
import { type Periode } from '@/lib/structureServeur';
import { cn } from '@/lib/utils';
import { Champ, dateFr, Liste, Saisie } from '../secretariat/commun';
import { t } from '@/lib/langue';

/* « Mes notes » de l'enseignant en mode serveur (branchement du lot 4a/4b). */

const erreur = (e: unknown, defaut: string) => (e instanceof ErreurApi ? e.premier : defaut);
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const LIBELLE_TYPE: Record<TypeEvaluation, string> = { interrogation: 'Interrogation', devoir: 'Devoir', composition: 'Composition', examen: 'Examen', autre: 'Autre' };

export function OngletsSequences({ sequences, choisie, onChoisir }: { sequences: Periode[]; choisie: number | null; onChoisir: (id: number) => void }) {
  return (
    <div role="tablist" aria-label={t('Séquence')} className="mb-5 flex flex-wrap gap-2">
      {sequences.map((s) => (
        <button key={s.id} type="button" role="tab" aria-selected={choisie === s.id} onClick={() => onChoisir(s.id)}
          className={cn('min-h-10 cursor-pointer rounded-xl px-3.5 text-sm font-semibold ring-1 ring-inset transition-colors', choisie === s.id ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-encre ring-papier-ligne hover:bg-papier')}>
          {t(s.libelle)}
        </button>
      ))}
    </div>
  );
}

export function MesNotesServeur() {
  const toast = useToast();
  const { sequences, choisie, setChoisie } = useSequences();
  const [lignes, setLignes] = useState<LigneReleve[] | null>(null);
  const [sequence, setSequence] = useState<SequenceInfo | null>(null);
  const [ouvert, setOuvert] = useState<LigneReleve | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (choisie === null) return;
    let actif = true;
    mesReleves(choisie).then((r) => { if (actif) { setLignes(r.data); setSequence(r.sequence); } })
      .catch((e: unknown) => { if (actif) { setLignes([]); toast(erreur(e, 'Relevés indisponibles.')); } });
    return () => { actif = false; };
  }, [choisie, version, toast]);

  const periode = sequences?.find((x) => x.id === choisie);
  if (ouvert && periode) return <FicheReleve ligne={ouvert} periode={periode} onRetour={() => { setOuvert(null); setVersion((v) => v + 1); }} />;

  const fenetre = sequence?.dates_saisie ? ` Saisie du ${dateFr(sequence.dates_saisie.debut)} au ${dateFr(sequence.dates_saisie.fin)}.` : '';
  return (
    <>
      <Titre titre={t('Mes notes')} texte={t('Créez vos évaluations, tapez les notes, puis envoyez-les à la direction.{fenetre}', { fenetre })} />
      {sequences === null ? <p className="text-sm text-encre-doux">{t('Chargement…')}</p> : sequences.length === 0 ? (
        <EmptyState icon={Send} title={t('Pas d’année en cours')} text="La direction doit d’abord ouvrir l’année scolaire et ses séquences." />
      ) : (
        <>
          <OngletsSequences sequences={sequences} choisie={choisie} onChoisir={setChoisie} />
          {sequence && !sequence.saisie_ouverte && <p className="mb-4 text-sm text-stylo-700">{t('La saisie de cette séquence est fermée : vous pouvez seulement lire vos notes.')}</p>}
          {lignes === null ? <p className="text-sm text-encre-doux">{t('Chargement…')}</p> : lignes.length === 0 ? (
            <EmptyState icon={Send} title={t('Aucune matière')} text="Aucune matière ne vous est confiée cette année." />
          ) : (
            <Table caption="Mes relevés de notes" head={['Classe', 'Matière', 'État', 'Notes', '']}>
              {lignes.map((l) => (
                <tr key={l.matiere.id}>
                  <Td className="font-semibold">{t(l.classe.nom)}</Td>
                  <Td>{t(l.matiere.nom)} <span className="text-encre-doux">{t('· coef.')} {l.matiere.coefficient}</span></Td>
                  <Td><Pill tone={ETATS_RELEVE[l.etat].ton}>{t(ETATS_RELEVE[l.etat].label)}</Pill>{l.commentaire && <span className="mt-1 block text-xs text-stylo-700">{t(l.commentaire)}</span>}</Td>
                  <Td className="chiffres">{l.notes_envoyees} {t('envoyées /')} {l.notes_attendues}</Td>
                  <Td className="text-right"><Button size="sm" variant="secondary" onClick={() => setOuvert(l)}>{t('Ouvrir')}</Button></Td>
                </tr>
              ))}
            </Table>
          )}
        </>
      )}
    </>
  );
}

function FicheReleve({ ligne, periode, onRetour }: { ligne: LigneReleve; periode: Periode; onRetour: () => void }) {
  const sequenceId = periode.id;
  const toast = useToast();
  const [evaluations, setEvaluations] = useState<EvaluationServeur[] | null>(null);
  const [ouverte, setOuverte] = useState<number | null>(null);
  const [ajout, setAjout] = useState(false);
  const [saisieOuverte, setSaisieOuverte] = useState(true);
  const [version, setVersion] = useState(0);
  const [occupe, setOccupe] = useState(false);
  const enCours = useRef(false);

  useEffect(() => {
    let actif = true;
    evaluationsDe(ligne.matiere.id, sequenceId).then((r) => {
      if (!actif) return;
      setEvaluations(r.data);
      setSaisieOuverte(r.sequence.saisie_ouverte);
      setOuverte((o) => (o !== null && r.data.some((e) => e.id === o) ? o : r.data[0]?.id ?? null));
    }).catch((e: unknown) => { if (actif) { setEvaluations([]); toast(erreur(e, 'Évaluations indisponibles.')); } });
    return () => { actif = false; };
  }, [ligne.matiere.id, sequenceId, version, toast]);

  // Relevé envoyé ou validé : plus d'ajout ni d'envoi (le serveur le refuserait).
  const envoye = !!evaluations?.length && evaluations.every((e) => ['soumise', 'validee', 'verrouillee'].includes(e.statut));
  const agir = async (action: () => Promise<string>, defaut: string) => {
    if (enCours.current) return;
    enCours.current = true; setOccupe(true);
    try { toast(await action()); setVersion((v) => v + 1); } catch (e) { toast(erreur(e, defaut)); } finally { enCours.current = false; setOccupe(false); }
  };

  return (
    <>
      <button type="button" onClick={onRetour} className="mb-3 inline-flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-brand-700"><ArrowLeft className="size-4" aria-hidden />{t('Mes notes')}</button>
      <Titre titre={`${ligne.matiere.nom} · ${ligne.classe.nom}`} texte={t('Une note envoyée ne change plus. Une case vide veut dire : pas encore noté.')}
        action={saisieOuverte && !envoye ? <div className="flex flex-wrap gap-2">
          <Button variant="secondary" icon={Plus} disabled={occupe} onClick={() => setAjout(true)}>{t('Ajouter une évaluation')}</Button>
          <Button icon={Send} disabled={occupe || !evaluations?.length} onClick={() => agir(async () => (await soumettreReleve(ligne.matiere.id, sequenceId)).message, 'Envoi impossible.')}>{t('Envoyer à la direction')}</Button>
        </div> : undefined} />
      {ligne.commentaire && <p className="mb-4 rounded-2xl bg-white px-4 py-3 text-sm text-stylo-700 shadow-feuille">{t('Correction demandée :')} {t(ligne.commentaire)}</p>}
      {evaluations === null ? <p className="text-sm text-encre-doux">{t('Chargement…')}</p> : evaluations.length === 0 ? (
        <EmptyState icon={Plus} title={t('Aucune évaluation')} text="Ajoutez une évaluation (devoir, interrogation…) pour taper les notes." />
      ) : (
        <div className="grid gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
          <ul className="space-y-2" aria-label={t('Évaluations')}>
            {evaluations.map((e) => (
              <li key={e.id} className="flex items-stretch gap-2">
                <button type="button" aria-pressed={ouverte === e.id} onClick={() => setOuverte(e.id)}
                  className={cn('flex-1 cursor-pointer rounded-2xl bg-white p-3 text-left shadow-feuille ring-1 ring-inset', ouverte === e.id ? 'ring-brand-700' : 'ring-transparent hover:ring-brand-300')}>
                  <span className="block font-semibold">{t(e.libelle)}</span>
                  <span className="block text-sm text-encre-doux chiffres">{t(LIBELLE_TYPE[e.type])} · {dateFr(e.date_evaluation)} {t('· sur')} {virgule(e.note_sur)}</span>
                  <span className="block text-sm text-encre-doux">{e.notes_saisies ?? 0} {t('notes')}</span>
                </button>
                {e.modifiable && saisieOuverte && (
                  <button type="button" aria-label={t('Supprimer {libelle}', { libelle: e.libelle })} disabled={occupe}
                    onClick={() => agir(async () => { await supprimerEvaluation(e.id); return 'Évaluation supprimée.'; }, 'Suppression impossible.')}
                    className="min-w-10 cursor-pointer rounded-xl text-encre-doux hover:text-stylo-700"><Trash2 className="mx-auto size-4" aria-hidden /></button>
                )}
              </li>
            ))}
          </ul>
          {ouverte !== null ? <FeuilleNotes key={`${ouverte}-${version}`} evaluationId={ouverte} lecture={!saisieOuverte} onEnregistre={() => setVersion((v) => v + 1)} /> : <p className="text-sm text-encre-doux">{t('Choisissez une évaluation.')}</p>}
        </div>
      )}
      {ajout && <NouvelleEvaluation matiereId={ligne.matiere.id} periode={periode} onClose={() => setAjout(false)} onCree={(id) => { setAjout(false); setOuverte(id); setVersion((v) => v + 1); }} />}
    </>
  );
}

function NouvelleEvaluation({ matiereId, periode, onClose, onCree }: { matiereId: number; periode: Periode; onClose: () => void; onCree: (id: number) => void }) {
  const toast = useToast();
  // Date proposée : aujourd'hui, ramenée dans la séquence (le serveur refuse une date hors séquence).
  const proposee = [periode.date_debut, iso(new Date()), periode.date_fin].sort()[1];
  const [f, setF] = useState({ type: 'devoir' as TypeEvaluation, libelle: '', date: proposee, sur: '20', poids: '1' });
  const [erreurs, setErreurs] = useState<Record<string, string>>({});
  const [occupe, setOccupe] = useState(false);
  const pret = f.libelle.trim() !== '' && f.date !== '' && Number(f.sur) >= 1 && Number(f.poids) > 0;

  const creer = async () => {
    if (occupe) return;
    setOccupe(true);
    try {
      const r = await creerEvaluation(matiereId, periode.id, { type: f.type, libelle: f.libelle.trim(), date_evaluation: f.date, note_sur: Number(f.sur), poids: Number(f.poids) });
      toast(t('Évaluation ajoutée.'));
      onCree(r.data.id);
    } catch (e) {
      if (e instanceof ErreurApi) setErreurs(Object.fromEntries(Object.entries(e.champs).map(([k, v]) => [k, v[0]])));
      toast(erreur(e, 'Ajout impossible.'));
    } finally { setOccupe(false); }
  };

  return (
    <Modal title={t('Ajouter une évaluation')} onClose={() => !occupe && onClose()} footer={<><Button variant="secondary" disabled={occupe} onClick={onClose}>{t('Annuler')}</Button><Button disabled={!pret || occupe} onClick={creer}>{t('Ajouter')}</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Champ label={t('Type')}><Liste value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as TypeEvaluation })} options={TYPES_EVALUATION.map((tv) => ({ value: tv, label: LIBELLE_TYPE[tv] }))} /></Champ>
        <Champ label={t('Nom')} erreur={t(erreurs.libelle)}><Saisie value={f.libelle} maxLength={100} placeholder={t('Exemple : Devoir 1')} onChange={(e) => setF({ ...f, libelle: e.target.value })} /></Champ>
        <Champ label={t('Date')} erreur={erreurs.date_evaluation ?? erreurs.sequence_id}><Saisie type="date" value={f.date} min={periode.date_debut} max={periode.date_fin} onChange={(e) => setF({ ...f, date: e.target.value })} /></Champ>
        <Champ label={t('Noté sur')} erreur={erreurs.note_sur}><Saisie type="number" min={1} max={100} value={f.sur} onChange={(e) => setF({ ...f, sur: e.target.value })} /></Champ>
        <Champ label={t('Poids')} aide={t('1 = normal, 2 = compte double.')} erreur={erreurs.poids}><Saisie type="number" min={0.25} max={10} step={0.25} value={f.poids} onChange={(e) => setF({ ...f, poids: e.target.value })} /></Champ>
      </div>
    </Modal>
  );
}

const lire = (v: string) => Number(v.trim().replace(',', '.'));

function FeuilleNotes({ evaluationId, lecture, onEnregistre }: { evaluationId: number; lecture: boolean; onEnregistre: () => void }) {
  const toast = useToast();
  const [evaluation, setEvaluation] = useState<EvaluationServeur | null>(null);
  const [eleves, setEleves] = useState<NoteEleve[]>([]);
  const [valeurs, setValeurs] = useState<Record<number, string>>({});
  const [occupe, setOccupe] = useState(false);

  const remplir = (d: { evaluation: EvaluationServeur; eleves: NoteEleve[] }) => {
    setEvaluation(d.evaluation);
    setEleves(d.eleves);
    setValeurs(Object.fromEntries(d.eleves.map((e) => [e.inscription_id, e.valeur === null ? '' : String(e.valeur).replace('.', ',')])));
  };
  useEffect(() => {
    let actif = true;
    notesDe(evaluationId).then((r) => actif && remplir(r.data)).catch((e: unknown) => actif && toast(erreur(e, 'Notes indisponibles.')));
    return () => { actif = false; };
  }, [evaluationId, toast]);

  if (!evaluation) return <p className="text-sm text-encre-doux">{t('Chargement…')}</p>;
  const fausse = (v: string) => v.trim() !== '' && !(/^\d+([.,]\d{1,2})?$/.test(v.trim()) && lire(v) <= evaluation.note_sur);
  const invalide = eleves.some((e) => !e.envoyee && fausse(valeurs[e.inscription_id] ?? ''));
  const modifiable = !lecture && evaluation.modifiable;

  const enregistrer = async () => {
    if (occupe) return;
    setOccupe(true);
    try {
      const notes = eleves.filter((e) => !e.envoyee).map((e) => {
        const v = (valeurs[e.inscription_id] ?? '').trim();
        return v === '' ? { inscription_id: e.inscription_id, statut: 'aucune' as const, valeur: null } : { inscription_id: e.inscription_id, statut: 'saisie' as const, valeur: lire(v) };
      });
      remplir((await enregistrerNotes(evaluationId, notes)).data);
      toast(t('Notes enregistrées. Pensez à les envoyer à la direction.'));
      onEnregistre();
    } catch (e) { toast(erreur(e, 'Enregistrement impossible.')); } finally { setOccupe(false); }
  };

  return (
    <section className="rounded-[22px] bg-white shadow-feuille" aria-label={t('Notes : {libelle}', { libelle: evaluation.libelle })}>
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-papier-ligne px-5 py-4 sm:px-6">
        <h2 className="font-display text-lg font-bold">{t(evaluation.libelle)} <span className="text-sm font-normal text-encre-doux">{t('· sur')} {virgule(evaluation.note_sur)} {t('· poids')} {virgule(evaluation.poids)}</span></h2>
        {evaluation.motif_rejet && <span className="text-sm text-stylo-700">{t('À corriger :')} {t(evaluation.motif_rejet)}</span>}
      </header>
      {eleves.length === 0 ? <p className="p-6 text-sm text-encre-doux">{t('Aucun élève dans cette classe.')}</p> : (
        <ul className="divide-y divide-papier-ligne">
          {eleves.map((e) => {
            const v = valeurs[e.inscription_id] ?? '';
            return (
              <li key={e.inscription_id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5 sm:px-6">
                <span className="font-semibold">{t(e.eleve.nom)} {t(e.eleve.prenom)}</span>
                <span className="flex items-center gap-2">
                  {e.envoyee ? <span className="chiffres font-semibold">{virgule(e.valeur)}</span> : (
                    <input inputMode="decimal" disabled={!modifiable} value={v} aria-label={t('Note de {nom} {prenom}', { nom: e.eleve.nom, prenom: e.eleve.prenom })} aria-invalid={fausse(v)}
                      onChange={(x) => setValeurs((o) => ({ ...o, [e.inscription_id]: x.target.value }))} className="field-input w-24 text-right chiffres" />
                  )}
                  <span className="text-sm text-encre-doux">/ {virgule(evaluation.note_sur)}</span>
                  {e.envoyee && <Pill tone="valide">{t('Envoyée')}</Pill>}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {modifiable && (
        <footer className="flex flex-wrap items-center justify-end gap-3 border-t border-papier-ligne px-5 py-4 sm:px-6">
          {invalide && <span className="text-sm text-stylo-700">{t('Chaque note est un nombre entre 0 et')} {virgule(evaluation.note_sur)}{t(', par exemple 12,5.')}</span>}
          <Button disabled={occupe || invalide} onClick={enregistrer}>{t('Enregistrer les notes')}</Button>
        </footer>
      )}
    </section>
  );
}
