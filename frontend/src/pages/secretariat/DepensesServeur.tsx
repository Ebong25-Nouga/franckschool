import { localeDates } from '../../lib/langue';
/**
 * Dépenses en mode serveur (décision 086). Exemple : la secrétaire achète des
 * craies (15 000 FCFA, espèces) et joint la photo de la facture. Le serveur
 * donne le numéro (TRX-2026-00001), range la facture dans le dossier privé de
 * l'école et écrit une ligne au journal. Une dépense ne s'efface pas : on
 * l'annule avec un motif, ce qui crée une écriture inverse.
 */
import { Ban, Paperclip, Plus, Receipt } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Bloc, Chiffre, Titre } from '@/components/espace';
import { Button, EmptyState, IconButton, Modal, Table, Td, useToast } from '@/components/kit';
import { api, ecole, ErreurApi, nouvelleCle, telechargerFichier } from '@/lib/api';
import { fcfa } from '@/lib/caisseServeur';
import { Champ, dateHeureFr, Grille, Liste, Saisie, Zone } from './commun';
import { t } from '@/lib/langue';

interface DepenseServeur {
  id: number;
  numero: string;
  date: string;
  libelle: string;
  categorie: string;
  beneficiaire: string;
  montant: number;
  mode: string;
  reference: string | null;
  auteur: string | null;
  facture: { nom: string; taille: number };
  annulation: { le: string; par: string | null; motif: string } | null;
}

interface Resume {
  mois: string;
  total: number;
  nombre: number;
  par_categorie: { categorie: string; total: number }[];
}

interface Options {
  categories: { code: string; nom: string }[];
  modes: { code: string; libelle: string; reference_obligatoire: boolean }[];
}

const TAILLE_MAX = 5 * 1024 * 1024;
const message = (e: unknown, defaut: string) => (e instanceof ErreurApi ? e.premier : defaut);
const moisCourant = () => new Date().toLocaleDateString('fr-CA', { timeZone: 'Africa/Douala' }).slice(0, 7);
const MOIS_VALIDE = /^\d{4}-(0[1-9]|1[0-2])$/;
const nomMois = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString(localeDates(), { month: 'long', year: 'numeric' });

/** Dépenses d'un mois avec leurs totaux, relues après chaque changement. */
function useDepenses(mois: string, version: number) {
  // Chaque résultat garde son mois : jamais les chiffres d'un autre mois sous ce titre.
  const [donnees, setDonnees] = useState<{ mois: string; liste: DepenseServeur[]; resume: Resume } | null>(null);
  const [erreur, setErreur] = useState<{ mois: string; texte: string } | null>(null);
  useEffect(() => {
    let annule = false;
    api<{ data: DepenseServeur[]; meta: Resume }>(ecole(`/depenses?mois=${mois}`))
      .then((r) => {
        if (annule) return;
        setDonnees({ mois, liste: r.data, resume: r.meta });
        setErreur(null);
      })
      .catch((e: unknown) => {
        if (!annule) setErreur({ mois, texte: message(e, 'Les dépenses n’ont pas pu être chargées.') });
      });
    return () => {
      annule = true;
    };
  }, [mois, version]);
  return { donnees: donnees?.mois === mois ? donnees : null, erreur: erreur?.mois === mois ? erreur.texte : '' };
}

export function DepensesServeur() {
  const toast = useToast();
  const [mois, setMois] = useState(moisCourant);
  const [version, setVersion] = useState(0);
  const [nouvelle, setNouvelle] = useState(false);
  const [annuler, setAnnuler] = useState<DepenseServeur | null>(null);
  const { donnees, erreur } = useDepenses(mois, version);
  const relire = () => setVersion((v) => v + 1);

  const ouvrirFacture = async (d: DepenseServeur) => {
    try {
      await telechargerFichier(ecole(`/depenses/${d.id}/facture`), d.facture.nom, 'La facture');
    } catch (e) {
      toast(message(e, 'La facture n’a pas pu être ouverte.'));
    }
  };

  return (
    <>
      <Titre titre={t('Dépenses')} texte={t('Chaque dépense est enregistrée avec sa facture. Une dépense ne s’efface pas : on l’annule avec un motif.')} action={<Button icon={Plus} onClick={() => setNouvelle(true)}>{t('Enregistrer une dépense')}</Button>} />
      <div className="mb-4 flex flex-wrap items-end gap-3">
        <Champ label={t('Mois')}>
          <Saisie type="month" value={mois} max={moisCourant()} onChange={(e) => MOIS_VALIDE.test(e.target.value) && e.target.value <= moisCourant() && setMois(e.target.value)} />
        </Champ>
      </div>
      {erreur && <p role="alert" className="mb-4 rounded-xl bg-stylo-50 px-4 py-3 text-sm text-stylo">{t(erreur)}</p>}
      <div className="mb-6 grid grid-cols-1 gap-6 lg:grid-cols-[1fr_1.4fr]">
        <Chiffre label={t('Dépenses de {v1}', { v1: nomMois(mois) })} valeur={donnees ? donnees.resume.total.toLocaleString('fr-FR') : '…'} unite="FCFA" icone={Receipt} ton="feutre" detail={donnees ? `${donnees.resume.nombre} dépense(s), annulées non comptées` : 'Chargement…'} />
        <Bloc titre={t('Par catégorie')}>
          {!donnees?.resume.par_categorie.length ? <p className="text-sm text-encre-doux">{t('Aucune dépense ce mois.')}</p> : (
            <ul className="space-y-2">{donnees.resume.par_categorie.map((x) => <li key={x.categorie} className="flex justify-between text-sm"><span>{t(x.categorie)}</span><b className="chiffres">{fcfa(x.total)}</b></li>)}</ul>
          )}
        </Bloc>
      </div>
      <section className="rounded-[22px] bg-white shadow-feuille">
        {donnees && donnees.liste.length === 0 ? (
          <EmptyState icon={Receipt} title={t('Aucune dépense ce mois')} text="Les dépenses enregistrées apparaîtront ici, avec leur facture." />
        ) : (
          <Table caption="Dépenses" head={['N° et date', 'Dépense', 'Catégorie', 'Facture', { label: 'Montant', align: 'right' }, { label: 'Actions', sr: true }]} minWidth={900}>
            {(donnees?.liste ?? []).map((d) => (
              <tr key={d.id} className={d.annulation ? 'bg-papier/50' : ''}>
                <Td><p className="font-semibold chiffres">{t(d.numero)}</p><p className="text-xs text-encre-doux">{dateHeureFr(d.date)}</p></Td>
                <Td>
                  <p className={d.annulation ? 'text-encre-pale line-through' : 'font-medium'}>{t(d.libelle)}</p>
                  <p className="text-xs text-encre-doux">{t(d.beneficiaire)} · {t(d.mode)}{d.reference ? ` (${d.reference})` : ''}{d.auteur ? t(' · par {auteur}', { auteur: d.auteur }) : ''}</p>
                  {d.annulation && <p className="mt-1 text-xs font-semibold text-stylo">{t('Annulée')}{d.annulation.par ? t(' par {par}', { par: d.annulation.par }) : ''} : {t(d.annulation.motif)}</p>}
                </Td>
                <Td>{t(d.categorie)}</Td>
                <Td>
                  <button type="button" onClick={() => void ouvrirFacture(d)} className="inline-flex max-w-[14rem] items-center gap-1.5 text-left text-[13px] font-medium text-brand-700 underline-offset-2 hover:underline">
                    <Paperclip className="size-3.5 shrink-0" aria-hidden /><span className="truncate">{t(d.facture.nom)}</span>
                  </button>
                </Td>
                <Td className={`whitespace-nowrap text-right font-semibold chiffres ${d.annulation ? 'text-encre-pale line-through' : 'text-stylo'}`}>− {fcfa(d.montant)}</Td>
                <Td className="text-right">{!d.annulation && <IconButton icon={Ban} tone="stylo" label={t('Annuler {numero}', { numero: d.numero })} onClick={() => setAnnuler(d)} />}</Td>
              </tr>
            ))}
          </Table>
        )}
      </section>
      {nouvelle && <NouvelleDepenseServeur onClose={() => setNouvelle(false)} onFaite={(numero) => (toast(t('Dépense {numero} enregistrée.', { numero })), setMois(moisCourant()), relire())} />}
      {annuler && <AnnulerDepenseServeur depense={annuler} onClose={() => setAnnuler(null)} onFaite={() => (toast(t('Dépense annulée par une écriture inverse.')), relire())} />}
    </>
  );
}

function NouvelleDepenseServeur({ onClose, onFaite }: { onClose: () => void; onFaite: (numero: string) => void }) {
  const [options, setOptions] = useState<Options | null>(null);
  const [f, setF] = useState({ libelle: '', categorie: '', beneficiaire: '', montant: '', mode: '', reference: '' });
  const [facture, setFacture] = useState<File | null>(null);
  const [cle] = useState(nouvelleCle);
  const [essai, setEssai] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreurServeur, setErreurServeur] = useState('');
  const [champsServeur, setChampsServeur] = useState<Record<string, string[]>>({});

  useEffect(() => {
    let annule = false;
    api<{ data: Options }>(ecole('/depenses/options'))
      .then((r) => {
        if (annule) return;
        setOptions(r.data);
        setF((v) => ({ ...v, categorie: v.categorie || (r.data.categories[0]?.code ?? ''), mode: v.mode || (r.data.modes[0]?.code ?? '') }));
      })
      .catch((e: unknown) => {
        if (!annule) setErreurServeur(message(e, 'La liste des catégories n’a pas pu être chargée.'));
      });
    return () => {
      annule = true;
    };
  }, []);

  const mode = options?.modes.find((m) => m.code === f.mode);
  const n = Number(f.montant.replace(/\s/g, ''));
  const erreurs = {
    libelle: !f.libelle.trim() && 'Décrivez la dépense.',
    beneficiaire: !f.beneficiaire.trim() && 'Indiquez à qui l’argent a été donné.',
    montant: (!n || n <= 0) && 'Saisissez un montant.',
    reference_externe: mode?.reference_obligatoire && !f.reference.trim() && 'La référence de l’opération est obligatoire.',
    facture: (!facture && 'La facture (photo ou PDF) est obligatoire.') || (facture && facture.size > TAILLE_MAX && 'La facture ne doit pas dépasser 5 Mo.'),
  };
  const err = (k: keyof typeof erreurs | 'categorie' | 'mode') => (essai && k in erreurs && erreurs[k as keyof typeof erreurs]) || champsServeur[k]?.[0];

  const enregistrer = async () => {
    setEssai(true);
    if (Object.values(erreurs).some(Boolean) || !facture || envoi) return;
    setEnvoi(true);
    setErreurServeur('');
    setChampsServeur({});
    const corps = new FormData();
    corps.append('libelle', f.libelle.trim());
    corps.append('categorie', f.categorie);
    corps.append('beneficiaire', f.beneficiaire.trim());
    corps.append('montant', String(n));
    corps.append('mode', f.mode);
    if (mode?.reference_obligatoire && f.reference.trim()) corps.append('reference_externe', f.reference.trim());
    corps.append('cle_idempotence', cle);
    corps.append('facture', facture);
    try {
      const r = await api<{ data: DepenseServeur }>(ecole('/depenses'), 'POST', corps);
      onFaite(r.data.numero);
      onClose();
    } catch (e) {
      if (e instanceof ErreurApi) {
        setChampsServeur(e.champs);
        const visibles = ['libelle', 'categorie', 'beneficiaire', 'montant', 'mode', 'facture', ...(mode?.reference_obligatoire ? ['reference_externe'] : [])];
        setErreurServeur(Object.keys(e.champs).some((k) => visibles.includes(k)) ? '' : e.premier);
      } else {
        setErreurServeur('La dépense n’a pas pu être enregistrée.');
      }
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <Modal title={t('Enregistrer une dépense')} onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>{t('Annuler')}</Button><Button disabled={envoi || !options} onClick={() => void enregistrer()}>{envoi ? t('Envoi…') : t('Enregistrer')}</Button></>}>
      {erreurServeur && <p role="alert" className="mb-4 rounded-xl bg-stylo-50 px-4 py-3 text-sm text-stylo">{t(erreurServeur)}</p>}
      <Grille>
        <Champ label={t('Libellé')} erreur={err('libelle')} className="sm:col-span-2"><Saisie value={f.libelle} maxLength={150} onChange={(e) => setF({ ...f, libelle: e.target.value })} placeholder={t('Exemple : Rame de papier A4')} /></Champ>
        <Champ label={t('Catégorie')} erreur={err('categorie')}><Liste value={f.categorie} onChange={(e) => setF({ ...f, categorie: e.target.value })} options={(options?.categories ?? []).map((c) => ({ value: c.code, label: c.nom }))} /></Champ>
        <Champ label={t('Bénéficiaire')} erreur={err('beneficiaire')}><Saisie value={f.beneficiaire} maxLength={120} onChange={(e) => setF({ ...f, beneficiaire: e.target.value })} placeholder={t('Fournisseur ou personne')} /></Champ>
        <Champ label={t('Montant (FCFA)')} erreur={err('montant')}><Saisie inputMode="numeric" value={f.montant} onChange={(e) => setF({ ...f, montant: e.target.value.replace(/[^\d\s]/g, '') })} /></Champ>
        <Champ label={t('Mode')} erreur={err('mode')}><Liste value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })} options={(options?.modes ?? []).map((m) => ({ value: m.code, label: m.libelle }))} /></Champ>
        {mode?.reference_obligatoire && <Champ label={t('Référence de l’opération')} erreur={err('reference_externe')} className="sm:col-span-2"><Saisie value={f.reference} maxLength={100} onChange={(e) => setF({ ...f, reference: e.target.value })} placeholder={t('Exemple : MP2612140001')} /></Champ>}
        <Champ label={t('Facture')} erreur={err('facture')} aide={t('Photo (JPG, PNG, WEBP) ou PDF, 5 Mo au plus. Elle est gardée dans le dossier privé de l’école.')} className="sm:col-span-2">
          <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={(e) => setFacture(e.target.files?.[0] ?? null)} className="field-input py-2 file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-brand-800" />
        </Champ>
      </Grille>
    </Modal>
  );
}

function AnnulerDepenseServeur({ depense, onClose, onFaite }: { depense: DepenseServeur; onClose: () => void; onFaite: () => void }) {
  const [motif, setMotif] = useState('');
  const [essai, setEssai] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const enCours = useRef(false); // deux appuis dans la même image : un seul envoi
  const [erreur, setErreur] = useState('');
  const ok = motif.trim().length >= 3;

  const valider = async () => {
    setEssai(true);
    if (!ok || enCours.current) return;
    enCours.current = true;
    setEnvoi(true);
    setErreur('');
    try {
      await api(ecole(`/depenses/${depense.id}/annulation`), 'POST', { motif: motif.trim() });
      onFaite();
      onClose();
    } catch (e) {
      setErreur(message(e, 'La dépense n’a pas pu être annulée.'));
    } finally {
      enCours.current = false;
      setEnvoi(false);
    }
  };

  return (
    <Modal title={t('Annuler {numero}', { numero: depense.numero })} lead={`${depense.libelle}, ${fcfa(depense.montant)}. Une écriture inverse sera créée.`} onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>{t('Garder')}</Button><Button variant="danger" disabled={envoi} onClick={() => void valider()}>{envoi ? t('Envoi…') : t('Annuler la dépense')}</Button></>}>
      {erreur && <p role="alert" className="mb-4 rounded-xl bg-stylo-50 px-4 py-3 text-sm text-stylo">{t(erreur)}</p>}
      <Champ label={t('Motif (obligatoire)')} erreur={essai && !ok && 'Écrivez un motif d’au moins 3 caractères.'} aide={t('Le motif est enregistré dans le journal avec votre nom, la date et l’heure.')}>
        <Zone value={motif} maxLength={255} onChange={(e) => setMotif(e.target.value)} placeholder={t('Exemple : saisie en double')} />
      </Champ>
      <p className="mt-4 rounded-xl bg-papier px-3.5 py-3 text-[13px] leading-relaxed text-encre-doux">{t('La dépense d’origine reste visible, barrée. L’administrateur voit qui l’a annulée et pourquoi.')}</p>
    </Modal>
  );
}
