import { localeDates } from '../../lib/langue';
import { Copy, KeyRound, Link2, MessageCircle, Pencil, Power, UserPlus, Users2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Titre } from '@/components/espace';
import { Avatar, Button, EmptyState, IconButton, Modal, Pill, SearchInput, Segmented, Table, Td, useToast } from '@/components/kit';
import { api, ecole, ErreurApi } from '@/lib/api';
import {
  changerStatutEnseignant, chargerClasses, chargerEnseignants, chargerMatieres, confierMatiere, enregistrerEnseignant, retirerMatiere,
  type ClasseServeur, type EnseignantServeur, type MatiereServeur,
} from '@/lib/structureServeur';
import { Champ, Grille, lienWhatsApp, Liste, Note, Saisie } from './commun';
import { t } from '@/lib/langue';

/* Enseignants en mode serveur (branchement du lot 1c). */

const erreur = (e: unknown, defaut: string) => (e instanceof ErreurApi ? e.premier : defaut);
type Filtre = 'tous' | 'permanent' | 'vacataire' | 'inactifs';

export function EnseignantsServeur() {
  const toast = useToast();
  const [tous, setTous] = useState<EnseignantServeur[]>([]);
  const [version, setVersion] = useState(0);
  const [q, setQ] = useState('');
  const [filtre, setFiltre] = useState<Filtre>('tous');
  const [edition, setEdition] = useState<EnseignantServeur | 'nouveau' | null>(null);
  const [affecter, setAffecter] = useState<EnseignantServeur | null>(null);
  const [etatCompte, setEtatCompte] = useState<EnseignantServeur | null>(null);
  const [acces, setAcces] = useState<{ e: EnseignantServeur; r: AccesEnseignant } | null>(null);
  const [envoiAcces, setEnvoiAcces] = useState<number | null>(null);

  // Lot 9b : un lien d'activation (valable 72 h) part par e-mail ; l'enseignant y choisit son mot de passe.
  const donnerAcces = async (e: EnseignantServeur) => {
    setEnvoiAcces(e.id);
    try {
      const r = await api<{ data: AccesEnseignant }>(ecole(`/enseignants/${e.id}/acces`), 'POST');
      setAcces({ e, r: r.data });
    } catch (x) {
      toast(erreur(x, 'L’accès n’a pas pu être envoyé.'));
    } finally {
      setEnvoiAcces(null);
    }
  };

  useEffect(() => {
    let actif = true;
    chargerEnseignants().then((l) => actif && setTous(l)).catch((e: unknown) => actif && toast(erreur(e, 'Enseignants indisponibles.')));
    return () => { actif = false; };
  }, [version, toast]);

  const recharger = () => setVersion((v) => v + 1);
  const tv = q.trim().toLowerCase();
  const liste = tous
    .filter((e) => (filtre === 'tous' ? true : filtre === 'inactifs' ? e.statut !== 'actif' : e.type_contrat === filtre && e.statut === 'actif'))
    .filter((e) => !tv || `${e.nom} ${e.prenom} ${e.specialite ?? ''}`.toLowerCase().includes(tv));

  return (
    <>
      <Titre titre={t('Enseignants')} texte={t('Ajoutez un enseignant, puis confiez-lui ses matières dans chaque classe.')} action={<Button icon={UserPlus} onClick={() => setEdition('nouveau')}>{t('Ajouter un enseignant')}</Button>} />
      <section className="rounded-[22px] bg-white shadow-feuille">
        <div className="flex flex-col gap-4 p-5 sm:p-6 md:flex-row md:items-center md:justify-between">
          <Segmented label={t('Filtre')} value={filtre} onChange={setFiltre} options={[{ value: 'tous', label: 'Tous', count: tous.length }, { value: 'permanent', label: 'Permanents' }, { value: 'vacataire', label: 'Vacataires' }, { value: 'inactifs', label: 'Désactivés', count: tous.filter((e) => e.statut !== 'actif').length }]} />
          <SearchInput value={q} onChange={setQ} label={t('Rechercher')} placeholder={t('Nom ou spécialité')} className="md:max-w-xs" />
        </div>
        {liste.length === 0 ? <EmptyState icon={Users2} title={t('Aucun enseignant')} text={tous.length ? 'Aucun enseignant ne correspond à ces critères.' : 'Ajoutez le premier enseignant de l’école.'} /> : (
          <Table caption="Enseignants" head={['Enseignant', 'Matières confiées', 'Contrat', 'État', { label: 'Actions', sr: true }]} minWidth={860}>
            {liste.map((e) => (
              <tr key={e.id} className={e.statut === 'actif' ? '' : 'opacity-60'}>
                <Td><div className="flex items-center gap-3"><Avatar name={`${e.prenom} ${e.nom}`} /><div><p className="font-semibold">{t(e.nom_affiche)}</p><p className="text-xs text-encre-doux">{[e.specialite, e.telephone, e.email].filter(Boolean).join(' · ')}</p></div></div></Td>
                <Td>
                  {e.matieres.length ? <p>{e.matieres.map((a) => `${a.matiere.nom} (${a.classe.nom})`).join(', ')}</p> : <span className="text-encre-doux">{t('Aucune')}</span>}
                  {e.classes_principales.length > 0 && <p className="text-xs font-semibold text-feutre-700">{t('Prof. principal :')} {e.classes_principales.map((c) => c.nom).join(', ')}</p>}
                </Td>
                <Td>{e.type_contrat === 'vacataire' ? t('Vacataire') : t('Permanent')}<p className="text-xs text-encre-doux">{e.heures_par_semaine ?? '—'} {t('h / semaine')}</p></Td>
                <Td>{e.statut === 'actif' ? <Pill tone="valide">{t('Actif')}</Pill> : <Pill tone="neutre">{t('Désactivé')}</Pill>}</Td>
                <Td className="text-right">
                  <div className="flex justify-end">
                    {e.statut === 'actif' && <IconButton icon={KeyRound} label={t('Envoyer l’accès à {nom_affiche}', { nom_affiche: e.nom_affiche })} onClick={() => envoiAcces === null && donnerAcces(e)} />}
                    <IconButton icon={Link2} label={t('Matières de {nom_affiche}', { nom_affiche: e.nom_affiche })} onClick={() => setAffecter(e)} />
                    <IconButton icon={Pencil} label={t('Modifier {nom_affiche}', { nom_affiche: e.nom_affiche })} onClick={() => setEdition(e)} />
                    <IconButton icon={Power} label={e.statut === 'actif' ? t('Désactiver le compte') : t('Réactiver le compte')} tone={e.statut === 'actif' ? 'stylo' : 'encre'} onClick={() => setEtatCompte(e)} />
                  </div>
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </section>
      {edition && <EditionEnseignant e={edition === 'nouveau' ? null : edition} onClose={() => setEdition(null)} onFait={(m) => { setEdition(null); toast(t(m)); recharger(); }} />}
      {affecter && <Affectations e={affecter} enseignants={tous} onClose={() => { setAffecter(null); recharger(); }} />}
      {acces && <AccesEnvoye e={acces.e} r={acces.r} onClose={() => setAcces(null)} />}
      {etatCompte && <CompteEnseignant e={etatCompte} onClose={() => setEtatCompte(null)} onFait={(m) => { setEtatCompte(null); toast(t(m)); recharger(); }} />}
    </>
  );
}

function EditionEnseignant({ e, onClose, onFait }: { e: EnseignantServeur | null; onClose: () => void; onFait: (m: string) => void }) {
  const envoi = useRef(false);
  const [occupe, setOccupe] = useState(false);
  const [champs, setChamps] = useState<Record<string, string[]>>({});
  const [general, setGeneral] = useState('');
  const [f, setF] = useState({
    civilite: e?.civilite ?? 'M.', nom: e?.nom ?? '', prenom: e?.prenom ?? '', specialite: e?.specialite ?? '',
    telephone: e?.telephone ?? '', email: e?.email ?? '', contrat: e?.type_contrat === 'vacataire' ? 'vacataire' : 'permanent', heures: String(e?.heures_par_semaine ?? 18),
  });
  const err = (k: string) => champs[k]?.[0];
  const pret = f.nom.trim() && f.prenom.trim() && f.specialite.trim() && (f.telephone.trim() || f.email.trim());

  const enregistrer = async () => {
    if (envoi.current || !pret) return;
    envoi.current = true;
    setOccupe(true);
    setChamps({});
    setGeneral('');
    try {
      const r = await enregistrerEnseignant({
        civilite: f.civilite, nom: f.nom.trim(), prenom: f.prenom.trim(), specialite: f.specialite.trim(),
        telephone: f.telephone.trim() || null, email: f.email.trim().toLowerCase() || null,
        type_contrat: f.contrat as 'permanent' | 'vacataire', heures_par_semaine: Number(f.heures),
      }, e?.id);
      onFait(e ? 'Enseignant mis à jour.' : r.compte_existant ? `${r.data.nom_affiche} avait déjà un compte dans l’école : il reçoit l’accès enseignant.` : `${r.data.nom_affiche} est ajouté. Confiez-lui maintenant ses matières.`);
    } catch (x) {
      if (x instanceof ErreurApi && Object.keys(x.champs).length) setChamps(x.champs);
      else setGeneral(erreur(x, 'L’enseignant n’a pas été enregistré.'));
    } finally {
      envoi.current = false;
      setOccupe(false);
    }
  };

  return (
    <Modal
      title={e ? t('Modifier l’enseignant') : t('Ajouter un enseignant')}
      lead={e ? undefined : 'Un compte de l’école est créé pour l’espace enseignant.'}
      onClose={() => !occupe && onClose()}
      footer={<><Button variant="secondary" disabled={occupe} onClick={onClose}>{t('Annuler')}</Button><Button icon={e ? undefined : UserPlus} disabled={!pret || occupe} onClick={enregistrer}>{e ? t('Enregistrer') : t('Ajouter')}</Button></>}
    >
      <Grille>
        <Champ label={t('Civilité')} erreur={err('civilite')}><Liste value={f.civilite} onChange={(x) => setF({ ...f, civilite: x.target.value })} options={['M.', 'Mme', 'Mlle']} /></Champ>
        <Champ label={t('Spécialité')} erreur={err('specialite')}><Saisie value={f.specialite} onChange={(x) => setF({ ...f, specialite: x.target.value })} placeholder={t('Exemple : Mathématiques')} maxLength={100} /></Champ>
        <Champ label={t('Nom')} erreur={err('nom')}><Saisie value={f.nom} onChange={(x) => setF({ ...f, nom: x.target.value })} maxLength={100} /></Champ>
        <Champ label={t('Prénom')} erreur={err('prenom')}><Saisie value={f.prenom} onChange={(x) => setF({ ...f, prenom: x.target.value })} maxLength={100} /></Champ>
        <Champ label={t('Téléphone')} erreur={err('telephone')} aide={t('Exemple : 677 12 34 56')}><Saisie inputMode="tel" value={f.telephone} onChange={(x) => setF({ ...f, telephone: x.target.value })} maxLength={30} /></Champ>
        <Champ label={t('E-mail')} erreur={err('email')}><Saisie type="email" value={f.email} onChange={(x) => setF({ ...f, email: x.target.value })} maxLength={150} /></Champ>
        <Champ label={t('Contrat')} erreur={err('type_contrat')}><Liste value={f.contrat} onChange={(x) => setF({ ...f, contrat: x.target.value })} options={[{ value: 'permanent', label: 'Permanent' }, { value: 'vacataire', label: 'Vacataire' }]} /></Champ>
        <Champ label={t('Heures par semaine')} erreur={err('heures_par_semaine')}><Saisie type="number" min={1} max={40} value={f.heures} onChange={(x) => setF({ ...f, heures: x.target.value })} /></Champ>
      </Grille>
      <p className="mt-3 text-[13px] text-encre-doux">{t('Il faut au moins un téléphone ou un e-mail : c’est l’identifiant de connexion.')}</p>
      {general && <div className="mt-4"><Note ton="feutre">{t(general)}</Note></div>}
    </Modal>
  );
}

/** Matières de chaque classe : un clic confie ou retire la matière, tout de suite. */
function Affectations({ e, enseignants, onClose }: { e: EnseignantServeur; enseignants: EnseignantServeur[]; onClose: () => void }) {
  const toast = useToast();
  const [classes, setClasses] = useState<{ classe: ClasseServeur; matieres: MatiereServeur[] }[] | null>(null);
  const [miennes, setMiennes] = useState(() => new Set(e.matieres.map((a) => a.matiere.id)));
  const [aConfirmer, setAConfirmer] = useState<{ id: number; nom: string; titulaire: string } | null>(null);
  const [occupe, setOccupe] = useState<number | null>(null);

  useEffect(() => {
    let actif = true;
    chargerClasses()
      .then((cl) => Promise.all(cl.map(async (classe) => ({ classe, matieres: await chargerMatieres(classe.id) }))))
      .then((l) => actif && setClasses(l))
      .catch((x: unknown) => actif && toast(erreur(x, 'Matières indisponibles.')));
    return () => { actif = false; };
  }, [toast]);

  // Qui assure chaque matière aujourd'hui (d'après la liste chargée à l'ouverture).
  const titulaire = (id: number) => enseignants.find((x) => x.id !== e.id && x.matieres.some((a) => a.matiere.id === id));

  const basculer = async (m: MatiereServeur, classe: string, remplacer = false) => {
    if (occupe !== null) return;
    const autre = titulaire(m.id);
    if (!miennes.has(m.id) && autre && !remplacer) {
      setAConfirmer({ id: m.id, nom: `${m.nom} (${classe})`, titulaire: autre.nom_affiche });
      return;
    }
    setOccupe(m.id);
    try {
      if (miennes.has(m.id)) {
        await retirerMatiere(e.id, m.id);
        setMiennes((s) => new Set([...s].filter((x) => x !== m.id)));
      } else {
        await confierMatiere(e.id, m.id, remplacer);
        setMiennes((s) => new Set([...s, m.id]));
      }
      setAConfirmer(null);
    } catch (x) {
      toast(erreur(x, 'Le changement n’a pas été enregistré.'));
    } finally {
      setOccupe(null);
    }
  };

  return (
    <Modal title={t('Matières confiées')} lead={e.nom_affiche} width="max-w-2xl" onClose={() => occupe === null && onClose()} footer={<Button onClick={onClose} disabled={occupe !== null}>{t('Terminé')}</Button>}>
      {e.statut !== 'actif' && <div className="mb-4"><Note ton="feutre">{t('Ce compte est désactivé : réactivez-le avant de lui confier une matière.')}</Note></div>}
      {!classes ? <p className="text-sm text-encre-doux">{t('Chargement…')}</p> : classes.every((c) => c.matieres.length === 0) ? <Note>{t('Aucune matière n’existe encore. Ajoutez-les dans la page « Matières ».')}</Note> : (
        <div className="space-y-5">
          {classes.filter((c) => c.matieres.length).map(({ classe, matieres }) => (
            <div key={classe.id}>
              <p className="field-label">{t(classe.nom)}</p>
              <div className="flex flex-wrap gap-2">
                {matieres.map((m) => {
                  const choisi = miennes.has(m.id);
                  const autre = !choisi && titulaire(m.id);
                  return (
                    <button key={m.id} type="button" aria-pressed={choisi} disabled={occupe !== null} onClick={() => basculer(m, classe.nom)}
                      className={`min-h-10 cursor-pointer rounded-xl px-3.5 text-left text-sm font-semibold ring-1 ring-inset transition-colors disabled:cursor-wait ${choisi ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-encre ring-papier-ligne hover:ring-brand-300'}`}>
                      {t(m.nom)}
                      {autre && <span className="block text-[11px] font-normal text-encre-doux">{t(autre.nom_affiche)}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
      {aConfirmer && (
        <div className="mt-5 rounded-xl bg-papier px-4 py-3 text-sm">
          <p><b>{t(aConfirmer.nom)}</b> {t('est déjà assurée par')} {t(aConfirmer.titulaire)}{t('. La confier à')} {t(e.nom_affiche)} {t('à la place ?')}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" disabled={occupe !== null} onClick={() => {
              const c = classes?.find((x) => x.matieres.some((m) => m.id === aConfirmer.id));
              const m = c?.matieres.find((x) => x.id === aConfirmer.id);
              if (c && m) void basculer(m, c.classe.nom, true);
            }}>{t('Confirmer le remplacement')}</Button>
            <Button size="sm" variant="secondary" disabled={occupe !== null} onClick={() => setAConfirmer(null)}>{t('Annuler')}</Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function CompteEnseignant({ e, onClose, onFait }: { e: EnseignantServeur; onClose: () => void; onFait: (m: string) => void }) {
  const toast = useToast();
  const envoi = useRef(false);
  const [occupe, setOccupe] = useState(false);
  const actif = e.statut === 'actif';
  const valider = async () => {
    if (envoi.current) return;
    envoi.current = true;
    setOccupe(true);
    try {
      await changerStatutEnseignant(e.id, actif ? 'inactif' : 'actif');
      onFait(actif ? 'Compte désactivé.' : 'Compte réactivé.');
    } catch (x) {
      toast(erreur(x, 'Le compte n’a pas changé.'));
    } finally {
      envoi.current = false;
      setOccupe(false);
    }
  };
  return (
    <Modal
      title={actif ? t('Désactiver le compte') : t('Réactiver le compte')}
      onClose={() => !occupe && onClose()}
      footer={<><Button variant="secondary" disabled={occupe} onClick={onClose}>{t('Annuler')}</Button><Button variant={actif ? 'danger' : 'primary'} disabled={occupe} onClick={valider}>{actif ? t('Désactiver') : t('Réactiver')}</Button></>}
    >
      <p className="text-sm">{actif ? t('{nom_affiche} ne pourra plus se connecter. Ses notes et son historique sont conservés.', { nom_affiche: e.nom_affiche }) : t('{nom_affiche} pourra de nouveau se connecter.', { nom_affiche: e.nom_affiche })}</p>
      {actif && <div className="mt-4"><Note>{t('Retirez d’abord ses matières et sa classe principale de l’année : sinon le serveur refuse.')}</Note></div>}
    </Modal>
  );
}

interface AccesEnseignant { lien_activation: string; email_parti: boolean; expire_le: string }

function AccesEnvoye({ e, r, onClose }: { e: EnseignantServeur; r: AccesEnseignant; onClose: () => void }) {
  const toast = useToast();
  const expire = new Date(r.expire_le).toLocaleString(localeDates(), { dateStyle: 'long', timeStyle: 'short' });
  const message = `Bonjour ${e.nom_affiche}, voici le lien pour activer votre compte enseignant et choisir votre mot de passe : ${r.lien_activation}\n\nCe lien marche une seule fois, jusqu’au ${expire}. Ne le partagez avec personne.`;
  return (
    <Modal
      title={t('Accès de l’enseignant')}
      lead={e.nom_affiche}
      onClose={onClose}
      footer={<>
        <Button variant="secondary" onClick={onClose}>{t('Fermer')}</Button>
        {e.telephone && (
          <a href={lienWhatsApp(message, e.telephone)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] bg-[#128C4A] px-4 text-sm font-semibold text-white hover:bg-[#0E7A40]">
            <MessageCircle className="size-4" aria-hidden /> {t('Envoyer aussi par WhatsApp')}
          </a>
        )}
      </>}
    >
      <div className="space-y-3">
        <Note ton={r.email_parti ? 'encre' : 'feutre'}>
          {r.email_parti ? t('Le lien est parti par e-mail à {email}. Il est valable jusqu’au {expire}.', { email: String(e.email), expire }) : t('L’e-mail n’est pas parti. Transmettez le lien ci-dessous à cet enseignant seulement.')}
        </Note>
        <div className="flex items-center justify-between gap-3 rounded-xl bg-papier px-4 py-3">
          <span className="min-w-0 break-all text-sm font-semibold">{t(r.lien_activation)}</span>
          <IconButton icon={Copy} label={t('Copier le lien')} onClick={() => navigator.clipboard?.writeText(r.lien_activation).then(() => toast(t('Copié.')), () => toast(t('Copie impossible : notez-le à la main.')))} />
        </div>
      </div>
    </Modal>
  );
}
