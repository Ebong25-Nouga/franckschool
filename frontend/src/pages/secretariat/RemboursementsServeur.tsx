/**
 * Remboursements en mode serveur (décision 087). Exemple : NGONO Marie a payé
 * 60 000 FCFA et quitte l'école. La secrétaire demande à lui rendre 20 000 FCFA ;
 * l'administration approuve ; la secrétaire remet l'argent. Le serveur crée
 * alors une sortie numérotée (TRX-2026-00031) et le « payé » de l'élève baisse.
 */
import { Plus, Undo2, Wallet } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Titre } from '@/components/espace';
import { Button, EmptyState, Modal, Pill, SearchInput, Table, Td, useToast } from '@/components/kit';
import { api, ecole, ErreurApi } from '@/lib/api';
import { fcfa } from '@/lib/caisseServeur';
import { Champ, dateHeureFr, Liste, Saisie, useDroit, Zone } from './commun';
import { t } from '@/lib/langue';

type Statut = 'en_attente' | 'approuvee' | 'refusee' | 'executee';

interface Demande {
  id: number;
  statut: Statut;
  date: string;
  eleve: string;
  classe: string;
  paiement: { id: number; transaction: string; montant: number };
  montant: number;
  motif: string;
  demandee_par: string;
  decision: { par: string | null; le: string; commentaire: string | null } | null;
  execution: { par: string | null; le: string; transaction: string | null; mode: string | null; reference: string | null } | null;
}

interface EleveTrouve {
  inscription_id: number;
  eleve: { nom: string; prenom: string; matricule: string };
  classe: { nom: string };
}

interface PaiementRemboursable {
  id: number;
  transaction: string;
  date: string;
  montant: number;
  mode: string;
  rembourse: number;
  remboursable: number;
  demande_en_cours: boolean;
}

interface Mode {
  code: string;
  libelle: string;
  reference_obligatoire: boolean;
}

const libelles: Record<Statut, string> = { en_attente: 'En attente de l’administration', approuvee: 'Approuvée, à exécuter', refusee: 'Refusée', executee: 'Exécutée' };
const tons: Record<Statut, 'feutre' | 'encre' | 'stylo' | 'valide'> = { en_attente: 'feutre', approuvee: 'encre', refusee: 'stylo', executee: 'valide' };
const message = (e: unknown, defaut: string) => (e instanceof ErreurApi ? e.premier : defaut);
const nomComplet = (e: { nom: string; prenom: string }) => `${e.nom.toUpperCase()} ${e.prenom}`;
const entier = (texte: string) => Number(texte.replace(/\s/g, ''));

export function RemboursementsServeur() {
  const peut = useDroit();
  const toast = useToast();
  const [version, setVersion] = useState(0);
  const [demandes, setDemandes] = useState<Demande[] | null>(null);
  const [erreur, setErreur] = useState('');
  const [nouvelle, setNouvelle] = useState(false);
  const [decider, setDecider] = useState<{ d: Demande; approuver: boolean } | null>(null);
  const [executer, setExecuter] = useState<Demande | null>(null);
  const relire = () => setVersion((v) => v + 1);
  const peutDemander = peut('remboursements');
  const peutDecider = peut('remboursements.approuver');

  useEffect(() => {
    let annule = false;
    api<{ data: Demande[] }>(ecole('/remboursements'))
      .then((r) => {
        if (annule) return;
        setDemandes(r.data);
        setErreur('');
      })
      .catch((e: unknown) => {
        if (!annule) setErreur(message(e, 'Les demandes n’ont pas pu être chargées.'));
      });
    return () => {
      annule = true;
    };
  }, [version]);

  return (
    <>
      <Titre titre={t('Remboursements')} texte={t('La secrétaire fait la demande, l’administration décide, puis la caisse remet l’argent approuvé.')} action={peutDemander ? <Button icon={Plus} onClick={() => setNouvelle(true)}>{t('Nouvelle demande')}</Button> : undefined} />
      <ol className="mb-6 grid gap-3 sm:grid-cols-3">
        {[['1', 'Demande', 'Avec un motif'], ['2', 'Décision', 'L’administration approuve ou refuse'], ['3', 'Exécution', 'La caisse remet l’argent']].map(([n, tv, x]) => (
          <li key={n} className="flex items-center gap-3 rounded-2xl bg-white p-4 shadow-feuille"><span className="grid size-9 place-items-center rounded-xl bg-brand-700 font-bold text-white">{t(n)}</span><span><b className="block text-sm">{t(tv)}</b><span className="text-[13px] text-encre-doux">{t(x)}</span></span></li>
        ))}
      </ol>
      {erreur && <p role="alert" className="mb-4 rounded-xl bg-stylo-50 px-4 py-3 text-sm text-stylo">{t(erreur)}</p>}
      <section className="rounded-[22px] bg-white shadow-feuille">
        {demandes === null ? <p role="status" className="p-6 text-sm text-encre-doux">{erreur ? '—' : t('Chargement…')}</p> : demandes.length === 0 ? <EmptyState icon={Undo2} title={t('Aucune demande')} text="Aucune demande de remboursement pour le moment." /> : (
          <Table caption="Demandes de remboursement" head={['Élève', 'Montant', 'Motif et décision', 'Demande', 'Statut', { label: 'Action', sr: true }]} minWidth={940}>
            {demandes.map((d) => (
              <tr key={d.id}>
                <Td className="font-semibold">{t(d.eleve)}<p className="text-xs font-normal text-encre-doux">{t(d.classe)} {t('· paiement')} {t(d.paiement.transaction)} ({fcfa(d.paiement.montant)})</p></Td>
                <Td className="whitespace-nowrap font-semibold chiffres">{fcfa(d.montant)}</Td>
                <Td className="max-w-72">
                  <p className="line-clamp-2">{t(d.motif)}</p>
                  {d.decision?.commentaire && <p className="mt-1 text-xs text-encre-doux">{d.decision.par ?? t('Administration')} : « {t(d.decision.commentaire)} »</p>}
                  {d.execution && <p className="mt-1 text-xs text-valide">{d.execution.transaction} · {d.execution.mode}{d.execution.reference ? ` (${d.execution.reference})` : ''}</p>}
                </Td>
                <Td className="text-[13px]">{dateHeureFr(d.date)}<p className="text-encre-doux">{t(d.demandee_par)}</p></Td>
                <Td><Pill tone={tons[d.statut]}>{t(libelles[d.statut])}</Pill></Td>
                <Td className="text-right">
                  {peutDemander && d.statut === 'approuvee' && <Button size="sm" icon={Wallet} onClick={() => setExecuter(d)}>{t('Exécuter')}</Button>}
                  {peutDecider && d.statut === 'en_attente' && (
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="secondary" onClick={() => setDecider({ d, approuver: false })}>{t('Refuser')}</Button>
                      <Button size="sm" onClick={() => setDecider({ d, approuver: true })}>{t('Approuver')}</Button>
                    </div>
                  )}
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </section>
      {nouvelle && <NouvelleDemande onClose={() => setNouvelle(false)} onFaite={() => (toast(t('Demande envoyée à l’administration.')), relire())} />}
      {decider && <Decision {...decider} onClose={() => setDecider(null)} onFaite={(texte) => (toast(t(texte)), relire())} />}
      {executer && <Execution demande={executer} onClose={() => setExecuter(null)} onFaite={(numero) => (toast(numero ? t('Remboursement {numero} enregistré.', { numero }) : t('Remboursement enregistré.')), relire())} />}
    </>
  );
}

/** Envoi unique : un deuxième clic pendant l'envoi est ignoré. */
function useEnvoi() {
  const enCours = useRef(false);
  const [envoi, setEnvoi] = useState(false);
  const lancer = async (travail: () => Promise<void>) => {
    if (enCours.current) return;
    enCours.current = true;
    setEnvoi(true);
    try {
      await travail();
    } finally {
      enCours.current = false;
      setEnvoi(false);
    }
  };
  return { envoi, lancer };
}

function NouvelleDemande({ onClose, onFaite }: { onClose: () => void; onFaite: () => void }) {
  const [q, setQ] = useState('');
  const [eleves, setEleves] = useState<EleveTrouve[]>([]);
  const [eleve, setEleve] = useState<EleveTrouve | null>(null);
  const [paiements, setPaiements] = useState<{ inscription: number; liste: PaiementRemboursable[] } | null>(null);
  const [paiementId, setPaiementId] = useState('');
  const [echecPaiements, setEchecPaiements] = useState(false);
  const [somme, setSomme] = useState('');
  const [motif, setMotif] = useState('');
  const [essai, setEssai] = useState(false);
  const [erreur, setErreur] = useState('');
  const [champs, setChamps] = useState<Record<string, string[]>>({});
  const { envoi, lancer } = useEnvoi();

  useEffect(() => {
    if (eleve) return;
    let annule = false;
    const minuteur = setTimeout(() => {
      const tv = q.trim();
      api<{ data: EleveTrouve[] }>(ecole(`/caisse/eleves?tous=1${tv ? `&recherche=${encodeURIComponent(tv)}` : ''}`))
        .then((r) => {
          if (annule) return;
          setEleves(r.data);
          setErreur('');
        })
        .catch((e: unknown) => {
          if (!annule) setErreur(message(e, 'La liste des élèves n’a pas pu être chargée.'));
        });
    }, 250);
    return () => {
      annule = true;
      clearTimeout(minuteur);
    };
  }, [q, eleve]);

  useEffect(() => {
    if (!eleve) return;
    let annule = false;
    setEchecPaiements(false);
    api<{ data: PaiementRemboursable[] }>(ecole(`/remboursements/inscriptions/${eleve.inscription_id}/paiements`))
      .then((r) => {
        if (annule) return;
        setPaiements({ inscription: eleve.inscription_id, liste: r.data });
        setErreur('');
        setPaiementId(String(r.data.find((p) => p.remboursable > 0 && !p.demande_en_cours)?.id ?? ''));
      })
      .catch((e: unknown) => {
        if (annule) return;
        setEchecPaiements(true);
        setErreur(message(e, 'Les paiements de l’élève n’ont pas pu être chargés.'));
      });
    return () => {
      annule = true;
    };
  }, [eleve]);

  const liste = paiements && eleve && paiements.inscription === eleve.inscription_id ? paiements.liste : null;
  const possibles = (liste ?? []).filter((p) => p.remboursable > 0 && !p.demande_en_cours);
  const p = possibles.find((x) => String(x.id) === paiementId);
  const n = entier(somme);
  const erreurs = {
    eleve: !eleve && 'Choisissez un élève.',
    paiement_id: eleve && liste && !p && (possibles.length ? 'Choisissez le paiement.' : 'Aucun paiement de cet élève ne peut être remboursé.'),
    montant: (!n || n <= 0) ? 'Saisissez le montant à rendre.' : p && n > p.remboursable && `Au plus ${fcfa(p.remboursable)} sur ce paiement.`,
    motif: motif.trim().length < 5 && 'Expliquez pourquoi (5 caractères au moins).',
  };
  const err = (k: keyof typeof erreurs) => (essai && erreurs[k]) || champs[k]?.[0];

  const envoyer = () => lancer(async () => {
    setEssai(true);
    if (Object.values(erreurs).some(Boolean) || !p) return;
    setErreur('');
    setChamps({});
    try {
      await api(ecole('/remboursements'), 'POST', { paiement_id: p.id, montant: n, motif: motif.trim() });
      onFaite();
      onClose();
    } catch (e) {
      if (e instanceof ErreurApi) {
        setChamps(e.champs);
        const autres = Object.entries(e.champs).filter(([k]) => !(k in erreurs));
        setErreur(autres.length ? t(autres[0][1][0]) : Object.keys(e.champs).length ? '' : t(e.premier));
      } else setErreur(t('La demande n’a pas pu être envoyée.'));
    }
  });

  return (
    <Modal title={t('Demander un remboursement')} lead="La demande sera envoyée à l’administration pour décision." onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>{t('Annuler')}</Button><Button onClick={() => void envoyer()} disabled={envoi}>{envoi ? t('Envoi…') : t('Envoyer la demande')}</Button></>}>
      <div className="space-y-4">
        {erreur && <p role="alert" className="rounded-xl bg-stylo-50 px-4 py-3 text-sm text-stylo">{t(erreur)}</p>}
        {eleve ? (
          <div className="flex items-center justify-between gap-3 rounded-xl bg-papier px-4 py-3 text-sm">
            <span><b>{nomComplet(eleve.eleve)}</b><span className="block text-xs text-encre-doux">{t(eleve.classe.nom)} · {t(eleve.eleve.matricule)}</span></span>
            <Button size="sm" variant="secondary" onClick={() => (setEleve(null), setPaiements(null), setPaiementId(''))}>{t('Changer')}</Button>
          </div>
        ) : (
          <div className="space-y-3">
            <SearchInput value={q} onChange={setQ} label={t('Élève')} placeholder={t('Nom, prénom ou matricule')} />
            <ul className="max-h-56 divide-y divide-papier-2 overflow-y-auto rounded-xl border border-papier-2">
              {eleves.length === 0 && <li className="p-3 text-sm text-encre-doux">{t('Aucun élève trouvé.')}</li>}
              {eleves.map((e) => (
                <li key={e.inscription_id}>
                  <button type="button" onClick={() => setEleve(e)} className="flex w-full cursor-pointer items-center justify-between gap-3 px-3 py-2.5 text-left text-sm hover:bg-papier">
                    <span><b>{nomComplet(e.eleve)}</b><span className="block text-xs text-encre-doux">{t(e.classe.nom)} · {t(e.eleve.matricule)}</span></span>
                  </button>
                </li>
              ))}
            </ul>
            {err('eleve') && <p className="text-[13px] font-medium text-stylo">{err('eleve')}</p>}
          </div>
        )}
        {eleve && (liste === null ? <p role="status" className="text-sm text-encre-doux">{echecPaiements ? t('Paiements non chargés : cliquez sur « Changer » puis choisissez à nouveau l’élève.') : t('Chargement des paiements…')}</p> : (
          <Champ label={t('Paiement concerné')} erreur={err('paiement_id')}>
            <Liste value={paiementId} onChange={(x) => (setPaiementId(x.target.value), setChamps({}))} options={possibles.length ? possibles.map((x) => ({ value: String(x.id), label: `${x.transaction} · payé ${fcfa(x.montant)} · ${x.mode} · ${x.date.slice(0, 10).split('-').reverse().join('/')} · on peut rendre ${fcfa(x.remboursable)}` })) : [{ value: '', label: 'Aucun paiement remboursable' }]} />
          </Champ>
        ))}
        <Champ label={t('Montant à rendre (FCFA)')} erreur={err('montant')} aide={p ? t('Au plus {v1}.', { v1: fcfa(p.remboursable) }) : undefined}><Saisie inputMode="numeric" value={somme} onChange={(x) => (setSomme(x.target.value.replace(/[^\d\s]/g, '')), setChamps({}))} /></Champ>
        <Champ label={t('Motif')} erreur={err('motif')}><Zone value={motif} onChange={(x) => (setMotif(x.target.value), setChamps({}))} placeholder={t('Exemple : départ de l’élève en cours d’année')} /></Champ>
      </div>
    </Modal>
  );
}

function Decision({ d, approuver, onClose, onFaite }: { d: Demande; approuver: boolean; onClose: () => void; onFaite: (texte: string) => void }) {
  const [commentaire, setCommentaire] = useState('');
  const [essai, setEssai] = useState(false);
  const [erreur, setErreur] = useState('');
  const { envoi, lancer } = useEnvoi();
  const ok = commentaire.trim().length >= 3;

  const valider = () => lancer(async () => {
    setEssai(true);
    if (!ok) return;
    setErreur('');
    try {
      await api(ecole(`/remboursements/${d.id}/decision`), 'POST', { decision: approuver ? 'approuver' : 'refuser', commentaire: commentaire.trim() });
      onFaite(approuver ? 'Remboursement approuvé : la caisse peut remettre l’argent.' : 'Demande refusée.');
      onClose();
    } catch (e) {
      setErreur(message(e, 'La décision n’a pas pu être enregistrée.'));
    }
  });

  return (
    <Modal title={approuver ? t('Approuver le remboursement') : t('Refuser le remboursement')} lead={`${fcfa(d.montant)} pour ${d.eleve} — motif : ${d.motif}`} onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>{t('Annuler')}</Button><Button variant={approuver ? 'primary' : 'danger'} onClick={() => void valider()} disabled={envoi}>{envoi ? t('Envoi…') : approuver ? t('Approuver') : t('Refuser')}</Button></>}>
      {erreur && <p role="alert" className="mb-4 rounded-xl bg-stylo-50 px-4 py-3 text-sm text-stylo">{t(erreur)}</p>}
      <Champ label={t('Commentaire (obligatoire)')} erreur={essai && !ok && 'Écrivez un commentaire (3 caractères au moins).'} aide={t('Le commentaire est enregistré dans le journal avec votre nom.')}>
        <Zone value={commentaire} onChange={(e) => setCommentaire(e.target.value)} placeholder={approuver ? t('Exemple : accord du directeur') : t('Exemple : frais non remboursables après le 1er trimestre')} />
      </Champ>
    </Modal>
  );
}

function Execution({ demande, onClose, onFaite }: { demande: Demande; onClose: () => void; onFaite: (numero: string) => void }) {
  const [modes, setModes] = useState<Mode[]>([]);
  const [mode, setMode] = useState('');
  const [reference, setReference] = useState('');
  const [essai, setEssai] = useState(false);
  const [erreur, setErreur] = useState('');
  const [champs, setChamps] = useState<Record<string, string[]>>({});
  const { envoi, lancer } = useEnvoi();

  useEffect(() => {
    let annule = false;
    api<{ data: Mode[] }>(ecole('/caisse/modes'))
      .then((r) => {
        if (annule) return;
        setModes(r.data);
        setMode((m) => m || (r.data[0]?.code ?? ''));
      })
      .catch((e: unknown) => {
        if (!annule) setErreur(message(e, 'Les modes de paiement n’ont pas pu être chargés.'));
      });
    return () => {
      annule = true;
    };
  }, []);

  const choisi = modes.find((m) => m.code === mode);
  const manqueReference = !!choisi?.reference_obligatoire && !reference.trim();

  const confirmer = () => lancer(async () => {
    setEssai(true);
    if (!choisi || manqueReference) return;
    setErreur('');
    setChamps({});
    try {
      const r = await api<{ data: Demande }>(ecole(`/remboursements/${demande.id}/execution`), 'POST', {
        mode: choisi.code, ...(choisi.reference_obligatoire ? { reference_externe: reference.trim() } : {}),
      });
      onFaite(r.data.execution?.transaction ?? '');
      onClose();
    } catch (e) {
      if (e instanceof ErreurApi) {
        setChamps(e.champs);
        setErreur(e.champs.reference_externe && choisi.reference_obligatoire ? '' : t(e.premier));
      } else setErreur(t('Le remboursement n’a pas pu être enregistré.'));
    }
  });

  return (
    <Modal title={t('Remettre l’argent')} lead={`${fcfa(demande.montant)} à remettre pour ${demande.eleve}.`} onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>{t('Annuler')}</Button><Button onClick={() => void confirmer()} disabled={envoi || !choisi}>{envoi ? t('Envoi…') : t('Confirmer la remise')}</Button></>}>
      <div className="space-y-4">
        {erreur && <p role="alert" className="rounded-xl bg-stylo-50 px-4 py-3 text-sm text-stylo">{t(erreur)}</p>}
        <Champ label={t('Mode de remise')}><Liste value={mode} onChange={(e) => setMode(e.target.value)} options={modes.map((m) => ({ value: m.code, label: m.libelle }))} /></Champ>
        {choisi?.reference_obligatoire && (
          <Champ label={t('Référence de l’opération')} erreur={(essai && manqueReference && 'La référence est obligatoire.') || champs.reference_externe?.[0]}>
            <Saisie value={reference} onChange={(e) => (setReference(e.target.value), setChamps({}))} placeholder={t('Exemple : MP2610.1234')} />
          </Champ>
        )}
        {demande.decision && <p className="text-sm text-encre-doux">{t('Approuvé par')} {demande.decision.par ?? t('l’administration')} : « {demande.decision.commentaire} »</p>}
      </div>
    </Modal>
  );
}
