/**
 * Caisse en mode serveur (étape 5b, décision 085) : la secrétaire cherche un
 * élève, voit ce qu'il reste à payer, encaisse, puis télécharge le reçu PDF.
 * Tout est écrit dans MySQL ; le serveur répartit l'argent sur les tranches,
 * refuse un montant au-dessus du reste et numérote les reçus sans trou.
 */
import { Banknote, CheckCircle2, Eye, Receipt } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAuth } from '@/auth';
import { Titre } from '@/components/espace';
import { Button, EmptyState, Modal, SearchInput, Segmented, Table, Td } from '@/components/kit';
import { api, ecole, ErreurApi, nouvelleCle } from '@/lib/api';
import { BoutonRecu, type DossierServeur, Echeancier, fcfa, ListePaiements, type PaiementServeur } from '@/lib/caisseServeur';
import { Champ, Grille, Liste, Saisie } from './commun';
import { FraisLecture } from '../direction/FraisScolarite';
import { t } from '@/lib/langue';

interface EleveCaisse {
  inscription_id: number;
  eleve: { id: number; nom: string; prenom: string; matricule: string };
  classe: { id: number; nom: string };
  total: number | null;
  paye: number;
  reste: number | null;
}

interface ModeServeur {
  code: string;
  libelle: string;
  reference_obligatoire: boolean;
}

const nomComplet = (e: { nom: string; prenom: string }) => `${e.nom.toUpperCase()} ${e.prenom}`;
const cheminRecu = (id: number) => ecole(`/caisse/recus/${id}/pdf`);
const message = (e: unknown, defaut: string) => (e instanceof ErreurApi ? e.premier : defaut);
const libelleReste = (e: EleveCaisse) => (e.reste === null ? 'Prix pas fixé' : e.reste ? fcfa(e.reste) : 'Soldé');

/** Liste des élèves de l'année (recherche par nom ou matricule), relue après chaque paiement. */
function useElevesCaisse(recherche: string, version: number) {
  const [eleves, setEleves] = useState<EleveCaisse[]>([]);
  const [chargement, setChargement] = useState(true);
  const [erreur, setErreur] = useState('');
  useEffect(() => {
    let annule = false;
    const minuteur = setTimeout(async () => {
      setChargement(true);
      try {
        const q = recherche.trim();
        const r = await api<{ data: EleveCaisse[] }>(ecole(`/caisse/eleves${q ? `?recherche=${encodeURIComponent(q)}` : ''}`));
        if (!annule) {
          setEleves(r.data);
          setErreur('');
        }
      } catch (e) {
        if (!annule) setErreur(message(e, 'La liste des élèves n’a pas pu être chargée.'));
      } finally {
        if (!annule) setChargement(false);
      }
    }, 250);
    return () => {
      annule = true;
      clearTimeout(minuteur);
    };
  }, [recherche, version]);
  return { eleves, chargement, erreur };
}

/** Dossier d'un élève : situation, tranches et paiements. */
function useDossier(inscriptionId: number | null) {
  const [dossier, setDossier] = useState<DossierServeur | null>(null);
  const [erreur, setErreur] = useState('');
  useEffect(() => {
    setDossier(null);
    setErreur('');
    if (inscriptionId === null) return;
    let annule = false;
    api<{ data: DossierServeur }>(ecole(`/caisse/inscriptions/${inscriptionId}`))
      .then((r) => {
        if (!annule) setDossier(r.data);
      })
      .catch((e: unknown) => {
        if (!annule) setErreur(message(e, 'La situation de l’élève n’a pas pu être chargée.'));
      });
    return () => {
      annule = true;
    };
  }, [inscriptionId]);
  return { dossier, erreur };
}

export function CaisseServeur() {
  const { session } = useAuth();
  const [onglet, setOnglet] = useState<'eleves' | 'frais'>('eleves');
  const [q, setQ] = useState('');
  const [version, setVersion] = useState(0);
  const [encaisser, setEncaisser] = useState<EleveCaisse | 'choisir' | null>(null);
  const [voir, setVoir] = useState<EleveCaisse | null>(null);
  const { eleves, chargement, erreur } = useElevesCaisse(q, version);

  return (
    <>
      <Titre titre={t('Caisse')} texte={t('Encaissez les paiements et téléchargez les reçus. Le serveur répartit l’argent sur les tranches, de la plus ancienne à la plus récente.')} action={<Button icon={Banknote} onClick={() => setEncaisser('choisir')}>{t('Encaisser un paiement')}</Button>} />
      <div className="mb-5"><Segmented label={t('Vue')} value={onglet} onChange={setOnglet} options={[{ value: 'eleves', label: 'Élèves et paiements' }, { value: 'frais', label: 'Frais de l’année' }]} /></div>
      {onglet === 'frais' ? (
        <FraisLecture direction={session?.espace === 'admin'} />
      ) : (
        <section className="rounded-[22px] bg-white shadow-feuille">
          <div className="p-5 sm:p-6"><SearchInput value={q} onChange={setQ} label={t('Rechercher')} placeholder={t('Nom, prénom ou matricule')} /></div>
          {erreur ? (
            <p role="alert" className="px-6 pb-6 text-sm font-semibold text-stylo">{t(erreur)}</p>
          ) : chargement && eleves.length === 0 ? (
            <p role="status" className="px-6 pb-6 text-sm text-encre-doux">{t('Chargement…')}</p>
          ) : eleves.length === 0 ? (
            <EmptyState icon={Receipt} title={t('Aucun élève')} text="Aucun élève inscrit ne correspond à cette recherche." />
          ) : (
            <Table caption="Élèves et paiements" head={['Élève', 'Classe', 'Payé', { label: 'Reste', align: 'right' }, { label: 'Actions', sr: true }]} minWidth={760}>
              {eleves.map((e) => (
                <tr key={e.inscription_id}>
                  <Td className="font-semibold">{nomComplet(e.eleve)}<span className="block text-xs font-normal text-encre-doux">{t(e.eleve.matricule)}</span></Td>
                  <Td>{t(e.classe.nom)}</Td>
                  <Td className="chiffres">{fcfa(e.paye)}</Td>
                  <Td className={`whitespace-nowrap text-right font-semibold chiffres ${e.reste ? 'text-stylo' : 'text-valide'}`}>{libelleReste(e)}</Td>
                  <Td className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="quiet" icon={Eye} onClick={() => setVoir(e)} aria-label={t('Voir les paiements de {v1}', { v1: nomComplet(e.eleve) })}>{t('Voir')}</Button>
                      {!!e.reste && <Button size="sm" variant="quiet" icon={Banknote} onClick={() => setEncaisser(e)} aria-label={t('Encaisser pour {v1}', { v1: nomComplet(e.eleve) })}>{t('Encaisser')}</Button>}
                    </div>
                  </Td>
                </tr>
              ))}
            </Table>
          )}
        </section>
      )}
      {voir && <DossierEleve eleve={voir} onClose={() => setVoir(null)} />}
      {encaisser && <EncaissementServeur depart={encaisser === 'choisir' ? null : encaisser} onClose={() => setEncaisser(null)} onFait={() => setVersion((v) => v + 1)} />}
    </>
  );
}

function DossierEleve({ eleve, onClose }: { eleve: EleveCaisse; onClose: () => void }) {
  const { dossier, erreur } = useDossier(eleve.inscription_id);
  return (
    <Modal title={nomComplet(eleve.eleve)} lead={`${eleve.classe.nom} · ${eleve.eleve.matricule}`} onClose={onClose} width="max-w-2xl" footer={<Button variant="secondary" onClick={onClose}>{t('Fermer')}</Button>}>
      {erreur ? <p role="alert" className="text-sm font-semibold text-stylo">{t(erreur)}</p> : !dossier ? <p role="status" className="text-sm text-encre-doux">{t('Chargement…')}</p> : (
        <div className="space-y-5">
          {dossier.situation ? <Echeancier situation={dossier.situation} /> : <p className="text-sm text-encre-doux">{t('Le prix de l’année n’est pas encore fixé pour ce niveau.')}</p>}
          <ListePaiements paiements={dossier.paiements} cheminRecu={cheminRecu} />
        </div>
      )}
    </Modal>
  );
}

function ChoisirEleveServeur({ onChoisir }: { onChoisir: (e: EleveCaisse) => void }) {
  const [q, setQ] = useState('');
  const { eleves, chargement, erreur } = useElevesCaisse(q, 0);
  return (
    <div className="space-y-3">
      <SearchInput value={q} onChange={setQ} label={t('Élève')} placeholder={t('Nom, prénom ou matricule')} />
      {erreur ? <p role="alert" className="text-sm font-semibold text-stylo">{t(erreur)}</p> : chargement && eleves.length === 0 ? <p role="status" className="text-sm text-encre-doux">{t('Chargement…')}</p> : (
        <ul className="max-h-64 divide-y divide-papier-2 overflow-y-auto rounded-xl border border-papier-2">
          {eleves.length === 0 && <li className="p-3 text-sm text-encre-doux">{t('Aucun élève trouvé.')}</li>}
          {eleves.map((e) => (
            <li key={e.inscription_id}>
              <button type="button" disabled={!e.reste} onClick={() => onChoisir(e)} className="flex w-full cursor-pointer items-center justify-between gap-3 px-3 py-2.5 text-left text-sm hover:bg-papier disabled:cursor-default disabled:opacity-60">
                <span><b>{nomComplet(e.eleve)}</b><span className="block text-xs text-encre-doux">{t(e.classe.nom)} · {t(e.eleve.matricule)}</span></span>
                <span className={`chiffres text-[13px] font-semibold ${e.reste ? 'text-stylo' : 'text-valide'}`}>{libelleReste(e)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function RecuFait({ eleve, fait, onClose }: { eleve: EleveCaisse; fait: { paiement: PaiementServeur; reste: number }; onClose: () => void }) {
  const { paiement, reste } = fait;
  return (
    <Modal title={t('Paiement enregistré')} onClose={onClose} footer={<Button variant="secondary" onClick={onClose}>{t('Fermer')}</Button>}>
      <div className="flex flex-col items-center text-center">
        <span className="grid size-14 place-items-center rounded-2xl bg-valide-50 text-valide"><CheckCircle2 className="size-7" aria-hidden /></span>
        <p className="mt-3 font-display text-[28px] font-extrabold chiffres">{fcfa(paiement.montant)}</p>
        <p className="text-encre-doux">{nomComplet(eleve.eleve)} · {paiement.repartition.map((r) => r.libelle).join(', ')}</p>
        <div className="mt-5 w-full space-y-2 rounded-xl bg-papier p-4 text-left text-sm">
          <p className="flex justify-between"><span className="text-encre-doux">{t('Reçu')}</span><b className="chiffres">{paiement.recu?.numero ?? '—'}</b></p>
          <p className="flex justify-between"><span className="text-encre-doux">{t('Mode')}</span><b>{t(paiement.mode)}{paiement.reference ? ` · ${paiement.reference}` : ''}</b></p>
          <p className="flex justify-between"><span className="text-encre-doux">{t('Reste à payer')}</span><b className={reste ? 'text-stylo' : 'text-valide'}>{reste ? fcfa(reste) : t('Scolarité soldée')}</b></p>
        </div>
        {paiement.recu && <div className="mt-4"><BoutonRecu chemin={cheminRecu(paiement.recu.id)} numero={paiement.recu.numero} /></div>}
      </div>
    </Modal>
  );
}

function EncaissementServeur({ depart, onClose, onFait }: { depart: EleveCaisse | null; onClose: () => void; onFait: () => void }) {
  const [eleve, setEleve] = useState<EleveCaisse | null>(depart);
  const { dossier, erreur: erreurDossier } = useDossier(eleve?.inscription_id ?? null);
  const [modes, setModes] = useState<ModeServeur[]>([]);
  const [somme, setSomme] = useState('');
  const [mode, setMode] = useState('especes');
  const [reference, setReference] = useState('');
  const [payeur, setPayeur] = useState('');
  const [telephone, setTelephone] = useState('');
  // Une seule clé pour toute la fenêtre : un double clic ou un nouvel essai ne compte qu'une fois.
  const [cle] = useState(nouvelleCle);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState('');
  const [champs, setChamps] = useState<Record<string, string[]>>({});
  const [fait, setFait] = useState<{ paiement: PaiementServeur; reste: number } | null>(null);

  useEffect(() => {
    api<{ data: ModeServeur[] }>(ecole('/caisse/modes'))
      .then((r) => setModes(r.data))
      .catch((e: unknown) => setErreur(message(e, 'Les modes de paiement n’ont pas pu être chargés.')));
  }, []);

  const reste = dossier?.situation?.reste ?? 0;
  const n = Number(somme.replace(/\s/g, ''));
  const modeChoisi = modes.find((m) => m.code === mode);
  const champ = (k: string) => champs[k]?.[0];

  const controler = (): Record<string, string[]> => {
    if (!n || n <= 0) return { montant: ['Saisissez un montant.'] };
    if (n > reste) return { montant: [`Le reste à payer est de ${fcfa(reste)}.`] };
    if (modeChoisi?.reference_obligatoire && !reference.trim()) return { reference_externe: ['La référence de la transaction est obligatoire.'] };
    if (!payeur.trim()) return { payeur_nom: ['Indiquez qui paie.'] };
    return {};
  };

  const envoyer = async () => {
    if (!eleve || envoi) return;
    setErreur('');
    const fautes = controler();
    setChamps(fautes);
    if (Object.keys(fautes).length) return;
    setEnvoi(true);
    try {
      const r = await api<{ data: DossierServeur & { paiement: PaiementServeur } }>(ecole(`/caisse/inscriptions/${eleve.inscription_id}/paiements`), 'POST', {
        montant: n,
        mode,
        reference_externe: reference.trim() || null,
        payeur_nom: payeur.trim(),
        payeur_telephone: telephone.trim() || null,
        cle_idempotence: cle,
      });
      setFait({ paiement: r.data.paiement, reste: r.data.situation?.reste ?? 0 });
      onFait();
    } catch (e) {
      if (e instanceof ErreurApi && Object.keys(e.champs).length) setChamps(e.champs);
      else setErreur(message(e, 'Le paiement n’a pas pu être enregistré.'));
    } finally {
      setEnvoi(false);
    }
  };

  if (fait && eleve) return <RecuFait eleve={eleve} fait={fait} onClose={onClose} />;

  return (
    <Modal
      title={t('Encaisser un paiement')}
      onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>{t('Annuler')}</Button><Button icon={Banknote} disabled={!eleve || !dossier?.situation || envoi} onClick={envoyer}>{envoi ? t('Enregistrement…') : t('Encaisser{v1}', { v1: n > 0 ? ` ${fcfa(n)}` : '' })}</Button></>}
    >
      <div className="space-y-4">
        {!eleve ? <ChoisirEleveServeur onChoisir={setEleve} /> : (
          <>
            <div className="flex items-center justify-between gap-3 rounded-xl bg-papier px-3 py-2.5 text-sm">
              <span><b>{nomComplet(eleve.eleve)}</b><span className="block text-xs text-encre-doux">{t(eleve.classe.nom)} · {t(eleve.eleve.matricule)}</span></span>
              {!depart && <button type="button" onClick={() => setEleve(null)} className="cursor-pointer text-[13px] font-semibold text-brand-700 hover:underline">{t('Changer')}</button>}
            </div>
            {erreurDossier && <p role="alert" className="text-sm font-semibold text-stylo">{t(erreurDossier)}</p>}
            {dossier && !dossier.situation && <p className="text-sm text-stylo">{t('Le prix de l’année n’est pas encore fixé pour ce niveau : l’administration doit d’abord le fixer.')}</p>}
            {dossier?.situation && <Echeancier situation={dossier.situation} />}
          </>
        )}
        {eleve && dossier?.situation && (
          <>
            <Grille>
              <Champ label={t('Montant (FCFA)')} erreur={champ('montant')}><Saisie inputMode="numeric" value={somme} onChange={(x) => setSomme(x.target.value.replace(/[^\d\s]/g, ''))} placeholder="50 000" /></Champ>
              <Champ label={t('Mode de paiement')} erreur={champ('mode')}><Liste value={mode} onChange={(x) => setMode(x.target.value)} options={modes.map((m) => ({ value: m.code, label: m.libelle }))} /></Champ>
              {modeChoisi?.reference_obligatoire && <Champ label={t('Référence de la transaction')} erreur={champ('reference_externe')} className="sm:col-span-2" aide={t('Le numéro reçu par SMS (MoMo, Orange Money) ou du virement.')}><Saisie value={reference} onChange={(x) => setReference(x.target.value)} placeholder={t('MP261127.0915.A12')} /></Champ>}
              <Champ label={t('Nom de la personne qui paie')} erreur={champ('payeur_nom')}><Saisie value={payeur} onChange={(x) => setPayeur(x.target.value)} autoComplete="off" /></Champ>
              <Champ label={t('Téléphone (facultatif)')} erreur={champ('payeur_telephone')}><Saisie inputMode="tel" value={telephone} onChange={(x) => setTelephone(x.target.value)} placeholder="677 12 34 56" /></Champ>
            </Grille>
            {reste > 0 && <button type="button" onClick={() => setSomme(String(reste))} className="cursor-pointer text-[13px] font-semibold text-brand-700 hover:underline">{t('Payer tout le reste (')}{fcfa(reste)})</button>}
          </>
        )}
        {(erreur || champ('cle_idempotence')) && <p role="alert" className="rounded-xl bg-stylo-50 p-3 text-sm font-semibold text-stylo-700">{t(erreur) || champ('cle_idempotence')}</p>}
      </div>
    </Modal>
  );
}
