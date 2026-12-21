/**
 * Clôture de caisse en mode serveur (décision 088). Exemple : depuis la
 * dernière clôture, 120 000 FCFA sont entrés en espèces et 15 000 sont sortis.
 * Avec un fond de 50 000, la caisse devrait contenir 155 000. La secrétaire
 * compte les billets : 154 000 → écart −1 000, à expliquer. Le serveur refait
 * le calcul lui-même ; l'administration peut ensuite commenter la clôture.
 */
import { Banknote, Lock, Vault } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Bloc, Titre } from '@/components/espace';
import { Button, Modal, Table, Td, useToast } from '@/components/kit';
import { api, ecole, ErreurApi } from '@/lib/api';
import { fcfa } from '@/lib/caisseServeur';
import { Champ, dateHeureFr, Saisie, useDroit, Zone } from './commun';
import { t } from '@/lib/langue';

interface EnCours {
  depuis_le: string | null;
  nombre: number;
  entrees_especes: number;
  sorties_especes: number;
  net_electronique: number;
  par_mode: { mode: string; nature: string; entrees: number; sorties: number }[];
}

interface ClotureFaite {
  id: number;
  date: string;
  par: string;
  nombre_operations: number;
  fond_caisse: number;
  attendu: number;
  compte: number;
  ecart: number;
  net_electronique: number;
  explication: string | null;
  controle: { par: string | null; le: string; commentaire: string } | null;
}

interface Apercu {
  en_cours: EnCours;
  fond_propose: number;
  coupures: number[];
  clotures: ClotureFaite[];
}

const message = (e: unknown, defaut: string) => (e instanceof ErreurApi ? e.premier : defaut);
const signe = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${fcfa(Math.abs(n))}`;

export function ClotureServeur() {
  const peut = useDroit();
  const toast = useToast();
  const [version, setVersion] = useState(0);
  const [apercu, setApercu] = useState<Apercu | null>(null);
  const [erreur, setErreur] = useState('');
  const [fond, setFond] = useState<string | null>(null);
  const [billets, setBillets] = useState<Record<number, string>>({});
  const [explication, setExplication] = useState('');
  const [essai, setEssai] = useState(false);
  const [erreurEnvoi, setErreurEnvoi] = useState('');
  const [envoi, setEnvoi] = useState(false);
  // Le serveur a demandé une explication (chiffres changés pendant le comptage) : le champ reste visible.
  const [forcerExplication, setForcerExplication] = useState(false);
  const enCours = useRef(false);
  const [commenter, setCommenter] = useState<ClotureFaite | null>(null);
  const relire = () => setVersion((v) => v + 1);

  useEffect(() => {
    let annule = false;
    api<{ data: Apercu }>(ecole('/clotures'))
      .then((r) => {
        if (annule) return;
        setApercu(r.data);
        setErreur('');
      })
      .catch((e: unknown) => {
        if (!annule) setErreur(message(e, 'La caisse n’a pas pu être chargée.'));
      });
    return () => {
      annule = true;
    };
  }, [version]);

  const peutCloturer = peut('clotures');
  const peutCommenter = peut('journal.voir');
  const fondTexte = fond ?? String(apercu?.fond_propose ?? '');
  const fondVide = fondTexte.trim() === '';
  const fondN = Number(fondTexte) || 0;
  const a = apercu?.en_cours;
  const attendu = a ? fondN + a.entrees_especes - a.sorties_especes : 0;
  const compte = (apercu?.coupures ?? []).reduce((s, c) => s + c * (Number(billets[c]) || 0), 0);
  const ecart = compte - attendu;
  // Un fond différent de la dernière clôture doit aussi être expliqué (sinon on pourrait cacher un manque).
  const fondChange = !!apercu && apercu.clotures.length > 0 && fondN !== apercu.fond_propose;
  const besoinExplication = ecart !== 0 || fondChange || forcerExplication;
  const manqueExplication = besoinExplication && explication.trim().length < 5;

  const cloturer = async () => {
    setEssai(true);
    if (!apercu || fondVide || manqueExplication || enCours.current) return;
    enCours.current = true;
    setEnvoi(true);
    setErreurEnvoi('');
    const billetage = Object.fromEntries(apercu.coupures.filter((c) => Number(billets[c]) > 0).map((c) => [String(c), Number(billets[c])]));
    try {
      const r = await api<{ data: ClotureFaite }>(ecole('/clotures'), 'POST', { fond_caisse: fondN, billetage, explication: besoinExplication ? explication.trim() || null : null });
      toast(r.data.ecart === 0 ? t('Caisse clôturée sans écart.') : t('Caisse clôturée. Écart de {v1} signalé à l’administration.', { v1: signe(r.data.ecart) }));
      // Plus de formulaire tant que les nouveaux chiffres ne sont pas arrivés : pas de deuxième clôture par erreur.
      setApercu(null);
      setBillets({});
      setExplication('');
      setEssai(false);
      setFond(null);
      setForcerExplication(false);
      relire();
    } catch (e) {
      if (e instanceof ErreurApi && e.champs.explication) {
        // D'autres opérations sont arrivées pendant le comptage : chiffres relus, explication demandée.
        setForcerExplication(true);
        relire();
      }
      setErreurEnvoi(message(e, 'La clôture n’a pas pu être enregistrée.'));
    } finally {
      enCours.current = false;
      setEnvoi(false);
    }
  };

  return (
    <>
      <Titre titre={t('Clôture de caisse')} texte={t('Comptez les espèces. Le serveur calcule ce que la caisse devrait contenir depuis la dernière clôture ; l’écart est enregistré et signalé à l’administration.')} />
      {erreur && <p role="alert" className="mb-4 rounded-xl bg-stylo-50 px-4 py-3 text-sm text-stylo">{t(erreur)}</p>}
      {!apercu || erreur ? <p role="status" className="text-sm text-encre-doux">{erreur ? '' : t('Chargement…')}</p> : (
        <>
          {peutCloturer && a && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.2fr_1fr]">
              <Bloc titre={t('Comptage des espèces')} icone={Banknote}>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {apercu.coupures.map((c) => (
                    <Champ key={c} label={t('{v1} FCFA', { v1: c.toLocaleString('fr-FR') })}>
                      <Saisie inputMode="numeric" value={billets[c] ?? ''} onChange={(e) => setBillets({ ...billets, [c]: e.target.value.replace(/\D/g, '').slice(0, 6) })} placeholder="0" />
                    </Champ>
                  ))}
                </div>
                <p className="mt-5 flex justify-between rounded-xl bg-papier px-4 py-3 text-[15px]"><span>{t('Total compté')}</span><b className="chiffres">{fcfa(compte)}</b></p>
              </Bloc>
              <Bloc titre={t('Calcul')} icone={Vault}>
                <Champ label={t('Fond de caisse (FCFA)')} erreur={(essai && fondVide && 'Indiquez le fond de caisse (0 s’il n’y en a pas).') || (fondChange && `Différent de la dernière clôture (${fcfa(apercu.fond_propose)}) : expliquez pourquoi plus bas.`)} aide={t('L’argent laissé dans la caisse au départ, pour rendre la monnaie.')}>
                  <Saisie inputMode="numeric" value={fondTexte} onChange={(e) => setFond(e.target.value.replace(/\D/g, '').slice(0, 8))} />
                </Champ>
                <div className="mt-4 space-y-2 text-sm">
                  <p className="text-[13px] text-encre-doux">{a.depuis_le ? t('Depuis la clôture du {v1}', { v1: dateHeureFr(a.depuis_le) }) : t('Depuis le début')} · {a.nombre} {t('opération(s)')}</p>
                  <p className="flex justify-between"><span className="text-encre-doux">{t('Entrées en espèces')}</span><b className="chiffres">{fcfa(a.entrees_especes)}</b></p>
                  <p className="flex justify-between"><span className="text-encre-doux">{t('Sorties en espèces')}</span><b className="chiffres">{a.sorties_especes ? `− ${fcfa(a.sorties_especes)}` : fcfa(0)}</b></p>
                  <p className="flex justify-between"><span className="text-encre-doux">{t('Attendu en caisse')}</span><b className="chiffres">{fcfa(attendu)}</b></p>
                  <p className="flex justify-between"><span className="text-encre-doux">{t('Compté')}</span><b className="chiffres">{fcfa(compte)}</b></p>
                  <p className={`flex justify-between rounded-xl px-4 py-3 text-[15px] ${ecart === 0 ? 'bg-valide-50 text-valide-700' : 'bg-stylo-50 text-stylo-700'}`}><span>{t('Écart')}</span><b className="chiffres">{signe(ecart)}</b></p>
                  <p className="flex justify-between pt-2 text-[13px]"><span className="text-encre-doux">{t('Pour information : mobile money et banque')}</span><span className="chiffres">{signe(a.net_electronique)}</span></p>
                </div>
                {besoinExplication && <div className="mt-4"><Champ label={ecart !== 0 ? t('Explication de l’écart (obligatoire)') : t('Explication (obligatoire)')} erreur={essai && manqueExplication && 'Expliquez en quelques mots (5 caractères au moins).'}><Zone value={explication} onChange={(e) => setExplication(e.target.value)} placeholder={t('Exemple : monnaie rendue en trop à un parent')} /></Champ></div>}
                {erreurEnvoi && <p role="alert" className="mt-4 rounded-xl bg-stylo-50 px-4 py-3 text-sm text-stylo">{t(erreurEnvoi)}</p>}
                <Button className="mt-5 w-full" size="lg" icon={Lock} onClick={() => void cloturer()} disabled={envoi}>{envoi ? t('Enregistrement…') : t('Clôturer la caisse')}</Button>
              </Bloc>
            </div>
          )}
          <Bloc titre={t('Clôtures précédentes')} className="mt-6">
            {apercu.clotures.length === 0 ? <p className="text-sm text-encre-doux">{t('Aucune clôture pour le moment.')}</p> : (
              <div className="-mx-5 sm:-mx-6">
                <Table caption="Clôtures" head={['Date', 'Par', { label: 'Attendu', align: 'right' }, { label: 'Compté', align: 'right' }, { label: 'Écart', align: 'right' }, 'Explication et contrôle']} minWidth={800}>
                  {apercu.clotures.map((c) => (
                    <tr key={c.id}>
                      <Td className="text-[13px] chiffres">{dateHeureFr(c.date)}<p className="text-encre-doux">{c.nombre_operations} {t('opération(s)')}</p></Td>
                      <Td>{t(c.par)}</Td>
                      <Td className="text-right chiffres">{fcfa(c.attendu)}</Td>
                      <Td className="text-right chiffres">{fcfa(c.compte)}</Td>
                      <Td className={`text-right font-semibold chiffres ${c.ecart ? 'text-stylo' : 'text-valide'}`}>{signe(c.ecart)}</Td>
                      <Td className="text-[13px] text-encre-doux">
                        {c.explication || '—'}
                        {c.controle && <span className="mt-1 block text-valide">{t('Vu par')} {c.controle.par ?? t('l’administration')} : « {t(c.controle.commentaire)} »</span>}
                        {peutCommenter && !c.controle && c.ecart !== 0 && <button type="button" onClick={() => setCommenter(c)} className="mt-1 block cursor-pointer font-semibold text-brand-700 hover:underline">{t('Voir et commenter')}</button>}
                      </Td>
                    </tr>
                  ))}
                </Table>
              </div>
            )}
          </Bloc>
        </>
      )}
      {commenter && <Commenter cloture={commenter} onClose={() => setCommenter(null)} onFait={() => (toast(t('Commentaire enregistré.')), relire())} />}
    </>
  );
}

function Commenter({ cloture, onClose, onFait }: { cloture: ClotureFaite; onClose: () => void; onFait: () => void }) {
  const [commentaire, setCommentaire] = useState('');
  const [essai, setEssai] = useState(false);
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const enCours = useRef(false);
  const ok = commentaire.trim().length >= 3;

  const valider = async () => {
    setEssai(true);
    if (!ok || enCours.current) return;
    enCours.current = true;
    setEnvoi(true);
    setErreur('');
    try {
      await api(ecole(`/clotures/${cloture.id}/controle`), 'POST', { commentaire: commentaire.trim() });
      onFait();
      onClose();
    } catch (e) {
      setErreur(message(e, 'Le commentaire n’a pas pu être enregistré.'));
    } finally {
      enCours.current = false;
      setEnvoi(false);
    }
  };

  return (
    <Modal title={t('Écart de caisse')} lead={`Clôture du ${dateHeureFr(cloture.date)} par ${cloture.par} : attendu ${fcfa(cloture.attendu)}, compté ${fcfa(cloture.compte)}, écart ${signe(cloture.ecart)}.`} onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>{t('Fermer')}</Button><Button onClick={() => void valider()} disabled={envoi}>{envoi ? t('Envoi…') : t('Enregistrer')}</Button></>}>
      {cloture.explication && <p className="mb-4 rounded-xl bg-papier px-4 py-3 text-sm">« {t(cloture.explication)} »</p>}
      {erreur && <p role="alert" className="mb-4 rounded-xl bg-stylo-50 px-4 py-3 text-sm text-stylo">{t(erreur)}</p>}
      <Champ label={t('Votre commentaire')} erreur={essai && !ok && 'Écrivez un commentaire (3 caractères au moins).'}>
        <Zone value={commentaire} onChange={(e) => setCommentaire(e.target.value)} placeholder={t('Exemple : vu, à surveiller la semaine prochaine')} />
      </Champ>
    </Modal>
  );
}
