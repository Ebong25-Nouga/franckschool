import { localeDates } from '../../lib/langue';
import { Copy, KeyRound, Lock, MessageCircle, Pencil, Plus, Power, UserCog } from 'lucide-react';
import { useState } from 'react';
import { Titre } from '@/components/espace';
import { Avatar, Button, EmptyState, IconButton, Modal, Pill, useToast } from '@/components/kit';
import { api, ecole, ErreurApi } from '@/lib/api';
import { DROITS_ADMIN_SEULEMENT, DROITS_SECRETAIRE } from '@/lib/permissions';
import { AttenteServeur, useServeur } from '@/lib/serveur';
import { cn } from '@/lib/utils';
import { Champ, dateFr, dateHeureFr, Grille, lienWhatsApp, Liste, ModalMotif, Note, Saisie } from '../secretariat/commun';
import { MODELES } from './Secretaires';
import { t } from '@/lib/langue';

/* Lot 9e-4 : secrétaires en mode serveur (GET/POST {ecole}/secretaires…). Le serveur refuse
 * tout droit réservé à l'administrateur ; la secrétaire choisit son mot de passe par un lien. */

interface SecretaireServeur {
  id: number; nom: string; prenom: string; email: string | null; telephone: string | null;
  actif: boolean; mot_de_passe_choisi: boolean; cree_le: string | null; derniere_connexion: string | null; droits: string[];
}
interface Acces { lien_activation: string; email_parti: boolean; expire_le: string }

const message = (x: unknown, defaut: string) => (x instanceof ErreurApi ? x.premier : defaut);
const nomDe = (s: SecretaireServeur) => `${s.prenom} ${s.nom}`;

export function SecretairesServeur() {
  const lecture = useServeur<SecretaireServeur[]>(ecole('/secretaires'));
  const [choisi, setChoisi] = useState<number | null>(null);
  const [nouvelle, setNouvelle] = useState(false);
  return (
    <>
      <Titre titre={t('Secrétaires')} texte={t('Créez vos secrétaires et choisissez ce que chacune peut faire. Son menu change dès sa prochaine page ouverte.')} action={<Button icon={Plus} onClick={() => setNouvelle(true)}>{t('Nouvelle secrétaire')}</Button>} />
      <AttenteServeur {...lecture}>{(liste) => {
        const c = liste.find((x) => x.id === choisi) ?? liste[0];
        return (
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
            <ul className="space-y-2.5">
              {liste.map((x) => (
                <li key={x.id}>
                  <button onClick={() => setChoisi(x.id)} aria-pressed={x.id === c?.id} className={cn('flex w-full cursor-pointer items-center gap-3 rounded-2xl bg-white p-3.5 text-left shadow-feuille transition-shadow', x.id === c?.id ? 'ring-2 ring-brand-700' : 'hover:ring-1 hover:ring-brand-200', !x.actif && 'opacity-60')}>
                    <Avatar name={nomDe(x)} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold">{nomDe(x)}</span>
                      <span className="block truncate text-[13px] text-encre-doux">{x.email}</span>
                    </span>
                    <Pill tone={x.actif ? 'valide' : 'neutre'}>{x.actif ? t('{length} droits', { length: x.droits.length }) : t('Désactivée')}</Pill>
                  </button>
                </li>
              ))}
            </ul>
            {c ? <Fiche key={`${c.id}-${c.droits.join()}-${c.actif}`} c={c} recharger={lecture.recharger} /> : <EmptyState icon={UserCog} title={t('Aucune secrétaire')} text="Créez votre première secrétaire." />}
          </div>
        );
      }}</AttenteServeur>
      {nouvelle && <NouvelleSecretaire onClose={(id) => { setNouvelle(false); if (id) { setChoisi(id); lecture.recharger(); } }} />}
    </>
  );
}

function Fiche({ c, recharger }: { c: SecretaireServeur; recharger: () => void }) {
  const toast = useToast();
  const [droits, setDroits] = useState<string[]>(c.droits);
  const [fenetre, setFenetre] = useState<'etat' | 'infos' | null>(null);
  const [acces, setAcces] = useState<Acces | null>(null);
  const [envoi, setEnvoi] = useState(false);
  const change = droits.length !== c.droits.length || droits.some((d) => !c.droits.includes(d));

  const appeler = async (action: () => Promise<unknown>, ok: string, defaut: string) => {
    setEnvoi(true);
    try {
      await action();
      toast(t(ok));
      recharger();
    } catch (x) {
      toast(message(x, defaut));
    } finally {
      setEnvoi(false);
    }
  };
  const donnerAcces = async () => {
    setEnvoi(true);
    try {
      setAcces((await api<{ data: Acces }>(ecole(`/secretaires/${c.id}/acces`), 'POST')).data);
    } catch (x) {
      toast(message(x, 'L’accès n’a pas pu être envoyé.'));
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <section className="rounded-[22px] bg-white p-5 shadow-feuille sm:p-6">
      <div className="flex flex-wrap items-center gap-4 border-b border-papier-ligne/70 pb-5">
        <Avatar name={nomDe(c)} size="lg" />
        <div className="min-w-0 flex-1">
          <p className="font-display text-[21px] font-bold">{nomDe(c)}</p>
          <p className="text-[13px] text-encre-doux">{[c.email, c.telephone].filter(Boolean).join(' · ')}</p>
          <p className="text-[13px] text-encre-doux">{c.cree_le ? t('Créée le {v1}', { v1: dateFr(c.cree_le.slice(0, 10)) }) : ''}{c.derniere_connexion ? t(' · dernière connexion le {v1}', { v1: dateHeureFr(c.derniere_connexion) }) : t(' · jamais connectée')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <IconButton icon={Pencil} label={t('Modifier les informations')} onClick={() => setFenetre('infos')} />
          {c.actif && !c.mot_de_passe_choisi && <Button size="sm" variant="secondary" icon={KeyRound} disabled={envoi} onClick={donnerAcces}>{t('Envoyer l’accès')}</Button>}
          <Button size="sm" variant={c.actif ? 'secondary' : 'primary'} icon={Power} onClick={() => setFenetre('etat')}>{c.actif ? t('Désactiver') : t('Réactiver')}</Button>
        </div>
      </div>

      {!c.actif && <div className="mt-4"><Note ton="feutre">{t('Ce compte est désactivé : la secrétaire ne peut plus se connecter, quels que soient ses droits.')}</Note></div>}
      <div className="mt-5 grid grid-cols-1 gap-x-8 gap-y-5 md:grid-cols-2">
        {DROITS_SECRETAIRE.map((g) => (
          <div key={g.titre}>
            <p className="mb-1 text-xs font-semibold text-encre-pale">{t(g.titre)}</p>
            {g.droits.map((d) => {
              const on = droits.includes(d.code);
              return (
                <label key={d.code} className="flex cursor-pointer items-center justify-between gap-3 rounded-lg py-2" title={t(d.detail)}>
                  <span className="min-w-0"><span className={cn('block text-[14.5px]', on ? 'font-semibold' : 'text-encre-doux')}>{t(d.libelle)}</span><span className="block truncate text-xs text-encre-pale">{t(d.detail)}</span></span>
                  <input type="checkbox" role="switch" checked={on} onChange={() => setDroits(on ? droits.filter((x) => x !== d.code) : [...droits, d.code])} className="peer sr-only" />
                  <span aria-hidden className={cn('relative h-6 w-10 shrink-0 rounded-full transition-colors peer-focus-visible:ring-4 peer-focus-visible:ring-brand-600/20', on ? 'bg-brand-700' : 'bg-papier-ligne')}>
                    <span className={cn('absolute top-[3px] size-[18px] rounded-full bg-white shadow transition-all', on ? 'left-[19px]' : 'left-[3px]')} />
                  </span>
                </label>
              );
            })}
          </div>
        ))}
        <div>
          <p className="mb-1 text-xs font-semibold text-encre-pale">{t('Réservé à vous (jamais attribuable)')}</p>
          <ul className="space-y-1.5 pt-1">{DROITS_ADMIN_SEULEMENT.map((d) => <li key={d} className="flex items-center gap-2 text-[13.5px] text-encre-pale"><Lock className="size-3.5" aria-hidden />{t(d)}</li>)}</ul>
        </div>
      </div>
      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-papier-ligne/70 pt-4">
        <p className="text-[13px] text-encre-doux">{t('Chaque changement de droit est noté dans l’historique des activités.')}</p>
        <div className="flex gap-2">
          <Button variant="secondary" disabled={!change || envoi} onClick={() => setDroits(c.droits)}>{t('Annuler')}</Button>
          <Button disabled={!change || envoi} onClick={() => appeler(() => api(ecole(`/secretaires/${c.id}/droits`), 'PUT', { droits }), `Droits de ${nomDe(c)} enregistrés.`, 'Les droits n’ont pas pu être enregistrés.')}>{t('Enregistrer les droits')}</Button>
        </div>
      </div>

      {fenetre === 'infos' && <Infos c={c} onClose={() => setFenetre(null)} onFait={() => { setFenetre(null); recharger(); }} />}
      {fenetre === 'etat' && (
        <ModalMotif
          titre={c.actif ? t('Désactiver {v1}', { v1: nomDe(c) }) : t('Réactiver {v1}', { v1: nomDe(c) })}
          texte={c.actif ? t('Elle ne pourra plus se connecter et ses sessions ouvertes sont fermées. Son historique et ses opérations sont conservés.') : t('Elle pourra de nouveau se connecter avec ses droits actuels.')}
          bouton={c.actif ? 'Désactiver' : 'Réactiver'}
          danger={c.actif}
          rappel="Le compte n’est jamais supprimé : son historique reste consultable."
          onValider={(motif) => appeler(
            () => (c.actif ? api(ecole(`/secretaires/${c.id}/desactiver`), 'POST', { motif }) : api(ecole(`/secretaires/${c.id}/reactiver`), 'POST')),
            c.actif ? 'Compte désactivé.' : 'Compte réactivé.', 'Le changement n’a pas pu être enregistré.',
          )}
          onClose={() => setFenetre(null)}
        />
      )}
      {acces && <AccesEnvoye c={c} r={acces} onClose={() => setAcces(null)} />}
    </section>
  );
}

function Infos({ c, onClose, onFait }: { c: SecretaireServeur; onClose: () => void; onFait: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ nom: c.nom, prenom: c.prenom, email: c.email ?? '', telephone: c.telephone ?? '' });
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const enregistrer = async () => {
    setEnvoi(true);
    setErreur('');
    try {
      await api(ecole(`/secretaires/${c.id}`), 'PUT', { nom: f.nom.trim(), prenom: f.prenom.trim(), email: f.email.trim(), telephone: f.telephone.trim() || null });
      toast(t('Informations mises à jour.'));
      onFait();
    } catch (x) {
      setErreur(message(x, 'Les informations n’ont pas pu être enregistrées.'));
    } finally {
      setEnvoi(false);
    }
  };
  return (
    <Modal title={t('Modifier les informations')} lead={nomDe(c)} onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>{t('Annuler')}</Button><Button disabled={envoi} onClick={enregistrer}>{t('Enregistrer')}</Button></>}>
      <Grille>
        <Champ label={t('Nom')}><Saisie value={f.nom} onChange={(e) => setF({ ...f, nom: e.target.value })} /></Champ>
        <Champ label={t('Prénom')}><Saisie value={f.prenom} onChange={(e) => setF({ ...f, prenom: e.target.value })} /></Champ>
        <Champ label={t('E-mail (identifiant)')}><Saisie type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Champ>
        <Champ label={t('Téléphone')}><Saisie inputMode="tel" value={f.telephone} onChange={(e) => setF({ ...f, telephone: e.target.value })} placeholder={t('6XX XX XX XX')} /></Champ>
      </Grille>
      {erreur && <p role="alert" className="mt-3 text-sm text-stylo">{t(erreur)}</p>}
    </Modal>
  );
}

function NouvelleSecretaire({ onClose }: { onClose: (id?: number) => void }) {
  const [f, setF] = useState({ nom: '', prenom: '', email: '', telephone: '', modele: Object.keys(MODELES)[0] });
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const creer = async () => {
    setEnvoi(true);
    setErreur('');
    try {
      const r = await api<{ data: SecretaireServeur }>(ecole('/secretaires'), 'POST', {
        nom: f.nom.trim(), prenom: f.prenom.trim(), email: f.email.trim(), telephone: f.telephone.trim() || null, droits: MODELES[f.modele],
      });
      onClose(r.data.id);
    } catch (x) {
      setErreur(message(x, 'Le compte n’a pas pu être créé.'));
    } finally {
      setEnvoi(false);
    }
  };
  return (
    <Modal title={t('Nouvelle secrétaire')} lead="Son compte est créé ; ensuite, « Envoyer l’accès » lui envoie un lien pour choisir son mot de passe." onClose={() => onClose()} footer={<><Button variant="secondary" onClick={() => onClose()}>{t('Annuler')}</Button><Button icon={Plus} disabled={envoi} onClick={creer}>{t('Créer le compte')}</Button></>}>
      <Grille>
        <Champ label={t('Nom')}><Saisie value={f.nom} onChange={(e) => setF({ ...f, nom: e.target.value })} placeholder={t('Exemple : TAGNE')} /></Champ>
        <Champ label={t('Prénom')}><Saisie value={f.prenom} onChange={(e) => setF({ ...f, prenom: e.target.value })} placeholder={t('Exemple : Carine')} /></Champ>
        <Champ label={t('E-mail (identifiant)')}><Saisie type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder={t('prenom.nom@ecole.cm')} /></Champ>
        <Champ label={t('Téléphone (facultatif)')}><Saisie inputMode="tel" value={f.telephone} onChange={(e) => setF({ ...f, telephone: e.target.value })} placeholder={t('6XX XX XX XX')} /></Champ>
        <Champ label={t('Droits de départ')} className="sm:col-span-2" aide={t('Vous pourrez ensuite ajuster chaque droit.')}><Liste value={f.modele} onChange={(e) => setF({ ...f, modele: e.target.value })} options={Object.keys(MODELES)} /></Champ>
      </Grille>
      {erreur && <p role="alert" className="mt-3 text-sm text-stylo">{t(erreur)}</p>}
    </Modal>
  );
}

function AccesEnvoye({ c, r, onClose }: { c: SecretaireServeur; r: Acces; onClose: () => void }) {
  const toast = useToast();
  const expire = new Date(r.expire_le).toLocaleString(localeDates(), { dateStyle: 'long', timeStyle: 'short' });
  const texte = `Bonjour ${nomDe(c)}, voici le lien pour activer votre compte du secrétariat et choisir votre mot de passe : ${r.lien_activation}\n\nCe lien marche une seule fois, jusqu’au ${expire}. Ne le partagez avec personne.`;
  return (
    <Modal title={t('Accès de la secrétaire')} lead={nomDe(c)} onClose={onClose} footer={<>
      <Button variant="secondary" onClick={onClose}>{t('Fermer')}</Button>
      {c.telephone && (
        <a href={lienWhatsApp(texte, c.telephone)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-[10px] bg-[#128C4A] px-4 text-sm font-semibold text-white hover:bg-[#0E7A40]">
          <MessageCircle className="size-4" aria-hidden /> {t('Envoyer aussi par WhatsApp')}
        </a>
      )}
    </>}>
      <div className="space-y-3">
        <Note ton={r.email_parti ? 'encre' : 'feutre'}>
          {r.email_parti ? t('Le lien est parti par e-mail à {email}. Il est valable jusqu’au {expire}.', { email: String(c.email), expire }) : t('L’e-mail n’est pas parti. Transmettez le lien ci-dessous à cette secrétaire seulement.')}
        </Note>
        <div className="flex items-center justify-between gap-3 rounded-xl bg-papier px-4 py-3">
          <span className="min-w-0 break-all text-sm font-semibold">{t(r.lien_activation)}</span>
          <IconButton icon={Copy} label={t('Copier le lien')} onClick={() => navigator.clipboard?.writeText(r.lien_activation).then(() => toast(t('Copié.')), () => toast(t('Copie impossible : notez-le à la main.')))} />
        </div>
      </div>
    </Modal>
  );
}
