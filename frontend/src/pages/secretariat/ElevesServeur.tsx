import { Camera, Pencil, Users2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Titre } from '@/components/espace';
import { Avatar, Button, EmptyState, Modal, Pill, SearchInput, Segmented, Table, Td, useToast } from '@/components/kit';
import { ErreurApi } from '@/lib/api';
import { chargerEleves, chargerFiche, envoyerPhoto, libelleLien, modifierFiche, urlPhoto, type EleveServeur, type FicheEleve } from '@/lib/elevesServeur';
import { Champ, dateFr, Grille, Liste, Note, Saisie } from './commun';
import { t } from '@/lib/langue';

/* Page « Élèves » en mode serveur (branchement du lot 2a). */

const erreur = (e: unknown, defaut: string) => (e instanceof ErreurApi ? e.premier : defaut);
type Filtre = '' | 'actif' | 'ancien' | 'transfere' | 'exclu';
const STATUTS: Record<EleveServeur['statut'], { label: string; ton: 'valide' | 'neutre' | 'feutre' | 'stylo' }> = {
  actif: { label: 'Inscrit', ton: 'valide' }, ancien: { label: 'Ancien', ton: 'neutre' }, transfere: { label: 'Transféré', ton: 'feutre' }, exclu: { label: 'Exclu', ton: 'stylo' },
};
const PAR_PAGE = 50;

export function ElevesServeur() {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [recherche, setRecherche] = useState('');
  const [statut, setStatut] = useState<Filtre>('actif');
  const [page, setPage] = useState(1);
  const [liste, setListe] = useState<EleveServeur[]>([]);
  const [total, setTotal] = useState(0);
  const [version, setVersion] = useState(0);
  const [ouvert, setOuvert] = useState<number | null>(null);

  // La recherche part 300 ms après la dernière frappe.
  useEffect(() => {
    const tv = setTimeout(() => { setRecherche(q.trim()); setPage(1); }, 300);
    return () => clearTimeout(tv);
  }, [q]);

  useEffect(() => {
    let actif = true;
    chargerEleves({ recherche, statut, page })
      .then((r) => { if (actif) { setListe(r.data); setTotal(r.meta.total); } })
      .catch((e: unknown) => actif && toast(erreur(e, 'Élèves indisponibles.')));
    return () => { actif = false; };
  }, [recherche, statut, page, version, toast]);

  const pages = Math.max(1, Math.ceil(total / PAR_PAGE));
  return (
    <>
      <Titre titre={t('Élèves')} texte={t('Fiches des élèves de l’école. Pour inscrire un élève, ouvrez la page « Inscriptions ».')} />
      <section className="rounded-[22px] bg-white shadow-feuille">
        <div className="flex flex-col gap-4 p-5 sm:p-6 md:flex-row md:items-center md:justify-between">
          <Segmented label={t('Statut')} value={statut} onChange={(v) => { setStatut(v); setPage(1); }} options={[{ value: 'actif', label: 'Inscrits' }, { value: 'ancien', label: 'Anciens' }, { value: 'transfere', label: 'Transférés' }, { value: 'exclu', label: 'Exclus' }, { value: '', label: 'Tous' }]} />
          <SearchInput value={q} onChange={setQ} label={t('Rechercher')} placeholder={t('Nom, prénom ou matricule')} className="md:max-w-xs" />
        </div>
        {liste.length === 0 ? <EmptyState icon={Users2} title={t('Aucun élève')} text="Aucun élève ne correspond à ces critères." /> : (
          <Table caption="Élèves" head={['Élève', 'Matricule', 'Classe', 'Parent principal', 'Statut']} minWidth={820}>
            {liste.map((e) => (
              <tr key={e.id} className="cursor-pointer hover:bg-papier/60" onClick={() => setOuvert(e.id)}>
                <Td>
                  <button type="button" className="flex cursor-pointer items-center gap-3 text-left" onClick={(x) => { x.stopPropagation(); setOuvert(e.id); }}>
                    <Avatar name={`${e.prenom} ${e.nom}`} photo={e.a_photo ? urlPhoto(e.id) : undefined} />
                    <span><span className="block font-semibold">{t(e.nom)} {t(e.prenom)}</span><span className="text-xs text-encre-doux">{t('Né')}{e.sexe === 'F' ? 'e' : ''} {t('le')} {dateFr(e.date_naissance)}</span></span>
                  </button>
                </Td>
                <Td className="font-mono text-[13px]">{e.matricule ?? '—'}</Td>
                <Td>{e.classe_actuelle?.nom ?? '—'}</Td>
                <Td>{e.tuteur_principal ? <><p>{t(e.tuteur_principal.nom)} {e.tuteur_principal.prenom ?? ''}</p><p className="text-xs text-encre-doux">{t(e.tuteur_principal.telephone)}</p></> : '—'}</Td>
                <Td><Pill tone={STATUTS[e.statut].ton}>{t(STATUTS[e.statut].label)}</Pill></Td>
              </tr>
            ))}
          </Table>
        )}
        {pages > 1 && (
          <div className="flex items-center justify-between gap-3 border-t border-papier-ligne/70 p-4 text-sm">
            <span className="text-encre-doux">{total} {t('élèves · page')} {page} {t('sur')} {pages}</span>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>{t('Précédente')}</Button>
              <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>{t('Suivante')}</Button>
            </div>
          </div>
        )}
      </section>
      {ouvert !== null && <FicheModal id={ouvert} onClose={() => setOuvert(null)} onChange={() => setVersion((v) => v + 1)} />}
    </>
  );
}

function FicheModal({ id, onClose, onChange }: { id: number; onClose: () => void; onChange: () => void }) {
  const toast = useToast();
  const [fiche, setFiche] = useState<FicheEleve | null>(null);
  const [edition, setEdition] = useState(false);
  const [photoVersion, setPhotoVersion] = useState(0);
  const [envoi, setEnvoi] = useState(false);
  const fichier = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let actif = true;
    chargerFiche(id).then((f) => actif && setFiche(f)).catch((e: unknown) => actif && toast(erreur(e, 'Fiche indisponible.')));
    return () => { actif = false; };
  }, [id, toast]);

  const choisirPhoto = async (f: File | undefined) => {
    if (!f || !fiche || envoi) return;
    setEnvoi(true);
    try {
      await envoyerPhoto(fiche.id, f);
      setFiche({ ...fiche, a_photo: true });
      setPhotoVersion((v) => v + 1);
      onChange();
      toast(t('Photo enregistrée.'));
    } catch (e) {
      toast(erreur(e, 'La photo n’a pas été enregistrée.'));
    } finally {
      setEnvoi(false);
      if (fichier.current) fichier.current.value = '';
    }
  };

  if (!fiche) return <Modal title={t('Fiche de l’élève')} onClose={onClose}><p className="text-sm text-encre-doux">{t('Chargement…')}</p></Modal>;
  if (edition) return <EditionFiche fiche={fiche} onClose={() => setEdition(false)} onFait={(f) => { setFiche(f); setEdition(false); onChange(); toast(t('Fiche mise à jour.')); }} />;

  const lignes: [string, string][] = [
    ['Matricule', fiche.matricule ?? '—'], ['Classe', fiche.classe_actuelle?.nom ?? '—'],
    ['Né(e) le', `${dateFr(fiche.date_naissance)}${fiche.lieu_naissance ? ` à ${fiche.lieu_naissance}` : ''}`], ['Sexe', fiche.sexe === 'F' ? 'Féminin' : 'Masculin'],
    ['Nationalité', fiche.nationalite ?? '—'], ['Adresse', fiche.adresse ?? '—'],
  ];
  return (
    <Modal title={`${fiche.nom} ${fiche.prenom}`} lead={t(STATUTS[fiche.statut].label)} width="max-w-2xl" onClose={onClose} footer={<><Button variant="secondary" icon={Pencil} onClick={() => setEdition(true)}>{t('Modifier la fiche')}</Button><Button onClick={onClose}>{t('Fermer')}</Button></>}>
      <div className="flex items-center gap-4">
        <Avatar size="xl" name={`${fiche.prenom} ${fiche.nom}`} photo={fiche.a_photo ? `${urlPhoto(fiche.id)}?v=${photoVersion}` : undefined} />
        <div>
          <input ref={fichier} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" id="photo-eleve" onChange={(e) => choisirPhoto(e.target.files?.[0])} />
          <Button size="sm" variant="secondary" icon={Camera} disabled={envoi} onClick={() => fichier.current?.click()}>{fiche.a_photo ? t('Changer la photo') : t('Ajouter une photo')}</Button>
          <p className="mt-1 text-xs text-encre-doux">{t('Facultatif. JPEG, PNG ou WebP.')}</p>
        </div>
      </div>
      <dl className="mt-5 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
        {lignes.map(([k, v]) => <div key={k}><dt className="text-[13px] text-encre-doux">{t(k)}</dt><dd className="font-semibold">{t(v)}</dd></div>)}
      </dl>
      {fiche.informations_medicales && <div className="mt-4"><Note ton="feutre">{t('Santé :')} {t(fiche.informations_medicales)}</Note></div>}
      <p className="field-label mt-6">{t('Parents et tuteurs')}</p>
      <ul className="divide-y divide-papier-ligne/70 text-sm">
        {fiche.tuteurs.map((tv) => (
          <li key={tv.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <span><b>{t(tv.nom)} {tv.prenom ?? ''}</b> · {libelleLien(tv.lien)}{tv.est_principal && t(' · principal')}</span>
            <span className="chiffres text-encre-doux">{t(tv.telephone)}</span>
          </li>
        ))}
      </ul>
      {fiche.scolarite.length > 0 && (
        <>
          <p className="field-label mt-6">{t('Scolarité')}</p>
          <ul className="space-y-1 text-sm">
            {fiche.scolarite.map((s) => <li key={`${s.annee}-${s.classe}`}><b>{t(s.annee)}</b> · {t(s.classe)}{s.decision_fin_annee ? ` · ${s.decision_fin_annee}` : ''}{s.motif_sortie ? t(' · sortie : {motif_sortie}', { motif_sortie: s.motif_sortie }) : ''}</li>)}
          </ul>
        </>
      )}
    </Modal>
  );
}

function EditionFiche({ fiche, onClose, onFait }: { fiche: FicheEleve; onClose: () => void; onFait: (f: FicheEleve) => void }) {
  const envoi = useRef(false);
  const [occupe, setOccupe] = useState(false);
  const [champs, setChamps] = useState<Record<string, string[]>>({});
  const [f, setF] = useState({
    nom: fiche.nom, prenom: fiche.prenom, sexe: fiche.sexe, date_naissance: fiche.date_naissance, lieu_naissance: fiche.lieu_naissance ?? '',
    nationalite: fiche.nationalite ?? '', adresse: fiche.adresse ?? '', informations_medicales: fiche.informations_medicales ?? '',
  });
  const err = (k: string) => champs[k]?.[0];
  const pret = f.nom.trim() && f.prenom.trim() && f.date_naissance;
  const enregistrer = async () => {
    if (envoi.current || !pret) return;
    envoi.current = true;
    setOccupe(true);
    setChamps({});
    try {
      onFait(await modifierFiche(fiche.id, {
        nom: f.nom.trim(), prenom: f.prenom.trim(), sexe: f.sexe, date_naissance: f.date_naissance,
        lieu_naissance: f.lieu_naissance.trim() || null, nationalite: f.nationalite.trim() || null, adresse: f.adresse.trim() || null, informations_medicales: f.informations_medicales.trim() || null,
      }));
    } catch (e) {
      setChamps(e instanceof ErreurApi && Object.keys(e.champs).length ? e.champs : { general: [erreur(e, 'La fiche n’a pas été enregistrée.')] });
    } finally {
      envoi.current = false;
      setOccupe(false);
    }
  };
  return (
    <Modal title={t('Modifier la fiche')} lead={`${fiche.nom} ${fiche.prenom}`} onClose={() => !occupe && onClose()} footer={<><Button variant="secondary" disabled={occupe} onClick={onClose}>{t('Annuler')}</Button><Button disabled={!pret || occupe} onClick={enregistrer}>{t('Enregistrer')}</Button></>}>
      <ChampsFiche f={f} setF={setF} err={err} />
      {err('general') && <div className="mt-4"><Note ton="feutre">{err('general')}</Note></div>}
    </Modal>
  );
}

export interface FicheForm { nom: string; prenom: string; sexe: 'M' | 'F'; date_naissance: string; lieu_naissance: string; nationalite: string; adresse: string; informations_medicales: string }

/** Champs de la fiche, partagés avec la nouvelle inscription. */
export function ChampsFiche({ f, setF, err }: { f: FicheForm; setF: (f: FicheForm) => void; err: (k: string) => string | undefined }) {
  return (
    <Grille>
      <Champ label={t('Nom')} erreur={err('nom')}><Saisie value={f.nom} onChange={(e) => setF({ ...f, nom: e.target.value })} maxLength={100} /></Champ>
      <Champ label={t('Prénom')} erreur={err('prenom')}><Saisie value={f.prenom} onChange={(e) => setF({ ...f, prenom: e.target.value })} maxLength={100} /></Champ>
      <Champ label={t('Sexe')} erreur={err('sexe')}><Liste value={f.sexe} onChange={(e) => setF({ ...f, sexe: e.target.value as 'M' | 'F' })} options={[{ value: 'M', label: 'Masculin' }, { value: 'F', label: 'Féminin' }]} /></Champ>
      <Champ label={t('Date de naissance')} erreur={err('date_naissance')}><Saisie type="date" value={f.date_naissance} onChange={(e) => setF({ ...f, date_naissance: e.target.value })} /></Champ>
      <Champ label={t('Lieu de naissance')} erreur={err('lieu_naissance')}><Saisie value={f.lieu_naissance} onChange={(e) => setF({ ...f, lieu_naissance: e.target.value })} maxLength={100} /></Champ>
      <Champ label={t('Nationalité')} erreur={err('nationalite')}><Saisie value={f.nationalite} onChange={(e) => setF({ ...f, nationalite: e.target.value })} maxLength={60} /></Champ>
      <Champ label={t('Adresse')} className="sm:col-span-2" erreur={err('adresse')}><Saisie value={f.adresse} onChange={(e) => setF({ ...f, adresse: e.target.value })} maxLength={255} placeholder={t('Exemple : Bastos, Yaoundé')} /></Champ>
      <Champ label={t('Informations de santé (facultatif)')} className="sm:col-span-2" erreur={err('informations_medicales')}><Saisie value={f.informations_medicales} onChange={(e) => setF({ ...f, informations_medicales: e.target.value })} maxLength={2000} placeholder={t('Exemple : asthme, allergie')} /></Champ>
    </Grille>
  );
}
