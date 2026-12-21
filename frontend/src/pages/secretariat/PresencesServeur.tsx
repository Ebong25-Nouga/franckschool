import { CalendarCheck2, Check, Paperclip, Plus, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Titre } from '@/components/espace';
import { Button, EmptyState, Modal, Pill, Segmented, Table, Td, useToast } from '@/components/kit';
import { ErreurApi, telechargerFichier } from '@/lib/api';
import { chargerInscriptions, type InscriptionServeur } from '@/lib/elevesServeur';
import {
  accepterJustification, chargerAbsences, chargerJustifications, cheminPiece, justifierAbsence, refuserJustification, saisirAbsence, suiviAppels,
  type AbsenceServeur, type JustificationServeur, type SuiviAppel,
} from '@/lib/presencesServeur';
import { chargerClasses, type ClasseServeur } from '@/lib/structureServeur';
import { Champ, dateFr, Grille, Liste, Note, Saisie } from './commun';
import { t } from '@/lib/langue';

/* Absences, justifications des parents et suivi des appels en mode serveur (branchement du lot 3b/3c). */

const erreur = (e: unknown, defaut: string) => (e instanceof ErreurApi ? e.premier : defaut);
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const aujourdhui = () => iso(new Date());
const ilYa = (jours: number) => iso(new Date(Date.now() - jours * 86_400_000));
const STATUT: Record<AbsenceServeur['statut'], { label: string; ton: 'stylo' | 'feutre' | 'valide' }> = {
  non_justifiee: { label: 'Non justifiée', ton: 'stylo' }, en_attente: { label: 'Justificatif à vérifier', ton: 'feutre' }, justifiee: { label: 'Justifiée', ton: 'valide' },
};

/* ---------------- Absences et retards ---------------- */
export function AbsencesServeur() {
  const toast = useToast();
  const [onglet, setOnglet] = useState<'liste' | 'justifications'>('liste');
  const [classes, setClasses] = useState<ClasseServeur[]>([]);
  const [f, setF] = useState({ du: ilYa(7), au: aujourdhui(), classe: '', statut: '', type: '' });
  const [liste, setListe] = useState<AbsenceServeur[]>([]);
  const [version, setVersion] = useState(0);
  const [saisie, setSaisie] = useState(false);
  const [aJustifier, setAJustifier] = useState<AbsenceServeur | null>(null);

  useEffect(() => {
    let actif = true;
    chargerClasses().then((l) => actif && setClasses(l)).catch(() => actif && setClasses([]));
    return () => { actif = false; };
  }, []);
  useEffect(() => {
    if (!f.du || !f.au) return;
    let actif = true;
    chargerAbsences({ du: f.du, au: f.au, classe_id: f.classe ? Number(f.classe) : undefined, statut: f.statut, type: f.type })
      .then((r) => actif && setListe(r.data))
      .catch((e: unknown) => actif && toast(erreur(e, 'Absences indisponibles.')));
    return () => { actif = false; };
  }, [f, version, toast]);

  const recharger = () => setVersion((v) => v + 1);
  return (
    <>
      <Titre titre={t('Absences et retards')} texte={t('Les absences de l’appel arrivent ici. Ajoutez une absence signalée au secrétariat ou justifiez-la.')} action={<Button icon={Plus} onClick={() => setSaisie(true)}>{t('Saisir une absence')}</Button>} />
      <div className="mb-5"><Segmented label={t('Onglet')} value={onglet} onChange={setOnglet} options={[{ value: 'liste', label: 'Absences et retards' }, { value: 'justifications', label: 'Justifications des parents' }]} /></div>
      {onglet === 'justifications' ? <Justifications onChange={recharger} /> : (
        <section className="rounded-[22px] bg-white shadow-feuille">
          <div className="grid gap-4 p-5 sm:grid-cols-2 sm:p-6 lg:grid-cols-5">
            <Champ label={t('Du')}><Saisie type="date" value={f.du} onChange={(e) => setF({ ...f, du: e.target.value })} /></Champ>
            <Champ label={t('Au')}><Saisie type="date" value={f.au} onChange={(e) => setF({ ...f, au: e.target.value })} /></Champ>
            <Champ label={t('Classe')}><Liste value={f.classe} onChange={(e) => setF({ ...f, classe: e.target.value })} options={[{ value: '', label: 'Toutes' }, ...classes.map((c) => ({ value: String(c.id), label: c.nom }))]} /></Champ>
            <Champ label={t('Type')}><Liste value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} options={[{ value: '', label: 'Tous' }, { value: 'absence', label: 'Absences' }, { value: 'retard', label: 'Retards' }]} /></Champ>
            <Champ label={t('Statut')}><Liste value={f.statut} onChange={(e) => setF({ ...f, statut: e.target.value })} options={[{ value: '', label: 'Tous' }, ...Object.entries(STATUT).map(([value, s]) => ({ value, label: s.label }))]} /></Champ>
          </div>
          {liste.length === 0 ? <EmptyState icon={CalendarCheck2} title={t('Aucune absence')} text="Aucune absence ni retard sur cette période." /> : (
            <Table caption="Absences et retards" head={['Élève', 'Quand', 'Type', 'Statut', { label: 'Action', sr: true }]} minWidth={820}>
              {liste.map((a) => (
                <tr key={a.id}>
                  <Td><p className="font-semibold">{t(a.eleve.nom)} {t(a.eleve.prenom)}</p><p className="text-xs text-encre-doux">{t(a.classe.nom)}</p></Td>
                  <Td>{dateFr(a.date_absence)}<p className="text-xs text-encre-doux chiffres">{a.heure_debut ? `${a.heure_debut}${a.heure_fin ? ` – ${a.heure_fin}` : ''}` : t('Journée')}{a.matiere ? ` · ${a.matiere}` : ''}</p></Td>
                  <Td>{a.type === 'retard' ? t('Retard · {duree_minutes} min', { duree_minutes: String(a.duree_minutes) }) : t('Absence')}{a.depuis_appel && <p className="text-xs text-encre-doux">{t('Depuis l’appel')}</p>}</Td>
                  <Td><Pill tone={STATUT[a.statut].ton}>{t(STATUT[a.statut].label)}</Pill>{a.motif && <p className="text-xs text-encre-doux">{t(a.motif)}</p>}</Td>
                  <Td className="text-right">{a.statut !== 'justifiee' && <Button size="sm" variant="secondary" onClick={() => setAJustifier(a)}>{t('Justifier')}</Button>}</Td>
                </tr>
              ))}
            </Table>
          )}
        </section>
      )}
      {saisie && <SaisieAbsence classes={classes} onClose={() => setSaisie(false)} onFait={(m) => { setSaisie(false); toast(t(m)); recharger(); }} />}
      {aJustifier && <Justifier a={aJustifier} onClose={() => setAJustifier(null)} onFait={(m) => { setAJustifier(null); toast(t(m)); recharger(); }} />}
    </>
  );
}

function SaisieAbsence({ classes, onClose, onFait }: { classes: ClasseServeur[]; onClose: () => void; onFait: (m: string) => void }) {
  const toast = useToast();
  const envoi = useRef(false);
  const [occupe, setOccupe] = useState(false);
  const [choixClasse, setClasse] = useState('');
  const classe = choixClasse || String(classes[0]?.id ?? '');
  const [eleves, setEleves] = useState<InscriptionServeur[]>([]);
  const [f, setF] = useState({ inscription: '', type: 'absence' as 'absence' | 'retard', date: aujourdhui(), debut: '', fin: '', minutes: '15', motif: '' });

  useEffect(() => {
    if (!classe) return;
    let actif = true;
    setEleves([]);
    setF((x) => ({ ...x, inscription: '' }));
    // 200 = maximum du serveur ; une classe en compte au plus 120
    chargerInscriptions({ classe_id: Number(classe), statut: 'active', page: 1, par_page: 200 })
      .then((r) => { if (actif) { setEleves(r.data); setF((x) => ({ ...x, inscription: String(r.data[0]?.id ?? '') })); } })
      .catch((e: unknown) => actif && toast(erreur(e, 'Élèves indisponibles.')));
    return () => { actif = false; };
  }, [classe, toast]);

  const pret = f.inscription && f.date && (f.type === 'absence' || Number(f.minutes) >= 1);
  const enregistrer = async () => {
    if (envoi.current || !pret) return;
    envoi.current = true;
    setOccupe(true);
    try {
      await saisirAbsence({
        inscription_id: Number(f.inscription), type: f.type, date_absence: f.date,
        heure_debut: f.debut || null, heure_fin: f.type === 'absence' ? f.fin || null : null,
        duree_minutes: f.type === 'retard' ? Number(f.minutes) : null, motif: f.motif.trim() || null,
      });
      onFait(f.type === 'retard' ? 'Retard enregistré.' : 'Absence enregistrée.');
    } catch (e) {
      toast(erreur(e, 'L’absence n’a pas été enregistrée.'));
    } finally {
      envoi.current = false;
      setOccupe(false);
    }
  };
  return (
    <Modal title={t('Saisir une absence ou un retard')} onClose={() => !occupe && onClose()} footer={<><Button variant="secondary" disabled={occupe} onClick={onClose}>{t('Annuler')}</Button><Button disabled={!pret || occupe} onClick={enregistrer}>{t('Enregistrer')}</Button></>}>
      <Grille>
        <Champ label={t('Classe')}><Liste value={classe} onChange={(e) => setClasse(e.target.value)} options={classes.map((c) => ({ value: String(c.id), label: c.nom }))} /></Champ>
        <Champ label={t('Élève')}><Liste value={f.inscription} onChange={(e) => setF({ ...f, inscription: e.target.value })} options={eleves.length ? eleves.map((i) => ({ value: String(i.id), label: `${i.eleve.nom} ${i.eleve.prenom}` })) : [{ value: '', label: 'Aucun élève' }]} /></Champ>
        <Champ label={t('Type')}><Liste value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as 'absence' | 'retard' })} options={[{ value: 'absence', label: 'Absence' }, { value: 'retard', label: 'Retard' }]} /></Champ>
        <Champ label={t('Date')}><Saisie type="date" value={f.date} max={aujourdhui()} onChange={(e) => setF({ ...f, date: e.target.value })} /></Champ>
        <Champ label={f.type === 'retard' ? t('Heure d’arrivée prévue (facultatif)') : t('De (facultatif)')}><Saisie type="time" value={f.debut} onChange={(e) => setF({ ...f, debut: e.target.value })} /></Champ>
        {f.type === 'absence'
          ? <Champ label={t('À (facultatif)')}><Saisie type="time" value={f.fin} onChange={(e) => setF({ ...f, fin: e.target.value })} /></Champ>
          : <Champ label={t('Retard (minutes)')}><Saisie type="number" min={1} max={840} value={f.minutes} onChange={(e) => setF({ ...f, minutes: e.target.value })} /></Champ>}
        <Champ label={t('Motif (facultatif)')} className="sm:col-span-2"><Saisie value={f.motif} onChange={(e) => setF({ ...f, motif: e.target.value })} maxLength={500} placeholder={t('Exemple : rendez-vous médical')} /></Champ>
      </Grille>
      <p className="mt-3 text-[13px] text-encre-doux">{t('Sans heures, l’absence vaut pour la journée.')}</p>
    </Modal>
  );
}

function Justifier({ a, onClose, onFait }: { a: AbsenceServeur; onClose: () => void; onFait: (m: string) => void }) {
  const toast = useToast();
  const envoi = useRef(false);
  const [occupe, setOccupe] = useState(false);
  const [motif, setMotif] = useState('');
  const valider = async () => {
    if (envoi.current || !motif.trim()) return;
    envoi.current = true;
    setOccupe(true);
    try {
      await justifierAbsence(a.id, motif.trim());
      onFait('Absence justifiée.');
    } catch (e) {
      toast(erreur(e, 'L’absence n’a pas été justifiée.'));
    } finally {
      envoi.current = false;
      setOccupe(false);
    }
  };
  return (
    <Modal title={t('Justifier')} lead={`${a.eleve.nom} ${a.eleve.prenom} · ${dateFr(a.date_absence)}`} onClose={() => !occupe && onClose()} footer={<><Button variant="secondary" disabled={occupe} onClick={onClose}>{t('Annuler')}</Button><Button variant="success" disabled={!motif.trim() || occupe} onClick={valider}>{t('Justifier')}</Button></>}>
      <Champ label={t('Motif')}><Saisie value={motif} onChange={(e) => setMotif(e.target.value)} maxLength={500} placeholder={t('Exemple : maladie, certificat apporté')} /></Champ>
    </Modal>
  );
}

function Justifications({ onChange }: { onChange: () => void }) {
  const toast = useToast();
  const [liste, setListe] = useState<(JustificationServeur & { absence: AbsenceServeur; parent: string })[] | null>(null);
  const [version, setVersion] = useState(0);
  const [refus, setRefus] = useState<number | null>(null);
  const [motif, setMotif] = useState('');
  const [occupe, setOccupe] = useState(false);

  useEffect(() => {
    let actif = true;
    chargerJustifications().then((r) => actif && setListe(r.data)).catch((e: unknown) => { if (actif) { setListe([]); toast(erreur(e, 'Justifications indisponibles.')); } });
    return () => { actif = false; };
  }, [version, toast]);

  const agir = async (action: () => Promise<unknown>, message: string) => {
    if (occupe) return;
    setOccupe(true);
    try {
      await action();
      toast(t(message));
      setRefus(null);
      setMotif('');
      setVersion((v) => v + 1);
      onChange();
    } catch (e) {
      toast(erreur(e, 'La réponse n’a pas été enregistrée.'));
    } finally {
      setOccupe(false);
    }
  };

  if (!liste) return <p className="text-sm text-encre-doux">{t('Chargement…')}</p>;
  if (liste.length === 0) return <section className="rounded-[22px] bg-white shadow-feuille"><EmptyState icon={Check} title={t('Rien à vérifier')} text="Aucune justification de parent n’attend de réponse." /></section>;
  return (
    <div className="space-y-3">
      {liste.map((j) => (
        <article key={j.id} className="rounded-2xl bg-white p-5 shadow-feuille">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-semibold">{t(j.absence.eleve.nom)} {t(j.absence.eleve.prenom)} · {t(j.absence.classe.nom)}</p>
              <p className="text-sm text-encre-doux">{j.absence.type === 'retard' ? t('Retard') : t('Absence')} {t('du')} {dateFr(j.absence.date_absence)} {t('· envoyé par')} {t(j.parent)}</p>
              <p className="mt-2 text-sm"><b>{t(j.libelle_motif)}</b>{j.message ? ` — ${j.message}` : ''}</p>
              {j.piece_jointe && (
                <button type="button" className="mt-2 inline-flex cursor-pointer items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline" onClick={() => telechargerFichier(cheminPiece(j.id), j.piece_jointe!.nom, 'La pièce jointe').catch((e: unknown) => toast(erreur(e, 'Téléchargement impossible.')))}>
                  <Paperclip className="size-4" aria-hidden />{t(j.piece_jointe.nom)}
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" icon={X} disabled={occupe} onClick={() => { setRefus(j.id); setMotif(''); }}>{t('Refuser')}</Button>
              <Button size="sm" variant="success" icon={Check} disabled={occupe} onClick={() => agir(() => accepterJustification(j.id), 'Justification acceptée. Le parent est prévenu.')}>{t('Accepter')}</Button>
            </div>
          </div>
          {refus === j.id && (
            <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-end">
              <Champ label={t('Pourquoi refuser ?')} className="flex-1"><Saisie value={motif} onChange={(e) => setMotif(e.target.value)} maxLength={255} placeholder={t('Exemple : certificat illisible')} /></Champ>
              <Button variant="danger" disabled={!motif.trim() || occupe} onClick={() => agir(() => refuserJustification(j.id, motif.trim()), 'Justification refusée. Le parent est prévenu.')}>{t('Confirmer le refus')}</Button>
            </div>
          )}
        </article>
      ))}
    </div>
  );
}

/* ---------------- Suivi des appels ---------------- */
export function SuiviAppelsServeur({ classe }: { classe?: string }) {
  const toast = useToast();
  const [date, setDate] = useState(aujourdhui());
  const [liste, setListe] = useState<SuiviAppel[] | null>(null);
  // Titulaire : seulement sa classe principale, en consultation.
  const chemin = classe ? '/enseignant/classe-principale/appels' : '/suivi-appels';

  useEffect(() => {
    if (!date) return;
    let actif = true;
    suiviAppels(date, chemin).then((r) => actif && setListe(r.data)).catch((e: unknown) => { if (actif) { setListe([]); toast(erreur(e, 'Suivi indisponible.')); } });
    return () => { actif = false; };
  }, [date, chemin, toast]);

  const faits = liste?.filter((c) => c.appel).length ?? 0;
  return (
    <>
      <Titre titre={classe ? t('Appels de la {classe}', { classe }) : t('Appels des enseignants')} texte={t('Pour chaque cours du jour : l’appel est-il fait, et combien d’absents et de retards.')} />
      <div className="mb-4 flex flex-wrap items-end gap-4">
        <Champ label={t('Jour')} className="w-48"><Saisie type="date" value={date} max={aujourdhui()} onChange={(e) => setDate(e.target.value)} /></Champ>
        {liste && <p className="pb-3 text-sm text-encre-doux"><b className="text-encre chiffres">{faits}</b> {t('appel(s) fait(s) sur')} {liste.length} {t('cours')}</p>}
      </div>
      <section className="rounded-[22px] bg-white shadow-feuille">
        {!liste ? <p className="p-6 text-sm text-encre-doux">{t('Chargement…')}</p> : liste.length === 0 ? <EmptyState icon={CalendarCheck2} title={t('Aucun cours ce jour-là')} text="Rien n’est prévu dans les emplois du temps pour ce jour." /> : (
          <Table caption="Appels du jour" head={['Horaire', 'Classe', 'Matière', 'Enseignant', 'Appel']} minWidth={760}>
            {liste.map((c) => (
              <tr key={c.cours_id}>
                <Td className="chiffres">{t(c.heure_debut)} – {t(c.heure_fin)}</Td>
                <Td className="font-semibold">{t(c.classe)}</Td>
                <Td>{t(c.matiere)}</Td>
                <Td>{c.enseignant ?? <span className="text-encre-doux">{t('Non désigné')}</span>}</Td>
                <Td>{c.appel ? <Pill tone="valide">{t('Fait ·')} {c.appel.absents} {t('abs. ·')} {c.appel.retards} {t('ret.')}</Pill> : <Pill tone="stylo">{t('Pas fait')}</Pill>}</Td>
              </tr>
            ))}
          </Table>
        )}
      </section>
      <div className="mt-4"><Note>{t('Un appel oublié peut encore être fait par l’enseignant depuis son espace.')}</Note></div>
    </>
  );
}
