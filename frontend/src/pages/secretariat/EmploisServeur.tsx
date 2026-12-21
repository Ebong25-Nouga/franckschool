import { Coffee, Eraser, Plus, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Titre } from '@/components/espace';
import { Button, IconButton, Modal, Segmented, useToast } from '@/components/kit';
import { ErreurApi } from '@/lib/api';
import {
  chargerClasses, chargerEmploi, chargerPauses, chargerEnseignants, chargerMatieres, creerPause, enregistrerCours, supprimerCours, supprimerPause, viderJournee,
  type ClasseServeur, type CoursServeur, type EnseignantServeur, type MatiereServeur, type PauseServeur,
} from '@/lib/structureServeur';
import { cn } from '@/lib/utils';
import { Champ, Grille, Liste, Note, Saisie } from './commun';
import { casesDuJour, enMinutes, lignesHoraires, texteDuree } from './donnees';
import { t } from '@/lib/langue';

/* Emplois du temps en mode serveur (branchement du lot 1d). Jour : 1 = lundi … 6 = samedi. */

const NOMS_JOURS = ['', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
const erreur = (e: unknown, defaut: string) => (e instanceof ErreurApi ? e.premier : defaut);
const duree = (d: string, f: string) => texteDuree(enMinutes(f) - enMinutes(d));
type Element = { type: 'cours'; c: CoursServeur } | { type: 'pause'; x: PauseServeur };

export function EmploisServeur({ lectureSeule = false }: { lectureSeule?: boolean }) {
  const toast = useToast();
  const [classes, setClasses] = useState<ClasseServeur[]>([]);
  const [profs, setProfs] = useState<EnseignantServeur[]>([]);
  const [vue, setVue] = useState<'classe' | 'prof'>('classe');
  const [classeId, setClasseId] = useState('');
  const [profId, setProfId] = useState('');
  const [cours, setCours] = useState<CoursServeur[]>([]);
  const [pauses, setPauses] = useState<PauseServeur[]>([]);
  const [version, setVersion] = useState(0);
  const [edition, setEdition] = useState<{ c?: CoursServeur; jour: number; debut?: string; fin?: string } | null>(null);
  const [aVider, setAVider] = useState(false);
  const [reglerPauses, setReglerPauses] = useState(false);

  useEffect(() => {
    let actif = true;
    chargerClasses().then((l) => { if (actif) { setClasses(l); setClasseId((x) => x || String(l[0]?.id ?? '')); } }).catch((e: unknown) => actif && toast(erreur(e, 'Classes indisponibles.')));
    chargerEnseignants().then((l) => { if (actif) { setProfs(l); setProfId((x) => x || String(l[0]?.id ?? '')); } }).catch(() => actif && setProfs([]));
    return () => { actif = false; };
  }, [toast]);

  const choix = vue === 'classe' ? classeId : profId;
  useEffect(() => {
    if (!choix) return;
    let actif = true;
    chargerEmploi(vue === 'classe' ? { classe_id: Number(choix) } : { professeur_id: Number(choix) })
      .then((r) => { if (actif) { setCours(r.data); setPauses(r.pauses); } })
      .catch((e: unknown) => actif && toast(erreur(e, 'Emploi du temps indisponible.')));
    return () => { actif = false; };
  }, [vue, choix, version, toast]);

  const recharger = () => setVersion((v) => v + 1);
  const modifiable = !lectureSeule && vue === 'classe';
  const jours = [1, 2, 3, 4, 5, ...([...cours, ...pauses].some((x) => x.jour_semaine === 6) ? [6] : [])];
  const moment = (x: { heure_debut: string; heure_fin: string }) => ({ debut: x.heure_debut, fin: x.heure_fin });
  const lignes = lignesHoraires([...cours.map(moment), ...pauses.map(moment)]);
  const colonnes = jours.map((j) => casesDuJour<Element>(lignes, [
    ...cours.filter((c) => c.jour_semaine === j).map((c) => ({ ...moment(c), element: { type: 'cours' as const, c } })),
    ...pauses.filter((x) => x.jour_semaine === j).map((x) => ({ ...moment(x), element: { type: 'pause' as const, x } })),
  ]));
  const affiches = new Set(colonnes.flat().flatMap((k) => (k.element?.type === 'cours' ? [k.element.c.id] : [])));
  const caches = cours.filter((c) => !affiches.has(c.id));
  const classe = classes.find((c) => String(c.id) === classeId);
  const minutes = cours.reduce((tv, c) => tv + enMinutes(c.heure_fin) - enMinutes(c.heure_debut), 0);
  const ligne1 = (c: CoursServeur) => (vue === 'classe' ? c.matiere.nom : c.classe.nom);
  const ligne2 = (c: CoursServeur) => (vue === 'classe' ? c.enseignant?.nom ?? 'Enseignant à désigner' : c.matiere.nom);

  return (
    <>
      <Titre
        titre={t('Emplois du temps')}
        texte={modifiable ? t('Cliquez sur une case vide pour ajouter un cours, sur un cours pour le modifier.') : t('Emploi du temps de la semaine.')}
        action={modifiable && classe ? <div className="flex flex-wrap gap-2"><Button variant="secondary" icon={Coffee} onClick={() => setReglerPauses(true)}>{t('Pauses')}</Button><Button variant="secondary" icon={Eraser} onClick={() => setAVider(true)}>{t('Vider une journée')}</Button><Button icon={Plus} onClick={() => setEdition({ jour: 1 })}>{t('Ajouter un cours')}</Button></div> : undefined}
      />
      <div className="mb-4 flex flex-wrap items-end gap-4">
        <Segmented label={t('Vue')} value={vue} onChange={setVue} options={[{ value: 'classe', label: 'Par classe' }, { value: 'prof', label: 'Par enseignant' }]} />
        {vue === 'classe'
          ? <Champ label={t('Classe')} className="w-48"><Liste value={classeId} onChange={(e) => setClasseId(e.target.value)} options={classes.map((c) => ({ value: String(c.id), label: c.nom }))} /></Champ>
          : <Champ label={t('Enseignant')} className="w-64"><Liste value={profId} onChange={(e) => setProfId(e.target.value)} options={profs.map((p) => ({ value: String(p.id), label: p.nom_affiche }))} /></Champ>}
        <p className="pb-3 text-sm text-encre-doux">{cours.length} {t('cours ·')} <b className="text-encre chiffres">{texteDuree(minutes)}</b> {t('par semaine')}</p>
      </div>
      {caches.length > 0 && (
        <div role="alert" className="mb-4 rounded-2xl bg-stylo-50 px-4 py-3 text-[13.5px] text-stylo-700 ring-1 ring-inset ring-stylo/30">
          <p className="font-bold">{caches.length} {t('cours chevauche(nt) un autre cours ou une pause et n’apparai(ssen)t pas dans la grille :')}</p>
          <p className="mt-1">{caches.map((c) => `${NOMS_JOURS[c.jour_semaine]} ${c.heure_debut} – ${c.heure_fin} · ${ligne1(c)}`).join(' ; ')}</p>
        </div>
      )}
      {lignes.length === 0 ? (
        <section className="rounded-[22px] bg-white p-6 text-center shadow-feuille">
          <p className="font-semibold">{t('Aucun cours pour le moment.')}</p>
          {modifiable && classe && <Button className="mt-4" icon={Plus} onClick={() => setEdition({ jour: 1 })}>{t('Ajouter le premier cours')}</Button>}
        </section>
      ) : (
        <section className="overflow-x-auto rounded-[22px] bg-white p-4 shadow-feuille sm:p-5">
          <div className="grid min-w-[820px] gap-2" style={{ gridTemplateColumns: `110px repeat(${jours.length}, minmax(0, 1fr))`, gridTemplateRows: `auto repeat(${lignes.length}, minmax(64px, auto))` }}>
            <span style={{ gridRow: 1, gridColumn: 1 }} />
            {jours.map((j, d) => <p key={j} style={{ gridRow: 1, gridColumn: d + 2 }} className="px-2 py-1 text-center text-sm font-bold">{t(NOMS_JOURS[j])}</p>)}
            {lignes.map((l, i) => <p key={`${l.debut}|${l.fin}`} style={{ gridRow: i + 2, gridColumn: 1 }} className="flex items-center px-2 text-[13px] font-semibold text-encre-doux chiffres">{t(l.debut)} – {t(l.fin)}</p>)}
            {colonnes.map((col, d) => col.map((k) => {
              const j = jours[d];
              const place = { gridRow: `${k.ligne + 2} / span ${k.nb}`, gridColumn: d + 2 };
              const cle = `${j}|${k.ligne}`;
              if (k.element?.type === 'pause') {
                return <div key={cle} style={place} className="flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-papier px-2 text-center text-xs font-semibold text-encre-doux ring-1 ring-inset ring-papier-ligne"><Coffee className="size-3.5 shrink-0" aria-hidden />{k.element.x.libelle || t('Pause')}</div>;
              }
              if (k.element?.type === 'cours') {
                const c = k.element.c;
                const contenu = (
                  <>
                    <span className="block text-[14px] font-bold leading-snug text-brand-900">{ligne1(c)}</span>
                    <span className="mt-1 block text-xs text-brand-800">{ligne2(c)}</span>
                    <span className="block text-xs text-encre-doux">{c.classe.salle ?? ''}</span>
                    <span className="mt-auto block pt-1.5 text-[11.5px] font-semibold text-brand-800 chiffres">{t(c.heure_debut)} – {t(c.heure_fin)} · {duree(c.heure_debut, c.heure_fin)}</span>
                  </>
                );
                const style = 'flex h-full min-h-16 flex-col rounded-xl bg-brand-50 p-3 text-left shadow-[inset_3px_0_0] shadow-brand-700 ring-1 ring-inset ring-brand-100';
                return modifiable
                  ? <button key={cle} style={place} onClick={() => setEdition({ c, jour: c.jour_semaine })} className={cn(style, 'cursor-pointer transition-colors hover:bg-brand-100/70 hover:ring-brand-300')} aria-label={t('Modifier ou supprimer : {nom}, {v2} {heure_debut}', { nom: c.matiere.nom, v2: NOMS_JOURS[j], heure_debut: c.heure_debut })}>{contenu}</button>
                  : <div key={cle} style={place} className={style}>{contenu}</div>;
              }
              const l = lignes[k.ligne];
              return modifiable
                ? <button key={cle} style={place} onClick={() => setEdition({ jour: j, debut: l.debut, fin: lignes[k.ligne + k.nb - 1].fin })} className="flex min-h-16 cursor-pointer items-center justify-center gap-1 rounded-xl border border-dashed border-papier-ligne text-sm font-semibold text-encre-pale transition-colors hover:border-brand-300 hover:bg-brand-50/40 hover:text-brand-700" aria-label={t('Ajouter un cours le {v1} à partir de {debut}', { v1: NOMS_JOURS[j], debut: l.debut })}><Plus className="size-4" aria-hidden />{t('Ajouter')}</button>
                : <span key={cle} style={place} />;
            }))}
          </div>
        </section>
      )}
      {edition && classe && <EditionCours classe={classe} {...edition} onClose={() => setEdition(null)} onFait={(m) => { setEdition(null); toast(t(m)); recharger(); }} />}
      {aVider && classe && <ViderJournee classe={classe} cours={cours} onClose={() => setAVider(false)} onFait={(m) => { setAVider(false); toast(t(m)); recharger(); }} />}
      {reglerPauses && <ReglerPauses pauses={pauses} onClose={() => { setReglerPauses(false); recharger(); }} />}
    </>
  );
}

function EditionCours({ classe, c, jour, debut, fin, onClose, onFait }: { classe: ClasseServeur; c?: CoursServeur; jour: number; debut?: string; fin?: string; onClose: () => void; onFait: (m: string) => void }) {
  const toast = useToast();
  const envoi = useRef(false);
  const [occupe, setOccupe] = useState(false);
  const [matieres, setMatieres] = useState<MatiereServeur[]>([]);
  const [prevenir, setPrevenir] = useState(true);
  const [f, setF] = useState({ matiere: String(c?.matiere.id ?? ''), jour: String(c?.jour_semaine ?? jour), debut: c?.heure_debut ?? debut ?? '07:30', fin: c?.heure_fin ?? fin ?? '08:30' });

  useEffect(() => {
    let actif = true;
    chargerMatieres(classe.id).then((l) => { if (actif) { setMatieres(l); setF((x) => (x.matiere ? x : { ...x, matiere: String(l[0]?.id ?? '') })); } }).catch((e: unknown) => actif && toast(erreur(e, 'Matières indisponibles.')));
    return () => { actif = false; };
  }, [classe.id, toast]);

  const pret = f.matiere && f.debut && f.fin && enMinutes(f.fin) > enMinutes(f.debut);
  const agir = async (quoi: 'enregistrer' | 'supprimer') => {
    if (envoi.current || (quoi === 'enregistrer' && !pret)) return;
    envoi.current = true;
    setOccupe(true);
    try {
      if (quoi === 'supprimer' && c) {
        await supprimerCours(c.id);
        onFait('Cours supprimé.');
      } else {
        await enregistrerCours({ matiere_id: Number(f.matiere), jour_semaine: Number(f.jour), heure_debut: f.debut, heure_fin: f.fin, ...(c ? { prevenir_parents: prevenir } : {}) }, c?.id);
        onFait(c ? 'Cours modifié.' : 'Cours ajouté.');
      }
    } catch (e) {
      toast(erreur(e, 'Le cours n’a pas été enregistré.'));
    } finally {
      envoi.current = false;
      setOccupe(false);
    }
  };

  return (
    <Modal
      title={c ? t('Modifier le cours') : t('Ajouter un cours en {nom}', { nom: classe.nom })}
      onClose={() => !occupe && onClose()}
      footer={<>
        {c && <Button variant="danger" icon={Trash2} disabled={occupe} onClick={() => agir('supprimer')}>{t('Supprimer')}</Button>}
        <Button variant="secondary" disabled={occupe} onClick={onClose}>{t('Annuler')}</Button>
        <Button disabled={!pret || occupe} onClick={() => agir('enregistrer')}>{t('Enregistrer')}</Button>
      </>}
    >
      {matieres.length === 0 ? <Note>{t('Cette classe n’a pas encore de matière. Ajoutez-les dans la page « Matières ».')}</Note> : (
        <Grille>
          <Champ label={t('Matière')} className="sm:col-span-2"><Liste value={f.matiere} onChange={(e) => setF({ ...f, matiere: e.target.value })} options={matieres.map((m) => ({ value: String(m.id), label: m.nom }))} /></Champ>
          <Champ label={t('Jour')}><Liste value={f.jour} onChange={(e) => setF({ ...f, jour: e.target.value })} options={[1, 2, 3, 4, 5, 6].map((j) => ({ value: String(j), label: NOMS_JOURS[j] }))} /></Champ>
          <div />
          <Champ label={t('Début')}><Saisie type="time" value={f.debut} onChange={(e) => setF({ ...f, debut: e.target.value })} /></Champ>
          <Champ label={t('Fin')} erreur={f.fin && f.debut && !pret && 'La fin doit venir après le début.'}><Saisie type="time" value={f.fin} onChange={(e) => setF({ ...f, fin: e.target.value })} /></Champ>
        </Grille>
      )}
      <p className="mt-3 text-[13px] text-encre-doux">{t('Le serveur refuse un cours qui chevauche une pause, un autre cours de la classe ou un cours du même enseignant.')}</p>
      {c && (
        <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl bg-papier px-4 py-3 text-sm">
          <input type="checkbox" checked={prevenir} onChange={(x) => setPrevenir(x.target.checked)} className="mt-0.5 size-4 accent-brand-700" />
          <span className="font-semibold">{t('Prévenir les parents de la')} {t(classe.nom)} {t('du changement')}</span>
        </label>
      )}
    </Modal>
  );
}

function ViderJournee({ classe, cours, onClose, onFait }: { classe: ClasseServeur; cours: CoursServeur[]; onClose: () => void; onFait: (m: string) => void }) {
  const toast = useToast();
  const envoi = useRef(false);
  const [occupe, setOccupe] = useState(false);
  const avecCours = [1, 2, 3, 4, 5, 6].filter((j) => cours.some((c) => c.jour_semaine === j));
  const [jour, setJour] = useState(String(avecCours[0] ?? 1));
  const nb = cours.filter((c) => c.jour_semaine === Number(jour)).length;
  const valider = async () => {
    if (envoi.current || !nb) return;
    envoi.current = true;
    setOccupe(true);
    try {
      const r = await viderJournee(classe.id, Number(jour));
      onFait(`${r.supprimes} cours supprimé(s) le ${NOMS_JOURS[Number(jour)].toLowerCase()}.`);
    } catch (e) {
      toast(erreur(e, 'La journée n’a pas été vidée.'));
    } finally {
      envoi.current = false;
      setOccupe(false);
    }
  };
  return (
    <Modal title={t('Vider une journée')} lead={classe.nom} onClose={() => !occupe && onClose()} footer={<><Button variant="secondary" disabled={occupe} onClick={onClose}>{t('Annuler')}</Button><Button variant="danger" disabled={!nb || occupe} onClick={valider}>{t('Supprimer')} {nb} {t('cours')}</Button></>}>
      <Champ label={t('Jour')}><Liste value={jour} onChange={(e) => setJour(e.target.value)} options={[1, 2, 3, 4, 5, 6].map((j) => ({ value: String(j), label: NOMS_JOURS[j] }))} /></Champ>
      <p className="mt-3 text-sm text-encre-doux">{t('Tous les cours de ce jour sont supprimés. Les autres jours ne changent pas.')}</p>
    </Modal>
  );
}

/** Les pauses valent pour toute l'école : aucun cours ne peut les chevaucher. */
function ReglerPauses({ pauses, onClose }: { pauses: PauseServeur[]; onClose: () => void }) {
  const toast = useToast();
  const [liste, setListe] = useState(pauses);
  const [occupe, setOccupe] = useState(false);
  const [f, setF] = useState({ libelle: 'Récréation', debut: '10:00', fin: '10:15', jours: [1, 2, 3, 4, 5] });
  const pret = f.jours.length > 0 && enMinutes(f.fin) > enMinutes(f.debut);

  const faire = async (action: () => Promise<unknown>, message: string) => {
    if (occupe) return;
    setOccupe(true);
    try {
      await action();
      setListe(await chargerPauses());
      toast(t(message));
    } catch (e) {
      toast(erreur(e, 'La pause n’a pas été enregistrée.'));
    } finally {
      setOccupe(false);
    }
  };

  return (
    <Modal title={t('Pauses de l’école')} lead="Récréations et pause de midi : aucun cours ne peut les chevaucher." width="max-w-2xl" onClose={() => !occupe && onClose()} footer={<Button disabled={occupe} onClick={onClose}>{t('Terminé')}</Button>}>
      {liste.length === 0 ? <p className="text-sm text-encre-doux">{t('Aucune pause pour le moment.')}</p> : (
        <ul className="divide-y divide-papier-ligne/70">
          {liste.map((x) => (
            <li key={x.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span><b>{x.libelle || t('Pause')}</b> · {t(NOMS_JOURS[x.jour_semaine])} <span className="chiffres">{t(x.heure_debut)} – {t(x.heure_fin)}</span></span>
              <IconButton icon={Trash2} label={t('Supprimer la pause du {v1} {heure_debut}', { v1: NOMS_JOURS[x.jour_semaine], heure_debut: x.heure_debut })} tone="stylo" onClick={() => faire(() => supprimerPause(x.id), 'Pause supprimée.')} />
            </li>
          ))}
        </ul>
      )}
      <div className="mt-5 rounded-xl bg-papier p-4">
        <p className="field-label">{t('Nouvelle pause')}</p>
        <Grille>
          <Champ label={t('Nom')}><Saisie value={f.libelle} onChange={(e) => setF({ ...f, libelle: e.target.value })} maxLength={50} /></Champ>
          <div />
          <Champ label={t('Début')}><Saisie type="time" value={f.debut} onChange={(e) => setF({ ...f, debut: e.target.value })} /></Champ>
          <Champ label={t('Fin')}><Saisie type="time" value={f.fin} onChange={(e) => setF({ ...f, fin: e.target.value })} /></Champ>
        </Grille>
        <div className="mt-3 flex flex-wrap gap-2">
          {[1, 2, 3, 4, 5, 6].map((j) => {
            const pris = f.jours.includes(j);
            return <button key={j} type="button" aria-pressed={pris} onClick={() => setF({ ...f, jours: pris ? f.jours.filter((x) => x !== j) : [...f.jours, j] })} className={`min-h-10 cursor-pointer rounded-xl px-3 text-sm font-semibold ring-1 ring-inset ${pris ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white ring-papier-ligne'}`}>{t(NOMS_JOURS[j])}</button>;
          })}
        </div>
        <Button className="mt-4" icon={Plus} disabled={!pret || occupe} onClick={() => faire(() => creerPause({ jours: f.jours, heure_debut: f.debut, heure_fin: f.fin, libelle: f.libelle.trim() || null }), 'Pause ajoutée.')}>{t('Ajouter la pause')}</Button>
      </div>
    </Modal>
  );
}
