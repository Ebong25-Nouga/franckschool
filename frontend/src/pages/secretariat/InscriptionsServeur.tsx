import { ArrowRightLeft, LogOut, Plus, RotateCcw, Trash2, UserPlus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Titre } from '@/components/espace';
import { Button, EmptyState, IconButton, Modal, Pill, SearchInput, Segmented, Table, Td, useToast } from '@/components/kit';
import { ErreurApi } from '@/lib/api';
import {
  annulerDepart, changerClasse, chargerAReinscrire, chargerInscriptions, enregistrerDepart, inscrire, LIENS,
  type AReinscrire, type InscriptionServeur, type Lien,
} from '@/lib/elevesServeur';
import { anneeActive, chargerAnnees, chargerClasses, type AnneeServeur, type ClasseServeur } from '@/lib/structureServeur';
import { ChampsFiche, type FicheForm } from './ElevesServeur';
import { Champ, dateFr, Grille, Liste, Note, Saisie } from './commun';
import { t } from '@/lib/langue';

/* Page « Inscriptions » en mode serveur (branchement du lot 2b). */

const erreur = (e: unknown, defaut: string) => (e instanceof ErreurApi ? e.premier : defaut);
const STATUT: Record<InscriptionServeur['statut'], { label: string; ton: 'valide' | 'neutre' | 'feutre' | 'stylo' }> = {
  en_attente: { label: 'En attente', ton: 'feutre' }, active: { label: 'Inscrit', ton: 'valide' }, transferee: { label: 'Transféré', ton: 'neutre' },
  abandon: { label: 'Abandon', ton: 'neutre' }, exclue: { label: 'Exclu', ton: 'stylo' }, terminee: { label: 'Année terminée', ton: 'neutre' },
};

export function InscriptionsServeur() {
  const toast = useToast();
  const [onglet, setOnglet] = useState<'nouvelle' | 'reinscription' | 'liste'>('nouvelle');
  const [annee, setAnnee] = useState<AnneeServeur | null>(null);
  const [classes, setClasses] = useState<ClasseServeur[]>([]);
  const [charge, setCharge] = useState(false);

  useEffect(() => {
    let actif = true;
    Promise.all([chargerAnnees(), chargerClasses()])
      .then(([a, c]) => { if (actif) { setAnnee(anneeActive(a)); setClasses(c); } })
      .then(() => actif && setCharge(true))
      .catch((e: unknown) => actif && toast(erreur(e, 'Classes indisponibles.')));
    return () => { actif = false; };
  }, [onglet, toast]); // onglet : effectifs des classes à jour après une inscription

  return (
    <>
      <Titre titre={t('Inscriptions et réinscriptions')} texte={annee ? t('Année scolaire {libelle}. Inscrivez un nouvel élève ou réinscrivez un élève de l’année précédente.', { libelle: annee.libelle }) : t('Aucune année scolaire active.')} />
      {charge && !annee && <Note>{t('Il faut d’abord une année scolaire active (page « Années scolaires », réservée à l’administration).')}</Note>}
      {annee && (
        <>
          <div className="mb-5"><Segmented label={t('Onglet')} value={onglet} onChange={setOnglet} options={[{ value: 'nouvelle', label: 'Nouvelle inscription' }, { value: 'reinscription', label: 'Réinscriptions' }, { value: 'liste', label: 'Inscrits' }]} /></div>
          {onglet === 'nouvelle' && <NouvelleInscription annee={annee} classes={classes} onFait={() => setOnglet('liste')} />}
          {onglet === 'reinscription' && <Reinscriptions annee={annee} classes={classes} />}
          {onglet === 'liste' && <ListeInscrits classes={classes} />}
        </>
      )}
    </>
  );
}

const ficheVide: FicheForm = { nom: '', prenom: '', sexe: 'M', date_naissance: '', lieu_naissance: '', nationalite: 'Camerounaise', adresse: '', informations_medicales: '' };
type ParentForm = { nom: string; prenom: string; telephone: string; lien: Lien };
const parentVide: ParentForm = { nom: '', prenom: '', telephone: '', lien: 'pere' };

function NouvelleInscription({ annee, classes, onFait }: { annee: AnneeServeur; classes: ClasseServeur[]; onFait: () => void }) {
  const toast = useToast();
  const envoi = useRef(false);
  const [occupe, setOccupe] = useState(false);
  const [champs, setChamps] = useState<Record<string, string[]>>({});
  const [fiche, setFiche] = useState(ficheVide);
  const [parents, setParents] = useState<ParentForm[]>([parentVide]);
  const [classeId, setClasseId] = useState('');
  const [statutEleve, setStatutEleve] = useState('nouveau');
  const err = (k: string) => (champs[k] ?? champs[`eleve.${k}`])?.[0];
  const pret = classeId && fiche.nom.trim() && fiche.prenom.trim() && fiche.date_naissance && parents.every((p) => p.nom.trim() && p.telephone.trim());

  const enregistrer = async () => {
    if (envoi.current || !pret) return;
    envoi.current = true;
    setOccupe(true);
    setChamps({});
    try {
      const r = await inscrire({
        annee_scolaire_id: annee.id, classe_id: Number(classeId), statut_eleve: statutEleve,
        eleve: {
          nom: fiche.nom.trim(), prenom: fiche.prenom.trim(), sexe: fiche.sexe, date_naissance: fiche.date_naissance,
          lieu_naissance: fiche.lieu_naissance.trim() || null, nationalite: fiche.nationalite.trim() || null, adresse: fiche.adresse.trim() || null, informations_medicales: fiche.informations_medicales.trim() || null,
          tuteurs: parents.map((p, i) => ({ nom: p.nom.trim(), prenom: p.prenom.trim() || null, telephone: p.telephone.trim(), lien: p.lien, est_principal: i === 0, acces_espace_parent: true })),
        },
      });
      toast(t('{nom} {prenom} est inscrit(e) en {nom3}.', { nom: r.data.eleve.nom, prenom: r.data.eleve.prenom, nom3: r.data.classe.nom }));
      setFiche(ficheVide);
      setParents([parentVide]);
      onFait();
    } catch (e) {
      if (e instanceof ErreurApi && Object.keys(e.champs).length) {
        setChamps(e.champs);
        toast(t(e.premier));
      } else toast(erreur(e, 'L’inscription n’a pas été enregistrée.'));
    } finally {
      envoi.current = false;
      setOccupe(false);
    }
  };

  const parentErr = (i: number, k: string) => champs[`eleve.tuteurs.${i}.${k}`]?.[0];
  return (
    <section className="rounded-[22px] bg-white p-5 shadow-feuille sm:p-6">
      <p className="field-label">{t('L’élève')}</p>
      <ChampsFiche f={fiche} setF={setFiche} err={err} />
      <p className="field-label mt-6">{t('Classe')}</p>
      <Grille>
        <Champ label={t('Classe')} erreur={champs.classe_id?.[0]}><Liste value={classeId} onChange={(e) => setClasseId(e.target.value)} options={[{ value: '', label: 'Choisir la classe' }, ...classes.map((c) => ({ value: String(c.id), label: `${c.nom} (${c.effectif}/${c.capacite})` }))]} /></Champ>
        <Champ label={t('Statut')}><Liste value={statutEleve} onChange={(e) => setStatutEleve(e.target.value)} options={[{ value: 'nouveau', label: 'Nouveau' }, { value: 'redoublant', label: 'Redoublant' }]} /></Champ>
      </Grille>
      <p className="field-label mt-6">{t('Parents et tuteurs')}</p>
      <div className="space-y-4">
        {parents.map((p, i) => (
          <div key={i} className="rounded-xl bg-papier p-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-semibold">{i === 0 ? t('Parent principal') : t('Parent {v1}', { v1: i + 1 })}</span>
              {i > 0 && <IconButton icon={Trash2} label={t('Retirer le parent {v1}', { v1: i + 1 })} tone="stylo" onClick={() => setParents(parents.filter((_, j) => j !== i))} />}
            </div>
            <Grille>
              <Champ label={t('Nom')} erreur={parentErr(i, 'nom')}><Saisie value={p.nom} onChange={(e) => setParents(parents.map((x, j) => (j === i ? { ...x, nom: e.target.value } : x)))} maxLength={100} /></Champ>
              <Champ label={t('Prénom')}><Saisie value={p.prenom} onChange={(e) => setParents(parents.map((x, j) => (j === i ? { ...x, prenom: e.target.value } : x)))} maxLength={100} /></Champ>
              <Champ label={t('Téléphone')} erreur={parentErr(i, 'telephone')} aide={t('Exemple : 699 11 12 22')}><Saisie inputMode="tel" value={p.telephone} onChange={(e) => setParents(parents.map((x, j) => (j === i ? { ...x, telephone: e.target.value } : x)))} maxLength={30} /></Champ>
              <Champ label={t('Lien avec l’élève')}><Liste value={p.lien} onChange={(e) => setParents(parents.map((x, j) => (j === i ? { ...x, lien: e.target.value as Lien } : x)))} options={LIENS} /></Champ>
            </Grille>
          </div>
        ))}
      </div>
      {parents.length < 4 && <Button className="mt-3" size="sm" variant="secondary" icon={Plus} onClick={() => setParents([...parents, { ...parentVide, lien: 'mere' }])}>{t('Ajouter un parent')}</Button>}
      <p className="mt-3 text-[13px] text-encre-doux">{t('Si le téléphone d’un parent est déjà connu de l’école, sa fiche est reprise : un parent garde un seul compte pour tous ses enfants.')}</p>
      <div className="mt-6 flex justify-end"><Button icon={UserPlus} disabled={!pret || occupe} onClick={enregistrer}>{t('Inscrire l’élève')}</Button></div>
    </section>
  );
}

function Reinscriptions({ annee, classes }: { annee: AnneeServeur; classes: ClasseServeur[] }) {
  const toast = useToast();
  const [liste, setListe] = useState<AReinscrire[] | null>(null);
  const [precedente, setPrecedente] = useState<string | null>(null);
  const [choix, setChoix] = useState<Record<number, string>>({});
  const [occupe, setOccupe] = useState<number | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let actif = true;
    chargerAReinscrire(annee.id).then((r) => { if (actif) { setListe(r.data); setPrecedente(r.annee_precedente); } }).catch((e: unknown) => actif && toast(erreur(e, 'Liste indisponible.')));
    return () => { actif = false; };
  }, [annee.id, version, toast]);

  const reinscrire = async (l: AReinscrire) => {
    const classe = choix[l.eleve.id];
    if (!classe || occupe !== null) return;
    setOccupe(l.eleve.id);
    try {
      await inscrire({ annee_scolaire_id: annee.id, classe_id: Number(classe), eleve_id: l.eleve.id, statut_eleve: l.decision_fin_annee === 'redouble' ? 'redoublant' : 'ancien' });
      toast(t('{nom} {prenom} est réinscrit(e).', { nom: l.eleve.nom, prenom: l.eleve.prenom }));
      setVersion((v) => v + 1);
    } catch (e) {
      toast(erreur(e, 'La réinscription n’a pas été enregistrée.'));
    } finally {
      setOccupe(null);
    }
  };

  if (!liste) return <p className="text-sm text-encre-doux">{t('Chargement…')}</p>;
  if (!precedente) return <Note>{t('Aucune année précédente : rien à réinscrire.')}</Note>;
  return (
    <section className="rounded-[22px] bg-white shadow-feuille">
      {liste.length === 0 ? <EmptyState icon={RotateCcw} title={t('Personne à réinscrire')} text={`Aucun élève de l’année ${precedente}.`} /> : (
        <Table caption={`Élèves de l’année ${precedente}`} head={['Élève', 'Ancienne classe', 'Décision', 'Nouvelle classe', { label: 'Action', sr: true }]} minWidth={820}>
          {liste.map((l) => (
            <tr key={l.eleve.id}>
              <Td><p className="font-semibold">{t(l.eleve.nom)} {t(l.eleve.prenom)}</p><p className="font-mono text-xs text-encre-doux">{l.eleve.matricule ?? ''}</p></Td>
              <Td>{t(l.ancienne_classe.nom)}</Td>
              <Td>{l.decision_fin_annee ?? '—'}</Td>
              <Td>{l.deja_reinscrit ? <Pill tone="valide">{t('Déjà réinscrit ·')} {l.nouvelle_classe?.nom}</Pill> : <Liste aria-label={t('Nouvelle classe de {nom}', { nom: l.eleve.nom })} value={choix[l.eleve.id] ?? ''} onChange={(e) => setChoix({ ...choix, [l.eleve.id]: e.target.value })} options={[{ value: '', label: 'Choisir' }, ...classes.map((c) => ({ value: String(c.id), label: c.nom }))]} />}</Td>
              <Td className="text-right">{!l.deja_reinscrit && <Button size="sm" disabled={!choix[l.eleve.id] || occupe !== null} onClick={() => reinscrire(l)}>{t('Réinscrire')}</Button>}</Td>
            </tr>
          ))}
        </Table>
      )}
    </section>
  );
}

const PAR_PAGE = 50;

function ListeInscrits({ classes }: { classes: ClasseServeur[] }) {
  const toast = useToast();
  const [classeId, setClasseId] = useState('');
  const [q, setQ] = useState('');
  const [liste, setListe] = useState<InscriptionServeur[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const occupe = useRef(false);
  const [version, setVersion] = useState(0);
  const [action, setAction] = useState<{ type: 'classe' | 'depart'; i: InscriptionServeur } | null>(null);

  useEffect(() => {
    let actif = true;
    const tv = setTimeout(() => {
      chargerInscriptions({ classe_id: classeId ? Number(classeId) : undefined, recherche: q.trim(), page, par_page: PAR_PAGE })
        .then((r) => { if (actif) { setListe(r.data); setTotal(r.meta.total); } })
        .catch((e: unknown) => actif && toast(erreur(e, 'Inscriptions indisponibles.')));
    }, 250);
    return () => { actif = false; clearTimeout(tv); };
  }, [classeId, q, page, version, toast]);

  const annuler = async (i: InscriptionServeur) => {
    if (occupe.current) return;
    occupe.current = true;
    try {
      await annulerDepart(i.id);
      toast(t('Départ annulé.'));
      setVersion((v) => v + 1);
    } catch (e) {
      toast(erreur(e, 'Le départ n’a pas été annulé.'));
    } finally {
      occupe.current = false;
    }
  };
  const pages = Math.max(1, Math.ceil(total / PAR_PAGE));

  return (
    <section className="rounded-[22px] bg-white shadow-feuille">
      <div className="flex flex-col gap-4 p-5 sm:p-6 md:flex-row md:items-end md:justify-between">
        <Champ label={t('Classe')} className="w-56"><Liste value={classeId} onChange={(e) => { setClasseId(e.target.value); setPage(1); }} options={[{ value: '', label: 'Toutes les classes' }, ...classes.map((c) => ({ value: String(c.id), label: c.nom }))]} /></Champ>
        <SearchInput value={q} onChange={(v) => { setQ(v); setPage(1); }} label={t('Rechercher')} placeholder={t('Nom ou matricule')} className="md:max-w-xs" />
      </div>
      {liste.length === 0 ? <EmptyState icon={UserPlus} title={t('Aucun inscrit')} text="Aucune inscription ne correspond." /> : (
        <Table caption="Inscriptions de l’année" head={['Élève', 'Classe', 'Inscrit le', 'Statut', { label: 'Actions', sr: true }]} minWidth={820}>
          {liste.map((i) => {
            const enCours = i.statut === 'active' || i.statut === 'en_attente';
            return (
              <tr key={i.id}>
                <Td><p className="font-semibold">{t(i.eleve.nom)} {t(i.eleve.prenom)}</p><p className="font-mono text-xs text-encre-doux">{i.eleve.matricule ?? ''}</p></Td>
                <Td>{t(i.classe.nom)}</Td>
                <Td>{dateFr(i.date_inscription)}<p className="text-xs text-encre-doux">{i.inscrit_par ?? ''}</p></Td>
                <Td><Pill tone={STATUT[i.statut].ton}>{t(STATUT[i.statut].label)}</Pill>{i.motif_sortie && <p className="text-xs text-encre-doux">{t(i.motif_sortie)}</p>}</Td>
                <Td className="text-right">
                  <div className="flex justify-end">
                    {enCours && <IconButton icon={ArrowRightLeft} label={t('Changer {nom} de classe', { nom: i.eleve.nom })} onClick={() => setAction({ type: 'classe', i })} />}
                    {enCours && <IconButton icon={LogOut} label={t('Départ de {nom}', { nom: i.eleve.nom })} tone="stylo" onClick={() => setAction({ type: 'depart', i })} />}
                    {['transferee', 'abandon', 'exclue'].includes(i.statut) && <IconButton icon={RotateCcw} label={t('Annuler le départ de {nom}', { nom: i.eleve.nom })} onClick={() => annuler(i)} />}
                  </div>
                </Td>
              </tr>
            );
          })}
        </Table>
      )}
      {pages > 1 && (
        <div className="flex items-center justify-between gap-3 px-5 py-4 text-sm sm:px-6">
          <span className="text-encre-doux">{total} {t('inscriptions · page')} {page} {t('sur')} {pages}</span>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>{t('Précédente')}</Button>
            <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>{t('Suivante')}</Button>
          </div>
        </div>
      )}
      {action && <Parcours {...action} classes={classes} onClose={() => setAction(null)} onFait={(m) => { setAction(null); toast(t(m)); setVersion((v) => v + 1); }} />}
    </section>
  );
}

function Parcours({ type, i, classes, onClose, onFait }: { type: 'classe' | 'depart'; i: InscriptionServeur; classes: ClasseServeur[]; onClose: () => void; onFait: (m: string) => void }) {
  const toast = useToast();
  const envoi = useRef(false);
  const [occupe, setOccupe] = useState(false);
  const [classeId, setClasseId] = useState('');
  const [depart, setDepart] = useState<'transferee' | 'abandon' | 'exclue'>('transferee');
  const [motif, setMotif] = useState('');
  const pret = motif.trim().length >= 5 && (type === 'depart' || classeId);
  const valider = async () => {
    if (envoi.current || !pret) return;
    envoi.current = true;
    setOccupe(true);
    try {
      if (type === 'classe') await changerClasse(i.id, Number(classeId), motif.trim());
      else await enregistrerDepart(i.id, depart, motif.trim());
      onFait(type === 'classe' ? 'Changement de classe enregistré.' : 'Départ enregistré.');
    } catch (e) {
      toast(erreur(e, 'Le changement n’a pas été enregistré.'));
    } finally {
      envoi.current = false;
      setOccupe(false);
    }
  };
  return (
    <Modal title={type === 'classe' ? t('Changer de classe') : t('Départ de l’élève')} lead={`${i.eleve.nom} ${i.eleve.prenom} · ${i.classe.nom}`} onClose={() => !occupe && onClose()}
      footer={<><Button variant="secondary" disabled={occupe} onClick={onClose}>{t('Annuler')}</Button><Button variant={type === 'depart' ? 'danger' : 'primary'} disabled={!pret || occupe} onClick={valider}>{t('Enregistrer')}</Button></>}>
      <Grille>
        {type === 'classe'
          ? <Champ label={t('Nouvelle classe')}><Liste value={classeId} onChange={(e) => setClasseId(e.target.value)} options={[{ value: '', label: 'Choisir' }, ...classes.filter((c) => c.id !== i.classe.id).map((c) => ({ value: String(c.id), label: c.nom }))]} /></Champ>
          : <Champ label={t('Type de départ')}><Liste value={depart} onChange={(e) => setDepart(e.target.value as typeof depart)} options={[{ value: 'transferee', label: 'Transfert vers une autre école' }, { value: 'abandon', label: 'Abandon' }, { value: 'exclue', label: 'Exclusion' }]} /></Champ>}
        <Champ label={t('Motif')} className="sm:col-span-2" erreur={motif && motif.trim().length < 5 && 'Au moins 5 caractères.'}><Saisie value={motif} onChange={(e) => setMotif(e.target.value)} maxLength={500} placeholder={t('Exemple : déménagement à Douala')} /></Champ>
      </Grille>
    </Modal>
  );
}
