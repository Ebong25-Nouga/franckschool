import { BookMarked, Pencil, Plus, Star } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Titre } from '@/components/espace';
import { Button, EmptyState, Gauge, IconButton, Modal, Table, Td, useToast } from '@/components/kit';
import { ErreurApi } from '@/lib/api';
import {
  anneeActive, chargerAnnees, chargerClasses, chargerEnseignants, chargerMatieres, chargerNiveaux, enregistrerClasse, enregistrerMatiere,
  type AnneeServeur, type ClasseServeur, type EnseignantServeur, type MatiereServeur, type NiveauServeur, type SerieServeur,
} from '@/lib/structureServeur';
import { Champ, Grille, Liste, Note, Saisie } from './commun';
import { t } from '@/lib/langue';

/*
 * Classes et matières en mode serveur (branchement du lot 1).
 * Les niveaux et séries viennent de la liste de la plateforme ; les classes sont celles de l'année active.
 */

const erreur = (e: unknown, defaut: string) => (e instanceof ErreurApi ? e.premier : defaut);
const groupes = { 1: 'Groupe 1 · Littéraire', 2: 'Groupe 2 · Scientifique', 3: 'Groupe 3 · Complémentaire' } as const;

/** Les enseignants ne sont lisibles qu'avec le droit « enseignants » : sans lui, la liste reste vide. */
function useEnseignants() {
  const [liste, setListe] = useState<EnseignantServeur[]>([]);
  useEffect(() => {
    let actif = true;
    chargerEnseignants().then((l) => actif && setListe(l)).catch(() => actif && setListe([]));
    return () => { actif = false; };
  }, []);
  return liste;
}

/* =========================================================
 * Classes
 * ======================================================= */
export function ClassesServeur() {
  const toast = useToast();
  const [annee, setAnnee] = useState<AnneeServeur | null>(null);
  const [classes, setClasses] = useState<ClasseServeur[]>([]);
  const [chargement, setChargement] = useState(true);
  const [version, setVersion] = useState(0);
  const [edition, setEdition] = useState<ClasseServeur | 'nouvelle' | null>(null);
  const enseignants = useEnseignants();

  useEffect(() => {
    let actif = true;
    Promise.all([chargerAnnees(), chargerClasses()])
      .then(([a, c]) => { if (actif) { setAnnee(anneeActive(a)); setClasses(c); } })
      .catch((e: unknown) => actif && toast(erreur(e, 'Classes indisponibles.')))
      .finally(() => actif && setChargement(false));
    return () => { actif = false; };
  }, [version, toast]);

  const nouvelle = annee ? <Button icon={Plus} onClick={() => setEdition('nouvelle')}>{t('Nouvelle classe')}</Button> : undefined;
  return (
    <>
      <Titre titre={t('Classes')} texte={annee ? t('Année {libelle}. Créez une classe, fixez sa capacité et désignez son professeur principal.', { libelle: annee.libelle }) : t('Aucune année scolaire active.')} action={nouvelle} />
      {!chargement && !annee && <Note>{t('Il faut d’abord une année scolaire active (page « Année scolaire », réservée à l’administration).')}</Note>}
      {!chargement && annee && classes.length === 0 && (
        <EmptyState icon={BookMarked} title={t('Aucune classe')} text="Créez la première classe de l’année." action={nouvelle} />
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {classes.map((c) => (
          <article key={c.id} className="flex flex-col rounded-[22px] bg-white p-5 shadow-feuille">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="font-display text-[22px] font-bold tracking-[-0.02em]">{t(c.nom)}</h2>
                <p className="text-[13px] text-encre-doux">{t(c.niveau.libelle)}{c.serie ? ` · ${c.serie.libelle}` : ''} · {c.salle || t('Salle non précisée')}</p>
              </div>
              <IconButton icon={Pencil} label={t('Modifier la {nom}', { nom: c.nom })} onClick={() => setEdition(c)} />
            </div>
            <p className="mt-4 text-sm"><b className="font-display text-[26px] chiffres">{c.effectif}</b> <span className="text-encre-doux">/ {c.capacite} {t('places')}</span></p>
            <Gauge className="mt-2" value={(c.effectif / c.capacite) * 100} label={t('Remplissage de la {nom}', { nom: c.nom })} />
            <p className="mt-3 text-[13px] text-encre-doux">{c.nombre_matieres} {t('matières · coefficients')} {c.total_coefficients}</p>
            <p className="mt-3 flex items-center gap-1.5 border-t border-papier-ligne/70 pt-3 text-[13px]">
              <Star className="size-3.5 text-feutre-700" aria-hidden />
              {c.professeur_principal ? <span>{t(c.professeur_principal.nom)}</span> : <span className="font-semibold text-stylo">{t('Pas de professeur principal')}</span>}
            </p>
          </article>
        ))}
      </div>
      {edition && annee && (
        <EditionClasse
          c={edition === 'nouvelle' ? null : edition}
          anneeId={annee.id}
          enseignants={enseignants}
          onClose={() => setEdition(null)}
          onFait={(message) => { setEdition(null); toast(t(message)); setVersion((v) => v + 1); }}
        />
      )}
    </>
  );
}

function EditionClasse({ c, anneeId, enseignants, onClose, onFait }: { c: ClasseServeur | null; anneeId: number; enseignants: EnseignantServeur[]; onClose: () => void; onFait: (m: string) => void }) {
  const toast = useToast();
  const envoi = useRef(false);
  const [occupe, setOccupe] = useState(false);
  const [niveaux, setNiveaux] = useState<NiveauServeur[]>([]);
  const [series, setSeries] = useState<SerieServeur[]>([]);
  const [prevenir, setPrevenir] = useState(true);
  const [f, setF] = useState({
    nom: c?.nom ?? '', niveau: String(c?.niveau.id ?? ''), serie: String(c?.serie?.id ?? ''),
    capacite: String(c?.capacite ?? 50), salle: c?.salle ?? '', pp: String(c?.professeur_principal?.id ?? ''),
  });

  useEffect(() => {
    let actif = true;
    chargerNiveaux().then((d) => { if (actif) { setNiveaux(d.niveaux); setSeries(d.series); } }).catch((e: unknown) => actif && toast(erreur(e, 'Niveaux indisponibles.')));
    return () => { actif = false; };
  }, [toast]);

  const niveau = niveaux.find((n) => String(n.id) === f.niveau);
  const seriesDuNiveau = niveau ? series.filter((s) => s.sous_systeme === niveau.sous_systeme && s.enseignement === niveau.enseignement) : [];
  const actifs = enseignants.filter((e) => e.statut === 'actif');
  // Le professeur principal actuel reste proposé même si la liste des enseignants n'est pas lisible.
  const profs = c?.professeur_principal && !actifs.some((e) => e.id === c.professeur_principal?.id)
    ? [{ value: String(c.professeur_principal.id), label: c.professeur_principal.nom }, ...actifs.map((e) => ({ value: String(e.id), label: e.nom_affiche }))]
    : actifs.map((e) => ({ value: String(e.id), label: e.nom_affiche }));
  const cap = Number(f.capacite);
  const pret = f.nom.trim() && f.niveau && cap >= 1 && cap <= 120;
  const salleChange = !!c && (f.salle.trim() || null) !== (c.salle || null);

  const enregistrer = async () => {
    if (envoi.current || !pret) return;
    envoi.current = true;
    setOccupe(true);
    try {
      await enregistrerClasse({
        ...(c ? {} : { annee_scolaire_id: anneeId }),
        niveau_id: Number(f.niveau), serie_id: f.serie ? Number(f.serie) : null, nom: f.nom.trim(), capacite: cap,
        salle: f.salle.trim() || null, professeur_principal_id: f.pp ? Number(f.pp) : null,
        ...(salleChange ? { prevenir_parents: prevenir } : {}),
      }, c?.id);
      onFait(c ? (salleChange && prevenir ? 'Classe mise à jour. Les parents sont prévenus du changement de salle.' : 'Classe mise à jour.') : `La classe ${f.nom.trim()} est créée. Ajoutez maintenant ses matières.`);
    } catch (e) {
      toast(erreur(e, 'La classe n’a pas été enregistrée.'));
    } finally {
      envoi.current = false;
      setOccupe(false);
    }
  };

  return (
    <Modal
      title={c ? t('Modifier la {nom}', { nom: c.nom }) : t('Nouvelle classe')}
      onClose={() => !occupe && onClose()}
      footer={<><Button variant="secondary" disabled={occupe} onClick={onClose}>{t('Annuler')}</Button><Button disabled={!pret || occupe} onClick={enregistrer}>{c ? t('Enregistrer') : t('Créer la classe')}</Button></>}
    >
      <Grille>
        <Champ label={t('Nom de la classe')}><Saisie value={f.nom} onChange={(e) => setF({ ...f, nom: e.target.value })} placeholder={t('Exemple : 5ème B')} maxLength={50} /></Champ>
        <Champ label={t('Niveau')}>
          <Liste value={f.niveau} onChange={(e) => setF({ ...f, niveau: e.target.value, serie: '' })} options={[{ value: '', label: 'Choisir le niveau' }, ...niveaux.map((n) => ({ value: String(n.id), label: n.libelle }))]} />
        </Champ>
        {seriesDuNiveau.length > 0 && (
          <Champ label={t('Série (facultatif)')}>
            <Liste value={f.serie} onChange={(e) => setF({ ...f, serie: e.target.value })} options={[{ value: '', label: 'Sans série' }, ...seriesDuNiveau.map((s) => ({ value: String(s.id), label: s.libelle }))]} />
          </Champ>
        )}
        <Champ label={t('Capacité (places)')} erreur={f.capacite !== '' && !(cap >= 1 && cap <= 120) && 'Capacité entre 1 et 120.'}>
          <Saisie type="number" min={1} max={120} value={f.capacite} onChange={(e) => setF({ ...f, capacite: e.target.value })} />
        </Champ>
        <Champ label={t('Salle')} aide={t('Tous les cours de la classe ont lieu dans cette salle.')}><Saisie value={f.salle} onChange={(e) => setF({ ...f, salle: e.target.value })} placeholder={t('Exemple : Salle 8')} maxLength={50} /></Champ>
        <Champ label={t('Professeur principal')} className="sm:col-span-2">
          <Liste value={f.pp} onChange={(e) => setF({ ...f, pp: e.target.value })} options={[{ value: '', label: 'Pas encore désigné' }, ...profs]} />
        </Champ>
      </Grille>
      {salleChange && (
        <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl bg-papier px-4 py-3 text-sm">
          <input type="checkbox" checked={prevenir} onChange={(x) => setPrevenir(x.target.checked)} className="mt-0.5 size-4 accent-brand-700" />
          <span><span className="font-semibold">{t('Prévenir les parents de la')} {t(c?.nom)} {t('du changement de salle')}</span><span className="block text-xs text-encre-doux">{c?.salle || '—'} → {f.salle.trim() || '—'}</span></span>
        </label>
      )}
    </Modal>
  );
}

/* =========================================================
 * Matières
 * ======================================================= */
export function MatieresServeur() {
  const toast = useToast();
  const [classes, setClasses] = useState<ClasseServeur[]>([]);
  const [classeId, setClasseId] = useState('');
  const [matieres, setMatieres] = useState<MatiereServeur[]>([]);
  const [version, setVersion] = useState(0);
  const [edition, setEdition] = useState<MatiereServeur | 'nouvelle' | null>(null);
  const enseignants = useEnseignants();

  useEffect(() => {
    let actif = true;
    chargerClasses()
      .then((l) => { if (actif) { setClasses(l); setClasseId((x) => x || String(l[0]?.id ?? '')); } })
      .catch((e: unknown) => actif && toast(erreur(e, 'Classes indisponibles.')));
    return () => { actif = false; };
  }, [toast]);

  useEffect(() => {
    if (!classeId) return;
    let actif = true;
    chargerMatieres(Number(classeId))
      .then((l) => actif && setMatieres(l))
      .catch((e: unknown) => actif && toast(erreur(e, 'Matières indisponibles.')));
    return () => { actif = false; };
  }, [classeId, version, toast]);

  const classe = classes.find((c) => String(c.id) === classeId);
  const liste = [...matieres].sort((a, b) => a.groupe - b.groupe || b.coefficient - a.coefficient);
  const totalCoef = liste.reduce((s, m) => s + m.coefficient, 0);
  // L'enseignant d'une matière se lit dans ses affectations (page Enseignants).
  const profDe = (id: number) => enseignants.find((e) => e.matieres.some((a) => a.matiere.id === id))?.nom_affiche;

  return (
    <>
      <Titre titre={t('Matières')} texte={t('Matières, coefficients et groupes de chaque classe. Les coefficients servent au calcul des moyennes des bulletins.')} action={<Button icon={Plus} onClick={() => setEdition('nouvelle')} disabled={!classe}>{t('Ajouter une matière')}</Button>} />
      <section className="rounded-[22px] bg-white shadow-feuille">
        <div className="flex flex-wrap items-end justify-between gap-4 p-5 sm:p-6">
          <Champ label={t('Classe')} className="w-56"><Liste value={classeId} onChange={(e) => setClasseId(e.target.value)} options={classes.map((c) => ({ value: String(c.id), label: c.nom }))} /></Champ>
          <p className="text-sm text-encre-doux">{liste.length} {t('matières · total des coefficients')} <b className="text-encre chiffres">{totalCoef}</b></p>
        </div>
        {liste.length === 0 ? (
          <EmptyState icon={BookMarked} title={t('Aucune matière')} text={classe ? 'Cette classe n’a pas encore de matière.' : 'Créez d’abord une classe.'} action={classe && <Button icon={Plus} onClick={() => setEdition('nouvelle')}>{t('Ajouter une matière')}</Button>} />
        ) : (
          <Table caption={`Matières de la ${classe?.nom ?? ''}`} head={['Code', 'Matière', 'Groupe', { label: 'Coef.', align: 'center' }, 'Enseignant', { label: 'Actions', sr: true }]} minWidth={760}>
            {liste.map((m) => (
              <tr key={m.id}>
                <Td className="font-mono text-[13px] font-semibold">{t(m.code)}</Td>
                <Td className="font-semibold">{t(m.nom)}</Td>
                <Td className="text-encre-doux">{t(groupes[m.groupe])}</Td>
                <Td className="text-center"><span className="inline-grid size-8 place-items-center rounded-lg bg-brand-50 font-bold text-brand-800 chiffres">{m.coefficient}</span></Td>
                <Td>{profDe(m.id) ?? <span className="text-stylo">{t('À attribuer')}</span>}</Td>
                <Td className="text-right"><IconButton icon={Pencil} label={t('Modifier {nom}', { nom: m.nom })} onClick={() => setEdition(m)} /></Td>
              </tr>
            ))}
          </Table>
        )}
      </section>
      <p className="mt-4 text-[13px] text-encre-doux">{t('Pour attribuer une matière à un enseignant, ouvrez la page « Enseignants ».')}</p>
      {edition && classe && (
        <EditionMatiere
          m={edition === 'nouvelle' ? null : edition}
          classe={classe}
          onClose={() => setEdition(null)}
          onFait={(message) => { setEdition(null); toast(t(message)); setVersion((v) => v + 1); }}
        />
      )}
    </>
  );
}

function EditionMatiere({ m, classe, onClose, onFait }: { m: MatiereServeur | null; classe: ClasseServeur; onClose: () => void; onFait: (message: string) => void }) {
  const toast = useToast();
  const envoi = useRef(false);
  const [occupe, setOccupe] = useState(false);
  const [f, setF] = useState({ code: m?.code ?? '', nom: m?.nom ?? '', coef: String(m?.coefficient ?? 2), groupe: String(m?.groupe ?? 1) });
  const coef = Number(f.coef);
  const erreurs = {
    code: f.code !== '' && !/^[A-Z]{2,6}$/.test(f.code.trim()) && 'Code de 2 à 6 lettres, exemple : MATH.',
    coef: f.coef !== '' && !(Number.isInteger(coef) && coef >= 1 && coef <= 10) && 'Coefficient entier entre 1 et 10.',
  };
  const pret = f.code.trim() && f.nom.trim() && !erreurs.code && !erreurs.coef && f.coef !== '';

  const enregistrer = async () => {
    if (envoi.current || !pret) return;
    envoi.current = true;
    setOccupe(true);
    try {
      await enregistrerMatiere(classe.id, { code: f.code.trim(), nom: f.nom.trim(), coefficient: coef, groupe: Number(f.groupe) as 1 | 2 | 3 }, m?.id);
      onFait(m ? 'Matière mise à jour.' : 'Matière ajoutée.');
    } catch (e) {
      toast(erreur(e, 'La matière n’a pas été enregistrée.'));
    } finally {
      envoi.current = false;
      setOccupe(false);
    }
  };

  return (
    <Modal
      title={m ? t('Modifier la matière') : t('Ajouter une matière en {nom}', { nom: classe.nom })}
      onClose={() => !occupe && onClose()}
      footer={<><Button variant="secondary" disabled={occupe} onClick={onClose}>{t('Annuler')}</Button><Button disabled={!pret || occupe} onClick={enregistrer}>{t('Enregistrer')}</Button></>}
    >
      <Grille>
        <Champ label={t('Code')} erreur={erreurs.code}><Saisie value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} placeholder={t('MATH')} maxLength={6} /></Champ>
        <Champ label={t('Nom')}><Saisie value={f.nom} onChange={(e) => setF({ ...f, nom: e.target.value })} placeholder={t('Mathématiques')} maxLength={100} /></Champ>
        <Champ label={t('Coefficient')} erreur={erreurs.coef}><Saisie type="number" min={1} max={10} value={f.coef} onChange={(e) => setF({ ...f, coef: e.target.value })} /></Champ>
        <Champ label={t('Groupe')}><Liste value={f.groupe} onChange={(e) => setF({ ...f, groupe: e.target.value })} options={Object.entries(groupes).map(([value, label]) => ({ value, label }))} /></Champ>
      </Grille>
      {m && coef !== m.coefficient && <div className="mt-4"><Note ton="feutre">{t('Changer un coefficient modifie le calcul des moyennes des bulletins pas encore générés.')}</Note></div>}
    </Modal>
  );
}
