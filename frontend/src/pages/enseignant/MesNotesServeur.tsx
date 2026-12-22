import { ArrowLeft, Plus, Send, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { useAuth } from '@/auth';
import { Titre } from '@/components/espace';
import { Button, EmptyState, Modal, Pill, Table, Td, useToast } from '@/components/kit';
import { ErreurApi } from '@/lib/api';
import { abonnerBrouillons, appareilGarde, notesEnAttente, noteValide, oublierNotes, oublierSupprimees, proprietaireDe, relevesEnAttente, SaisieNotes, texteNote } from '@/lib/brouillon';
import {
  creerEvaluation, ETATS_RELEVE, evaluationsDe, mesReleves, soumettreReleve, supprimerEvaluation, TYPES_EVALUATION, virgule,
  useSequences, type EvaluationServeur, type LigneReleve, type SequenceInfo, type TypeEvaluation,
} from '@/lib/notesServeur';
import { type Periode } from '@/lib/structureServeur';
import { AttenteServeur } from '@/lib/serveur';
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
  const proprietaire = proprietaireDe(useAuth().session);
  const enAttente = useSyncExternalStore(abonnerBrouillons, () => relevesEnAttente(proprietaire));
  const { sequences, choisie, setChoisie } = useSequences();
  const [lignes, setLignes] = useState<LigneReleve[] | null>(null);
  const [sequence, setSequence] = useState<SequenceInfo | null>(null);
  const [panne, setPanne] = useState('');
  const [ouvert, setOuvert] = useState<LigneReleve | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (choisie === null) return;
    let actif = true;
    mesReleves(choisie).then((r) => { if (actif) { setLignes(r.data); setSequence(r.sequence); setPanne(''); } })
      .catch((e: unknown) => { if (actif) setPanne(erreur(e, 'Relevés indisponibles.')); });
    return () => { actif = false; };
  }, [choisie, version]);

  const periode = sequences?.find((x) => x.id === choisie);
  if (ouvert && periode) return <FicheReleve ligne={ouvert} periode={periode} onRetour={() => { setOuvert(null); setVersion((v) => v + 1); }} />;

  const fenetre = sequence?.dates_saisie ? ` Saisie du ${dateFr(sequence.dates_saisie.debut)} au ${dateFr(sequence.dates_saisie.fin)}.` : '';
  return (
    <>
      <Titre titre={t('Mes notes')} texte={t('Créez vos évaluations, tapez les notes, puis envoyez-les à la direction.{fenetre}', { fenetre })} />
      {enAttente && <p role="status" className="mb-4 rounded-2xl bg-white px-4 py-3 text-sm text-stylo-700 shadow-feuille">{t('Des notes gardées sur cet appareil ne sont pas encore enregistrées. Ouvrez : {releves}', { releves: enAttente })}</p>}
      {sequences === null ? <p className="text-sm text-encre-doux">{t('Chargement…')}</p> : sequences.length === 0 ? (
        <EmptyState icon={Send} title={t('Pas d’année en cours')} text="La direction doit d’abord ouvrir l’année scolaire et ses séquences." />
      ) : (
        <>
          <OngletsSequences sequences={sequences} choisie={choisie} onChoisir={setChoisie} />
          {sequence && !sequence.saisie_ouverte && <p className="mb-4 text-sm text-stylo-700">{t('La saisie de cette séquence est fermée : vous pouvez seulement lire vos notes.')}</p>}
          {panne || lignes === null ? <AttenteServeur donnees={null} erreur={panne} recharger={() => setVersion((v) => v + 1)}>{() => null}</AttenteServeur> : lignes.length === 0 ? (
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
  const proprietaire = proprietaireDe(useAuth().session);
  const libelle = `${ligne.matiere.nom} · ${ligne.classe.nom} · ${periode.libelle}`;
  /** Enregistre la feuille ouverte ; false s'il reste une note fausse ou sans réponse du serveur. */
  const sauver = useRef<(() => Promise<boolean>) | null>(null);
  const [evaluations, setEvaluations] = useState<EvaluationServeur[] | null>(null);
  const [panne, setPanne] = useState('');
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
      oublierSupprimees(proprietaire, libelle, r.data.map((e) => e.id));
      setPanne('');
      setSaisieOuverte(r.sequence.saisie_ouverte);
      setOuverte((o) => (o !== null && r.data.some((e) => e.id === o) ? o : r.data[0]?.id ?? null));
    }).catch((e: unknown) => { if (actif) setPanne(erreur(e, 'Évaluations indisponibles.')); });
    return () => { actif = false; };
  }, [ligne.matiere.id, sequenceId, version, proprietaire, libelle]);

  // Relevé envoyé ou validé : plus d'ajout ni d'envoi (le serveur le refuserait).
  const envoye = !!evaluations?.length && evaluations.every((e) => ['soumise', 'validee', 'verrouillee'].includes(e.statut));
  const agir = async (action: () => Promise<string>, defaut: string) => {
    if (enCours.current) return;
    enCours.current = true; setOccupe(true);
    try { toast(await action()); setVersion((v) => v + 1); } catch (e) { toast(erreur(e, defaut)); } finally { enCours.current = false; setOccupe(false); }
  };

  /** Une note envoyée ne change plus : tout ce qui est tapé est d'abord enregistré, sinon rien ne part. */
  const envoyer = async () => {
    const complet = (await sauver.current?.()) ?? true;
    const oubliee = evaluations?.find((e) => e.modifiable && notesEnAttente(proprietaire, e.id));
    if (!complet || oubliee) throw new ErreurApi(t('Rien n’est envoyé : des notes ne sont pas encore enregistrées. Regardez le message de la feuille de notes, puis réessayez.'), 0);
    return (await soumettreReleve(ligne.matiere.id, sequenceId)).message;
  };

  return (
    <>
      <button type="button" onClick={onRetour} className="mb-3 inline-flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-brand-700"><ArrowLeft className="size-4" aria-hidden />{t('Mes notes')}</button>
      <Titre titre={`${ligne.matiere.nom} · ${ligne.classe.nom}`} texte={t('Une note envoyée ne change plus. Une case vide veut dire : pas encore noté.')}
        action={saisieOuverte && !envoye ? <div className="flex flex-wrap gap-2">
          <Button variant="secondary" icon={Plus} disabled={occupe} onClick={() => setAjout(true)}>{t('Ajouter une évaluation')}</Button>
          <Button icon={Send} disabled={occupe || !evaluations?.length} onClick={() => agir(envoyer, 'Envoi impossible.')}>{t('Envoyer à la direction')}</Button>
        </div> : undefined} />
      {ligne.commentaire && <p className="mb-4 rounded-2xl bg-white px-4 py-3 text-sm text-stylo-700 shadow-feuille">{t('Correction demandée :')} {t(ligne.commentaire)}</p>}
      {panne || evaluations === null ? <AttenteServeur donnees={null} erreur={panne} recharger={() => setVersion((v) => v + 1)}>{() => null}</AttenteServeur> : evaluations.length === 0 ? (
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
                    onClick={() => agir(async () => { await supprimerEvaluation(e.id); oublierNotes(proprietaire, e.id); return 'Évaluation supprimée.'; }, 'Suppression impossible.')}
                    className="min-w-10 cursor-pointer rounded-xl text-encre-doux hover:text-stylo-700"><Trash2 className="mx-auto size-4" aria-hidden /></button>
                )}
              </li>
            ))}
          </ul>
          {ouverte !== null ? <FeuilleNotes key={`${ouverte}-${version}`} evaluationId={ouverte} libelle={libelle} lecture={!saisieOuverte} gele={occupe} sauver={sauver}
            onNombre={(n) => setEvaluations((l) => l?.map((e) => (e.id === ouverte && e.notes_saisies !== n ? { ...e, notes_saisies: n } : e)) ?? null)} /> : <p className="text-sm text-encre-doux">{t('Choisissez une évaluation.')}</p>}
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

function FeuilleNotes({ evaluationId, libelle, lecture, gele, sauver, onNombre }: {
  evaluationId: number; libelle: string; lecture: boolean; gele: boolean; sauver: RefObject<(() => Promise<boolean>) | null>; onNombre: (n: number) => void;
}) {
  const toast = useToast();
  const { session } = useAuth();
  const [panne, setPanne] = useState('');
  const [tour, setTour] = useState(0);
  const [saisie] = useState(() => new SaisieNotes({ proprietaire: proprietaireDe(session), evaluationId, libelle, lecture }));
  const { evaluation, eleves, textes, ecartees, envoi, probleme } = useSyncExternalStore(saisie.abonner, saisie.lireVue);

  useEffect(() => {
    let actif = true;
    sauver.current = saisie.sauver;
    saisie.ouvrir().then(() => actif && setPanne('')).catch((e: unknown) => actif && setPanne(erreur(e, 'Notes indisponibles.')));
    return () => { actif = false; if (sauver.current === saisie.sauver) sauver.current = null; saisie.fermer(); };
  }, [saisie, sauver, tour]);
  const nombre = evaluation ? eleves.filter((e) => e.statut !== null).length : null;
  const surNombre = useRef(onNombre);
  useEffect(() => { surNombre.current = onNombre; });
  useEffect(() => { if (nombre !== null) surNombre.current(nombre); }, [nombre]);

  if (!evaluation) return <AttenteServeur donnees={null} erreur={panne} recharger={() => setTour((x) => x + 1)}>{() => null}</AttenteServeur>;
  const texteDe = (e: (typeof eleves)[number]) => textes[e.inscription_id] ?? texteNote(e.valeur);
  const fausse = (v: string) => !noteValide(v, evaluation.note_sur);
  const invalide = eleves.some((e) => !e.envoyee && fausse(texteDe(e)));
  const modifiable = saisie.modifiable;
  const enAttente = saisie.enAttente;

  const enregistrer = async () => { if (await saisie.sauver()) toast(t('Notes enregistrées. Pensez à les envoyer à la direction.')); };
  const gardees = appareilGarde() ? t('Vos notes sont gardées sur cet appareil.') : t('Ne fermez pas cette page : cet appareil ne peut pas garder vos notes.');
  const etat = envoi ? t('Enregistrement…')
    : probleme === 'reseau' ? `${t('Pas de connexion.')} ${gardees} ${t('Nouvel essai tout seul dans quelques secondes.')}`
    : probleme !== null ? `${t(probleme)} ${enAttente ? gardees : ''}`
    : enAttente ? (invalide ? gardees : t('Enregistrement dans un instant…')) : nombre ? t('Tout est enregistré.') : '';

  return (
    <section className="rounded-[22px] bg-white shadow-feuille" aria-label={t('Notes : {libelle}', { libelle: evaluation.libelle })}>
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-papier-ligne px-5 py-4 sm:px-6">
        <h2 className="font-display text-lg font-bold">{t(evaluation.libelle)} <span className="text-sm font-normal text-encre-doux">{t('· sur')} {virgule(evaluation.note_sur)} {t('· poids')} {virgule(evaluation.poids)}</span></h2>
        {evaluation.motif_rejet && <span className="text-sm text-stylo-700">{t('À corriger :')} {t(evaluation.motif_rejet)}</span>}
      </header>
      {ecartees.length > 0 && (
        <div role="alert" className="border-b border-papier-ligne bg-stylo-50 px-5 py-4 text-sm text-stylo-700 sm:px-6">
          <p>{t('Ces notes tapées sur cet appareil n’ont pas été enregistrées : la note est déjà envoyée, elle a changé ailleurs ou la saisie est fermée.')}</p>
          <p className="mt-1 font-semibold chiffres">{ecartees.map((x) => `${x.nom || t('Élève parti de la classe')} : ${x.texte.trim() || t('case vide')}`).join(' · ')}</p>
          <Button size="sm" variant="secondary" className="mt-2" onClick={saisie.effacerEcartees}>{t('J’ai noté, effacer ce message')}</Button>
        </div>
      )}
      {eleves.length === 0 ? <p className="p-6 text-sm text-encre-doux">{t('Aucun élève dans cette classe.')}</p> : (
        <ul className="divide-y divide-papier-ligne">
          {eleves.map((e) => {
            const v = texteDe(e);
            return (
              <li key={e.inscription_id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5 sm:px-6">
                <span className="font-semibold">{t(e.eleve.nom)} {t(e.eleve.prenom)}</span>
                <span className="flex items-center gap-2">
                  {e.envoyee ? <span className="chiffres font-semibold">{virgule(e.valeur)}</span> : (
                    <input inputMode="decimal" disabled={!modifiable || gele} value={v} aria-label={t('Note de {nom} {prenom}', { nom: e.eleve.nom, prenom: e.eleve.prenom })} aria-invalid={fausse(v)}
                      onFocus={() => saisie.entrer(e.inscription_id)} onBlur={() => saisie.quitter(e.inscription_id)} onChange={(x) => saisie.changer(e.inscription_id, x.target.value)} className="field-input w-24 text-right chiffres" />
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
        <footer className="sticky bottom-0 flex flex-wrap items-center justify-end gap-3 rounded-b-[22px] border-t border-papier-ligne bg-white px-5 py-4 sm:px-6">
          <span role="status" className={cn('mr-auto text-sm', probleme ? 'text-stylo-700' : 'text-encre-doux')}>{etat}</span>
          {invalide && <span className="text-sm text-stylo-700">{t('Chaque note est un nombre entre 0 et')} {virgule(evaluation.note_sur)}{t(', par exemple 12,5.')}</span>}
          <Button disabled={envoi || gele || invalide} onClick={enregistrer}>{t('Enregistrer les notes')}</Button>
        </footer>
      )}
    </section>
  );
}
