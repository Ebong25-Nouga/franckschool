import { localeDates } from '../../lib/langue';
import clsx from 'clsx';
import { Ban, ChevronRight, KeyRound, LogOut, Mail, Monitor, Phone, Play, Plus, Send, ShieldCheck, Smartphone, UserCog, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button, Drawer, EmptyState, Figure, Modal, PageHeader, Panel, Pill, SearchInput, Segmented, Select, Table, Td, useToast, type PillTone } from '../../components/kit';
import { ecrireAdministrateurs, emailPris, finLien, inviterAdministrateur, libCanaux, lienValable, lireAdministrateurs, DUREE_LIEN_HEURES, type Administrateur } from '../../lib/administrateurs';
import { ErreurApi, MODE_API } from '../../lib/api';
import { annulerInvitation, changerStatutAdmin, chargerAdministrateurs, chargerEtablissements, inviterAdmin, renvoyerLien, type AdminServeur } from '../../lib/etablissementsServeur';
import { maintenant } from '../../lib/horloge';
import { noterJournal } from '../../lib/journal';
import { EnvoiLien, lienDemo } from './EnvoiLien';
import { listeEtablissements, type Ecole } from './Etablissements';
import { t } from '@/lib/langue';

/*
 * Interface n° 5 du Super Administrateur : Administrateurs d'établissement (cahier, section 7).
 * Inviter, renvoyer le lien d'activation, suspendre, réactiver, fermer les sessions, envoyer un lien
 * de réinitialisation. Le mot de passe n'est jamais créé, affiché ni connu du Super Administrateur.
 * Chaque intervention demande un motif et est notée au journal d'activités.
 * Lien d'activation (décision 091) : envoyé par WhatsApp ; l'e-mail est gardé pour le lot 9.
 * Mode serveur : inviter, renvoyer le lien et annuler l'invitation passent par le serveur ;
 * les autres interventions (réinitialisation, sessions, suspension d'un compte) viendront plus tard.
 */

type Etat = 'actif' | 'attente' | 'expire' | 'suspendu' | 'bloque';
type Filtre = 'tous' | 'actif' | 'attente' | 'suspendu' | 'bloque';
const ETATS: Record<Etat, { label: string; ton: PillTone }> = {
  actif: { label: 'Actif', ton: 'valide' },
  attente: { label: 'Invitation envoyée', ton: 'encre' },
  expire: { label: 'Lien expiré', ton: 'orange' },
  suspendu: { label: 'Suspendu', ton: 'stylo' },
  bloque: { label: 'Bloqué · école', ton: 'neutre' },
};
const BLOQUANTS: Ecole['statut'][] = ['suspendu', 'expire', 'cloture'];

function etatDe(a: Administrateur, e?: Ecole): Etat {
  if (a.statut === 'suspendu') return 'suspendu';
  if (a.statut === 'invitation') return lienValable(a) ? 'attente' : 'expire';
  return e && BLOQUANTS.includes(e.statut) ? 'bloque' : 'actif';
}

const deuxChiffres = (n: number) => String(n).padStart(2, '0');
const heure = (d: Date) => `${deuxChiffres(d.getHours())}:${deuxChiffres(d.getMinutes())}`;
const jour = (iso: string) => new Date(iso).toLocaleDateString(localeDates(), { day: '2-digit', month: '2-digit', year: 'numeric' });
function quand(iso?: string) {
  if (!iso) return 'Jamais';
  const d = new Date(iso);
  const auj = maintenant();
  const hier = new Date(auj);
  hier.setDate(hier.getDate() - 1);
  if (d.toDateString() === auj.toDateString()) return `Aujourd’hui ${heure(d)}`;
  if (d.toDateString() === hier.toDateString()) return `Hier ${heure(d)}`;
  return `${deuxChiffres(d.getDate())}/${deuxChiffres(d.getMonth() + 1)}${d.getFullYear() !== auj.getFullYear() ? '/' + d.getFullYear() : ''} ${heure(d)}`;
}
/** Motif affiché pour un compte suspendu sur le serveur : seul ce cas peut être réactivé (lot 9d). */
const SUSPENDU_SERVEUR = 'Compte suspendu par l’administration centrale';
/** Mode serveur : un compte du serveur, vu comme un compte de l'écran. */
function versAdmin(s: AdminServeur): Administrateur {
  const envoyee = s.lien_expire_le ? new Date(new Date(s.lien_expire_le).getTime() - DUREE_LIEN_HEURES * 3600 * 1000).toISOString() : '1970-01-01T00:00:00Z';
  return {
    id: s.id, ecoleId: s.etablissement_id, nom: `${s.prenom} ${s.nom}`, prenom: s.prenom, fonction: 'Administrateur', email: s.email, telephone: s.telephone,
    statut: s.statut === 'en_attente' ? 'invitation' : s.statut === 'actif' ? 'actif' : 'suspendu',
    motifSuspension: s.statut === 'desactive' ? 'Compte fermé (invitation annulée ou départ)' : s.statut === 'bloque' ? 'Compte bloqué' : s.statut === 'suspendu' ? SUSPENDU_SERVEUR : undefined,
    creeLe: s.cree_le ?? new Date().toISOString(), invitation: s.statut === 'en_attente' ? { envoyee, canaux: ['whatsapp'] } : undefined, deuxFA: '',
    sessions: [], connexions: s.derniere_connexion ? [{ quand: s.derniere_connexion, ok: true, texte: 'Réussie' }] : [], activites: [], historique: [],
  };
}

const derniere = (a: Administrateur) => a.connexions.filter((c) => c.ok).sort((x, y) => y.quand.localeCompare(x.quand))[0]?.quand;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

type Intervention = 'reinitialiser' | 'sessions' | 'suspendre' | 'reactiver' | 'annuler';
const INTERVENTIONS: Record<Intervention, { titre: string; bouton: string; motifs: string[]; danger?: boolean; texte: (a: Administrateur) => string }> = {
  reinitialiser: {
    titre: 'Envoyer un lien de réinitialisation',
    bouton: 'Envoyer le lien',
    motifs: ['Mot de passe oublié (demande de l’administrateur)', 'Compte peut-être compromis', 'Demande du fondateur de l’école'],
    texte: (a) => `Un lien à usage unique, valable 1 heure, part à ${a.email} et au ${a.telephone}. L’administrateur choisit lui-même son nouveau mot de passe ; vous ne le voyez jamais. Ses sessions ouvertes sont fermées.`,
  },
  sessions: {
    titre: 'Fermer toutes les sessions',
    bouton: 'Fermer les sessions',
    motifs: ['Appareil perdu ou volé', 'Connexion suspecte', 'Demande de l’administrateur'],
    texte: (a) => `${a.nom} sera déconnecté de ${a.sessions.length > 1 ? `ses ${a.sessions.length} appareils` : 'son appareil'}. Il pourra se reconnecter avec son mot de passe.`,
  },
  suspendre: {
    titre: 'Suspendre le compte',
    bouton: 'Suspendre',
    danger: true,
    motifs: ['Connexions suspectes', 'Départ de l’établissement', 'Demande du fondateur de l’école', 'Non-respect des conditions d’utilisation'],
    texte: (a) => `${a.nom} ne pourra plus se connecter et ses sessions sont fermées. L’école et ses données ne sont pas touchées. Vous pourrez réactiver le compte.`,
  },
  annuler: {
    titre: 'Annuler l’invitation',
    bouton: 'Annuler l’invitation',
    danger: true,
    motifs: ['Erreur dans le nom ou l’e-mail', 'La personne a quitté l’école', 'Demande du fondateur de l’école'],
    texte: (a) => `Le lien envoyé à ${a.nom} ne marchera plus et le compte est fermé. Rien n’est supprimé : il reste dans l’historique.`,
  },
  reactiver: {
    titre: 'Réactiver le compte',
    bouton: 'Réactiver',
    motifs: ['Vérification terminée', 'Demande du fondateur de l’école', 'Erreur de suspension'],
    texte: (a) => `${a.nom} pourra de nouveau se connecter avec son mot de passe actuel.`,
  },
};

export default function Administrateurs() {
  const toast = useToast();
  const [params] = useSearchParams();
  const [admins, setAdmins] = useState<Administrateur[]>(() => (MODE_API ? [] : lireAdministrateurs()));
  const ecolesDemo = useMemo(() => (MODE_API ? [] : listeEtablissements()), []);
  const [ecolesServeur, setEcolesServeur] = useState<Ecole[]>([]);
  const ecoles = MODE_API ? ecolesServeur : ecolesDemo;
  const [lienMontre, setLienMontre] = useState<{ lien: string; prenom: string; ecole: string; telephone: string; nom: string } | null>(null);
  const [q, setQ] = useState(() => params.get('q') ?? '');
  const [filtre, setFiltre] = useState<Filtre>('tous');
  const [ouvert, setOuvert] = useState<number | null>(null);
  const [action, setAction] = useState<{ a: Administrateur; type: Intervention } | null>(null);
  const [ajout, setAjout] = useState(false);
  const enCours = useRef(false);
  /** Double clic : une seule demande à la fois (sinon un 2e lien remplace celui affiché). */
  const uneFois = async (f: () => Promise<void>) => {
    if (enCours.current) return;
    enCours.current = true;
    try {
      await f();
    } finally {
      enCours.current = false;
    }
  };

  const recharger = () =>
    chargerAdministrateurs()
      .then((l) => setAdmins(l.map(versAdmin)))
      .catch((e: unknown) => toast(e instanceof ErreurApi ? t(e.premier) : t('Liste des administrateurs indisponible.')));

  useEffect(() => {
    if (!MODE_API) return;
    void recharger();
    chargerEtablissements().then(setEcolesServeur).catch(() => toast(t('Liste des écoles indisponible : rechargez la page.')));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- chargement unique à l'ouverture de la page
  }, []);

  useEffect(() => {
    if (!MODE_API) ecrireAdministrateurs(admins);
  }, [admins]);

  const ecoleDe = (a: Administrateur) => ecoles.find((e) => e.id === a.ecoleId);
  const lignes = admins.map((a) => ({ a, e: ecoleDe(a), etat: etatDe(a, ecoleDe(a)) }));
  const tv = q.trim().toLowerCase();
  const correspond = (f: Filtre, etat: Etat) => f === 'tous' || f === etat || (f === 'attente' && etat === 'expire');
  const visibles = lignes
    .filter((l) => correspond(filtre, l.etat))
    .filter((l) => !tv || [l.a.nom, l.a.email, l.e?.nom ?? ''].some((x) => x.toLowerCase().includes(tv)));
  const n = (f: Filtre) => lignes.filter((l) => correspond(f, l.etat)).length;
  const expires = lignes.filter((l) => l.etat === 'expire').length;
  const sans2FA = admins.filter((a) => a.statut !== 'invitation' && !a.deuxFA).length;
  const fiche = lignes.find((l) => l.a.id === ouvert) ?? null;

  const maj = (id: number, f: (a: Administrateur) => Partial<Administrateur>, trace: string) => {
    const ici = maintenant().toISOString();
    setAdmins((l) => l.map((a) => (a.id === id ? { ...a, ...f(a), historique: [{ quand: ici, texte: trace }, ...a.historique] } : a)));
  };

  const montrer = (a: Pick<Administrateur, 'nom' | 'prenom' | 'telephone' | 'ecoleId'>, lien: string) =>
    setLienMontre({ lien, nom: a.nom, prenom: a.prenom ?? a.nom.split(' ')[0], telephone: a.telephone, ecole: ecoles.find((e) => e.id === a.ecoleId)?.nom ?? 'votre école' });

  const renvoyer = async (a: Administrateur) => {
    if (MODE_API) {
      try {
        const r = await renvoyerLien(a.id);
        montrer(versAdmin(r), r.lien_activation);
        void recharger();
      } catch (e) {
        toast(e instanceof ErreurApi ? t(e.premier) : t('Le lien n’a pas été créé.'));
      }
      return;
    }
    maj(a.id, () => ({ invitation: { envoyee: maintenant().toISOString(), canaux: ['whatsapp'] } }), 'Nouveau lien d’activation (WhatsApp) · l’ancien ne marche plus');
    noterJournal({ ecole: ecoleDe(a)?.nom ?? '—', categorie: 'utilisateur', action: 'Lien d’activation renvoyé', detail: `${a.nom} · ${a.email} · valable ${DUREE_LIEN_HEURES} h` });
    montrer(a, lienDemo());
  };

  const intervenir = async (a: Administrateur, type: Intervention, motif: string) => {
    const ecole = ecoleDe(a)?.nom ?? '—';
    if (type === 'annuler') {
      if (MODE_API) {
        try {
          await annulerInvitation(a.id, motif);
          void recharger();
        } catch (e) {
          return toast(e instanceof ErreurApi ? t(e.premier) : t('L’invitation n’a pas été annulée.'));
        }
      } else {
        maj(a.id, () => ({ statut: 'suspendu', motifSuspension: `Invitation annulée · ${motif}`, invitation: undefined }), `Invitation annulée · ${motif}`);
        noterJournal({ ecole, categorie: 'utilisateur', action: 'Invitation annulée', detail: `${a.nom} · ${motif}`, sensible: true });
      }
      toast(t('Invitation de {nom} annulée. Le lien ne marche plus.', { nom: a.nom }));
    } else if (type === 'reinitialiser') {
      maj(a.id, () => ({ sessions: [] }), `Lien de réinitialisation envoyé · ${motif}`);
      noterJournal({ ecole, categorie: 'securite', action: 'Réinitialisation du mot de passe', detail: `${a.nom} · lien envoyé · ${motif}`, sensible: true });
      toast(t('Lien de réinitialisation envoyé à {nom}.', { nom: a.nom }));
    } else if (type === 'sessions') {
      maj(a.id, () => ({ sessions: [] }), `Sessions fermées · ${motif}`);
      noterJournal({ ecole, categorie: 'securite', action: 'Sessions fermées', detail: `${a.nom} · ${a.sessions.length} session(s) · ${motif}`, sensible: true });
      toast(t('{nom} est déconnecté de tous ses appareils.', { nom: a.nom }));
    } else if (MODE_API && (type === 'suspendre' || type === 'reactiver')) {
      try {
        await changerStatutAdmin(a.id, type, motif);
        void recharger();
      } catch (e) {
        toast(e instanceof ErreurApi ? t(e.premier) : t('Le compte n’a pas changé.'));
        return;
      }
      toast(type === 'suspendre' ? t('Compte de {nom} suspendu. Ses sessions sont fermées.', { nom: a.nom }) : t('Compte de {nom} réactivé.', { nom: a.nom }));
    } else if (type === 'suspendre') {
      maj(a.id, () => ({ statut: 'suspendu', motifSuspension: motif, sessions: [] }), `Compte suspendu · ${motif}`);
      noterJournal({ ecole, categorie: 'utilisateur', action: 'Compte administrateur suspendu', detail: `${a.nom} · ${motif}`, sensible: true });
      toast(t('Compte de {nom} suspendu.', { nom: a.nom }));
    } else {
      maj(a.id, () => ({ statut: 'actif', motifSuspension: undefined }), `Compte réactivé · ${motif}`);
      noterJournal({ ecole, categorie: 'utilisateur', action: 'Compte administrateur réactivé', detail: `${a.nom} · ${motif}`, sensible: true });
      toast(t('Compte de {nom} réactivé.', { nom: a.nom }));
    }
    setAction(null);
  };

  const lienAction = (l: (typeof lignes)[number]) =>
    l.a.statut === 'invitation' ? (
      <button onClick={(ev) => { ev.stopPropagation(); void uneFois(() => renvoyer(l.a)); }} className="cursor-pointer whitespace-nowrap font-semibold text-brand-700 hover:underline" aria-label={t('Nouveau lien d’activation pour {nom}', { nom: l.a.nom })}>{t('Nouveau lien')}</button>
    ) : (
      <button onClick={(ev) => { ev.stopPropagation(); setOuvert(l.a.id); }} className="cursor-pointer whitespace-nowrap font-semibold text-brand-700 hover:underline" aria-label={t('Gérer le compte de {nom}', { nom: l.a.nom })}>{t('Gérer')}</button>
    );

  return (
    <>
      <PageHeader
        title={t('Administrateurs d’établissement')}
        lead="Les comptes qui gèrent chaque école. Vous pouvez les inviter, les suspendre ou leur envoyer un lien de réinitialisation, sans jamais voir leur mot de passe."
        actions={<Button icon={Plus} onClick={() => setAjout(true)}>{t('Ajouter un administrateur')}</Button>}
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Figure label={t('Comptes actifs')} value={String(n('actif'))} detail={`sur ${admins.length} comptes`} />
        <Figure label={t('En attente d’activation')} value={String(n('attente'))} detail={expires ? `dont ${expires} lien${expires > 1 ? 's' : ''} expiré${expires > 1 ? 's' : ''}` : `lien valable ${DUREE_LIEN_HEURES} h`} tone={expires ? 'stylo' : 'encre'} />
        <Figure label={t('Suspendus ou bloqués')} value={String(n('suspendu') + n('bloque'))} detail={`${n('suspendu')} suspendu${n('suspendu') > 1 ? 's' : ''} · ${n('bloque')} par l’école`} tone={n('suspendu') + n('bloque') ? 'stylo' : 'encre'} />
        <Figure label={t('Sans double authentification')} value={String(sans2FA)} detail="recommandée pour tous" tone={sans2FA ? 'stylo' : 'valide'} />
      </div>

      <Panel className="mt-4 overflow-hidden">
        <div className="flex flex-col gap-3 p-5 sm:flex-row sm:flex-wrap sm:items-center sm:px-6">
          <SearchInput label={t('Chercher un administrateur')} value={q} onChange={setQ} placeholder={t('Nom, e-mail ou école')} className="sm:w-80" />
          <Segmented
            label={t('Statut')}
            value={filtre}
            onChange={setFiltre}
            options={[
              { value: 'tous', label: 'Tous', count: admins.length },
              { value: 'actif', label: 'Actifs', count: n('actif') },
              { value: 'attente', label: 'En attente', count: n('attente') },
              { value: 'suspendu', label: 'Suspendus', count: n('suspendu') },
              { value: 'bloque', label: 'Bloqués', count: n('bloque') },
            ]}
          />
        </div>
        {!visibles.length ? (
          <EmptyState icon={UserCog} title={t('Aucun administrateur')} text="Aucun compte ne correspond à la recherche ou au filtre." />
        ) : (
          <>
            <ul className="divide-y divide-papier-ligne/70 border-t border-papier-ligne/70 md:hidden">
              {visibles.map((l) => (
                <li key={l.a.id}>
                  <button onClick={() => setOuvert(l.a.id)} className="flex w-full cursor-pointer items-center gap-3 px-5 py-4 text-left hover:bg-papier/60" aria-label={t('Fiche de {nom}', { nom: l.a.nom })}>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-3">
                        <p className="min-w-0 font-semibold">{t(l.a.nom)}</p>
                        <span className="shrink-0"><Pill tone={ETATS[l.etat].ton}>{t(ETATS[l.etat].label)}</Pill></span>
                      </div>
                      <p className="mt-0.5 text-[13px] text-encre-doux">{l.e?.nom ?? '—'}</p>
                      <p className="mt-1.5 text-xs text-encre-doux">
                        {t('Dernière connexion :')} <b className={clsx('font-semibold', derniere(l.a) ? 'text-encre' : 'text-orange')}>{quand(derniere(l.a))}</b>
                        {l.a.statut !== 'invitation' && <> {t('· 2FA')} <DeuxFA a={l.a} /></>}
                      </p>
                    </div>
                    <ChevronRight className="size-4 shrink-0 text-encre-pale" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
            <div className="hidden md:block">
              <Table caption="Administrateurs d’établissement" head={['Administrateur', 'École', 'Statut', 'Dernière connexion', '2FA', { label: 'Sessions', align: 'center' }, { label: 'Actions', sr: true }]} minWidth={900}>
                {visibles.map((l) => (
                  <tr key={l.a.id} className="cursor-pointer hover:bg-papier/60" onClick={() => setOuvert(l.a.id)}>
                    <Td><p className="font-semibold">{t(l.a.nom)}</p><p className="text-xs text-encre-doux">{t(l.a.email)}</p></Td>
                    <Td>{l.e?.nom ?? '—'}</Td>
                    <Td><Pill tone={ETATS[l.etat].ton}>{t(ETATS[l.etat].label)}</Pill></Td>
                    <Td className={clsx('whitespace-nowrap chiffres', !derniere(l.a) && 'font-semibold text-orange')}>{quand(derniere(l.a))}</Td>
                    <Td className="whitespace-nowrap">{l.a.statut === 'invitation' ? <span className="text-encre-pale">—</span> : <DeuxFA a={l.a} />}</Td>
                    <Td className="text-center chiffres">{l.a.sessions.length}</Td>
                    <Td className="text-right">{lienAction(l)}</Td>
                  </tr>
                ))}
              </Table>
            </div>
          </>
        )}
      </Panel>
      <p className="mt-3 text-[12.5px] text-encre-doux">{t('« Bloqué · école » : le compte est en ordre, mais l’école est suspendue ou son abonnement est expiré. Il se débloque avec l’école.')}</p>

      {fiche && (
        <Fiche
          a={fiche.a}
          e={fiche.e}
          etat={fiche.etat}
          onClose={() => setOuvert(null)}
          onRenvoyer={() => void uneFois(() => renvoyer(fiche.a))}
          onAction={(type) => setAction({ a: fiche.a, type })}
        />
      )}
      {action && <ModalIntervention a={action.a} type={action.type} onClose={() => setAction(null)} onValider={(motif) => void uneFois(() => intervenir(action.a, action.type, motif))} />}
      {lienMontre && (
        <Modal title={t('Lien d’activation prêt')} lead={`${lienMontre.nom} · ${lienMontre.ecole}`} onClose={() => setLienMontre(null)} footer={<Button onClick={() => setLienMontre(null)}>{t('Terminé')}</Button>}>
          <EnvoiLien lien={lienMontre.lien} prenom={lienMontre.prenom} ecole={lienMontre.ecole} telephone={lienMontre.telephone} />
        </Modal>
      )}
      {ajout && (
        <ModalAjout
          ecoles={ecoles.filter((e) => e.statut !== 'cloture')}
          onClose={() => setAjout(false)}
          onValider={(d) => void uneFois(async () => {
            if (MODE_API) {
              try {
                const r = await inviterAdmin(d.ecoleId, d);
                setAjout(false);
                montrer(versAdmin(r), r.lien_activation);
                void recharger();
              } catch (e) {
                toast(e instanceof ErreurApi ? t(e.premier) : t('L’invitation n’a pas été créée.'));
              }
              return;
            }
            const a = inviterAdministrateur({ ecoleId: d.ecoleId, nom: `${d.prenom.trim()} ${d.nom.trim()}`, fonction: '', email: d.email, telephone: d.telephone, canaux: ['whatsapp'] });
            setAdmins(lireAdministrateurs());
            const ecole = ecoles.find((e) => e.id === d.ecoleId)?.nom ?? '—';
            noterJournal({ ecole, categorie: 'utilisateur', action: 'Administrateur invité', detail: `${a.nom} · ${a.email} · lien d’activation par WhatsApp` });
            setAjout(false);
            montrer({ ...a, prenom: d.prenom.trim() }, lienDemo());
          })}
        />
      )}
    </>
  );
}

function DeuxFA({ a }: { a: Administrateur }) {
  return a.deuxFA ? <span className="font-semibold text-valide-700">{t('✓ Activée')}</span> : <span className="font-semibold text-orange">{t('Non')}</span>;
}

function Section({ titre, children }: { titre: string; children: React.ReactNode }) {
  return (
    <section className="mt-6 first:mt-0">
      <h3 className="mb-2 text-xs font-bold uppercase tracking-[0.06em] text-encre-pale">{t(titre)}</h3>
      {children}
    </section>
  );
}

function Info({ l, v }: { l: string; v: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-1.5">
      <dt className="text-encre-doux">{t(l)}</dt>
      <dd className="min-w-0 break-words text-right font-semibold">{v}</dd>
    </div>
  );
}

function Fiche({ a, e, etat, onClose, onRenvoyer, onAction }: { a: Administrateur; e?: Ecole; etat: Etat; onClose: () => void; onRenvoyer: () => void; onAction: (tv: Intervention) => void }) {
  const connexions = [...a.connexions].sort((x, y) => y.quand.localeCompare(x.quand)).slice(0, 5);
  return (
    <Drawer onClose={onClose} label={t('Compte de {nom}', { nom: a.nom })}>
      <div className="relative bg-brand-950 px-6 pb-6 pt-5 text-white seyes">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-xl font-bold leading-tight tracking-[-0.02em]">{t(a.nom)}</h2>
            <p className="mt-1 text-sm text-brand-200">{t(a.fonction)} · {e?.nom ?? '—'}</p>
            <div className="mt-2.5"><Pill tone={ETATS[etat].ton}>{t(ETATS[etat].label)}</Pill></div>
          </div>
          <button onClick={onClose} className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-lg text-brand-200 hover:bg-white/10" aria-label={t('Fermer la fiche')} autoFocus>
            <X className="size-5" />
          </button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto px-6 py-6 text-sm">
        {etat === 'suspendu' && <p className="mb-5 rounded-xl bg-stylo-50 px-3.5 py-3 font-semibold text-stylo-700">{t('Compte suspendu. Motif :')} {a.motifSuspension}</p>}
        {etat === 'bloque' && <p className="mb-5 rounded-xl bg-papier px-3.5 py-3 font-semibold text-encre-doux">{t('Accès bloqué car l’école est')} {e?.statut === 'suspendu' ? t('suspendue') : e?.statut === 'cloture' ? t('clôturée') : t('en abonnement expiré')}{t('. Le compte redevient utilisable avec l’école.')}</p>}
        {a.statut === 'invitation' && (
          <div className={clsx('mb-5 rounded-xl px-3.5 py-3', etat === 'expire' ? 'bg-orange-50 text-orange' : 'bg-brand-50 text-brand-700')}>
            <p className="font-semibold">{etat === 'expire' ? t('Lien d’activation expiré le {v1}.', { v1: quand(finLien(a)) }) : t('Lien d’activation valable jusqu’au {v1}.', { v1: quand(finLien(a)) })}</p>
            <p className="mt-0.5 text-[13px]">{MODE_API ? t('Créé') : t('Envoyé par {v1}', { v1: libCanaux(a.invitation?.canaux ?? ['email']) })} {t('le')} {quand(a.invitation?.envoyee)}{t('. L’administrateur choisira son mot de passe en ouvrant le lien. Le lien ne s’affiche qu’une fois : s’il est perdu, créez-en un nouveau.')}</p>
          </div>
        )}
        <Section titre={t('Compte')}>
          <dl>
            <Info l="E-mail (identifiant)" v={a.email} />
            <Info l="Téléphone" v={a.telephone} />
            <Info l="Fonction" v={a.fonction} />
            <Info l="Créé le" v={jour(a.creeLe)} />
            <Info l="Activé le" v={a.activeLe ? quand(a.activeLe) : <span className="text-encre-pale">{t('Pas encore')}</span>} />
            {a.statut !== 'invitation' && <Info l="Double authentification" v={a.deuxFA ? <span className="text-valide-700">{t('✓ Activée (')}{t(a.deuxFA)})</span> : <span className="text-orange">{t('Non activée')}</span>} />}
          </dl>
        </Section>

        {a.statut !== 'invitation' && (
          <>
            <Section titre={t('Sessions ouvertes · {length}', { length: a.sessions.length })}>
              {a.sessions.length ? (
                <>
                  <ul className="grid gap-2">
                    {a.sessions.map((s) => (
                      <li key={s.appareil + s.quand} className="flex gap-3 rounded-xl bg-papier px-3.5 py-2.5">
                        {s.appareil.startsWith('Téléphone') ? <Smartphone className="mt-0.5 size-4 shrink-0 text-encre-doux" aria-hidden /> : <Monitor className="mt-0.5 size-4 shrink-0 text-encre-doux" aria-hidden />}
                        <div className="min-w-0"><p className="font-semibold">{t(s.appareil)}</p><p className="text-xs text-encre-doux">{t(s.lieu)} · {quand(s.quand)}</p></div>
                      </li>
                    ))}
                  </ul>
                  <Button variant="secondary" size="sm" icon={LogOut} className="mt-3" onClick={() => onAction('sessions')}>{t('Fermer toutes les sessions')}</Button>
                </>
              ) : <p className="text-encre-doux">{t('Aucune session ouverte.')}</p>}
            </Section>
            <Section titre={t('Dernières connexions')}>
              {connexions.length ? (
                <ul className="divide-y divide-papier-ligne/70">
                  {connexions.map((c) => (
                    <li key={c.quand + c.texte} className="flex justify-between gap-3 py-2">
                      <span className="whitespace-nowrap text-encre-doux chiffres">{quand(c.quand)}</span>
                      <span className={clsx('text-right font-medium', c.ok ? 'text-valide-700' : 'text-stylo-700')}>{t(c.texte)}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-encre-doux">{t('Aucune connexion.')}</p>}
            </Section>
            {!!a.activites.length && (
              <Section titre={t('Activités importantes')}>
                <ul className="grid gap-2">
                  {a.activites.map((x) => (
                    <li key={x.quand + x.texte} className="flex gap-3"><span className="w-[92px] shrink-0 whitespace-nowrap text-encre-doux chiffres">{quand(x.quand)}</span><span>{t(x.texte)}</span></li>
                  ))}
                </ul>
              </Section>
            )}
          </>
        )}

        <Section titre={t('Interventions')}>
          <div className="grid gap-2">
            {a.statut === 'invitation' && <Button icon={Send} onClick={onRenvoyer}>{t('Nouveau lien d’activation (WhatsApp)')}</Button>}
            {a.statut === 'invitation' && <Button variant="secondary" icon={X} className="text-stylo-700" onClick={() => onAction('annuler')}>{t('Annuler l’invitation')}</Button>}
            {!MODE_API && a.statut === 'actif' && <Button variant="secondary" icon={KeyRound} onClick={() => onAction('reinitialiser')}>{t('Envoyer un lien de réinitialisation')}</Button>}
            {a.statut !== 'invitation' && (!MODE_API || a.statut === 'actif' || a.motifSuspension === SUSPENDU_SERVEUR) && (a.statut === 'suspendu' ? (
              <Button variant="success" icon={Play} onClick={() => onAction('reactiver')}>{t('Réactiver le compte')}</Button>
            ) : (
              <Button variant="secondary" icon={Ban} className="text-stylo-700" onClick={() => onAction('suspendre')}>{t('Suspendre le compte')}</Button>
            ))}
          </div>
          {MODE_API && a.statut !== 'invitation' && <p className="mt-3 text-[12.5px] text-encre-doux">{t('Votre mot de passe est redemandé avant de suspendre. Si l’administrateur a oublié le sien, il clique « Mot de passe oublié » sur la page de son école. Pour bloquer toute l’école, suspendez-la dans « Établissements ».')}</p>}
          <p className="mt-3 flex gap-2 text-[12.5px] text-encre-doux"><ShieldCheck className="mt-0.5 size-3.5 shrink-0" aria-hidden />{t('Chaque intervention demande un motif et est notée au journal d’activités. Le mot de passe n’est jamais affiché ni connu de vous.')}</p>
        </Section>

        <Section titre={t('Historique du compte')}>
          <ul className="grid gap-2">
            {a.historique.map((x) => (
              <li key={x.quand + x.texte} className="flex gap-3"><span className="w-[92px] shrink-0 whitespace-nowrap text-encre-doux chiffres">{quand(x.quand)}</span><span>{t(x.texte)}</span></li>
            ))}
          </ul>
        </Section>
      </div>
    </Drawer>
  );
}

function ModalIntervention({ a, type, onClose, onValider }: { a: Administrateur; type: Intervention; onClose: () => void; onValider: (motif: string) => void }) {
  const def = INTERVENTIONS[type];
  const [motif, setMotif] = useState('Choisir un motif');
  const [precisions, setPrecisions] = useState('');
  const ok = motif !== 'Choisir un motif';
  return (
    <Modal
      title={t(def.titre)}
      lead={a.nom}
      onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>{t('Annuler')}</Button><Button variant={def.danger ? 'danger' : 'primary'} disabled={!ok} onClick={() => onValider(precisions.trim() ? `${motif} · ${precisions.trim()}` : motif)}>{t(def.bouton)}</Button></>}
    >
      <div className="grid gap-4">
        <p className="rounded-xl bg-papier px-4 py-3 text-[13.5px]">{def.texte(a)}</p>
        <Select label={t('Motif (obligatoire)')} value={motif} onChange={setMotif} options={['Choisir un motif', ...def.motifs]} />
        <label className="block">
          <span className="field-label">{t('Précisions (facultatif)')}</span>
          <textarea value={precisions} onChange={(e) => setPrecisions(e.target.value)} rows={2} maxLength={200} className="field-input min-h-0 py-2.5" />
        </label>
        <p className="text-[12.5px] text-encre-doux">{t('Noté au journal d’activités avec le motif.')}</p>
      </div>
    </Modal>
  );
}

function ModalAjout({ ecoles, onClose, onValider }: { ecoles: Ecole[]; onClose: () => void; onValider: (d: { ecoleId: number; prenom: string; nom: string; email: string; telephone: string }) => void }) {
  const [ecole, setEcole] = useState('Choisir une école');
  const [prenom, setPrenom] = useState('');
  const [nom, setNom] = useState('');
  const [email, setEmail] = useState('');
  const [telephone, setTelephone] = useState('');
  const [essaye, setEssaye] = useState(false);
  const choisie = ecoles.find((e) => e.nom === ecole);
  const erreurs = {
    ecole: !choisie ? 'Choisissez l’école.' : '',
    prenom: !prenom.trim() ? 'Indiquez le prénom.' : '',
    nom: !nom.trim() ? 'Indiquez le nom.' : '',
    email: !EMAIL.test(email.trim()) ? 'Adresse e-mail invalide.' : !MODE_API && emailPris(email) ? 'Cette adresse sert déjà à un autre administrateur.' : '',
    telephone: telephone.replace(/\D/g, '').length < 9 ? 'Numéro de téléphone invalide.' : '',
  };
  const valide = Object.values(erreurs).every((x) => !x);
  const err = (k: keyof typeof erreurs) => (essaye && erreurs[k] ? <p className="mt-1 text-[12.5px] font-semibold text-stylo-700" role="alert">{t(erreurs[k])}</p> : null);
  return (
    <Modal
      title={t('Ajouter un administrateur')}
      lead="Par exemple un directeur adjoint. Un lien d’activation s’affiche : vous l’envoyez par WhatsApp, il choisit lui-même son mot de passe."
      onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>{t('Annuler')}</Button><Button icon={Send} onClick={() => { setEssaye(true); if (valide && choisie) onValider({ ecoleId: choisie.id, prenom: prenom.trim(), nom: nom.trim(), email: email.trim(), telephone: telephone.trim() }); }}>{t('Créer le lien')}</Button></>}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <Select label={t('École')} value={ecole} onChange={setEcole} options={['Choisir une école', ...ecoles.map((e) => e.nom)]} />
          {err('ecole')}
          {choisie && BLOQUANTS.includes(choisie.statut) && <p className="mt-1 text-[12.5px] text-orange">{t('Cette école est bloquée : le compte ne pourra servir qu’après sa réactivation.')}</p>}
        </div>
        <label className="block"><span className="field-label">{t('Prénom')}</span><input value={prenom} onChange={(e) => setPrenom(e.target.value)} className="field-input" autoComplete="off" aria-invalid={essaye && !!erreurs.prenom} />{err('prenom')}</label>
        <label className="block"><span className="field-label">{t('Nom')}</span><input value={nom} onChange={(e) => setNom(e.target.value)} className="field-input" autoComplete="off" aria-invalid={essaye && !!erreurs.nom} />{err('nom')}</label>
        <label className="block"><span className="field-label"><Mail className="mr-1 inline size-3.5" aria-hidden />{t('E-mail (identifiant)')}</span><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="field-input" autoComplete="off" aria-invalid={essaye && !!erreurs.email} />{err('email')}</label>
        <label className="block"><span className="field-label"><Phone className="mr-1 inline size-3.5" aria-hidden />{t('Téléphone WhatsApp')}</span><input type="tel" value={telephone} onChange={(e) => setTelephone(e.target.value)} placeholder="+237 6 …" className="field-input" aria-invalid={essaye && !!erreurs.telephone} />{err('telephone')}</label>
      </div>
    </Modal>
  );
}
