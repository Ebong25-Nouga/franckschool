import { localeDates } from '../../lib/langue';
import clsx from 'clsx';
import { AlertTriangle, Check, Circle, Download, Loader2, Lock, Wifi } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button, Modal, useToast } from '../../components/kit';
import { ECOLES, type Sauvegarde } from '../../lib/sauvegardes';
import {
  ETAPES_ECOLE, MDP_FICHIER_MIN, MINUTES_LIEN, STATUTS, annuler, demander, elevesDe, fichierDemo, lienEnCours, lireTelechargement, masquerIp, nomFichier, secondesRestantes, tailleEcole, telechargementsDe, utiliser,
  type Erreurs, type PorteeTelechargement, type Telechargement,
} from '../../lib/telechargements';
import { t } from '@/lib/langue';

/**
 * Téléchargement d'une sauvegarde par lien temporaire (maquette validée le 03/12).
 * Trois temps dans la même fenêtre : la demande, la préparation (une seule école), puis le lien prêt.
 */

const hm = (iso: string) => new Date(iso).toLocaleTimeString(localeDates(), { hour: '2-digit', minute: '2-digit' });
const jjmm = (iso: string) => new Date(iso).toLocaleDateString(localeDates(), { day: '2-digit', month: '2-digit' });
const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

/** Suit les changements du stockage (préparation, expiration). */
function useTelechargements() {
  const [, setN] = useState(0);
  useEffect(() => {
    const f = () => setN((n) => n + 1);
    window.addEventListener('fs:telechargements', f);
    return () => window.removeEventListener('fs:telechargements', f);
  }, []);
}

const TONS: Record<Telechargement['statut'], string> = {
  preparation: 'bg-brand-50 text-brand-700',
  pret: 'bg-brand-50 text-brand-700',
  utilise: 'bg-valide-50 text-valide-700',
  expire: 'bg-papier-2 text-encre-doux',
  annule: 'bg-papier-2 text-encre-doux',
};
export function StatutLien({ tv }: { tv: Telechargement }) {
  return (
    <span className={clsx('inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12px] font-semibold', TONS[tv.statut])}>
      {tv.statut === 'preparation' ? <Loader2 className="size-3 animate-spin" aria-hidden /> : tv.statut === 'utilise' ? <Check className="size-3" aria-hidden /> : null}
      {t(STATUTS[tv.statut])}
    </span>
  );
}

/** Historique des téléchargements, en bas de la fiche d'une sauvegarde. */
export function HistoriqueTelechargements({ sauvegardeId, onReprendre }: { sauvegardeId: string; onReprendre: () => void }) {
  useTelechargements();
  const l = telechargementsDe(sauvegardeId);
  return (
    <section className="mt-6" aria-labelledby="titre-telechargements">
      <h3 id="titre-telechargements" className="text-[14px] font-bold">{t('Téléchargements de cette sauvegarde')}</h3>
      {!l.length && <p className="mt-1.5 text-[13px] text-encre-doux">{t('Jamais téléchargée.')}</p>}
      <ul className="mt-1 divide-y divide-papier-ligne/70">
        {l.map((tv) => (
          <li key={tv.id} className="flex items-start justify-between gap-3 py-2.5 text-[13px]">
            <div className="min-w-0">
              <p><b>{t(tv.par)}</b> · {tv.ecole ? t('{ecole} seulement', { ecole: tv.ecole }) : t('Toute la plateforme')}</p>
              <p className="text-[12.5px] text-encre-doux">{jjmm(tv.demandeLe)} {t('à')} {hm(tv.demandeLe)} · {masquerIp(tv.adresseIp)} · « {t(tv.motif)} »</p>
              {(tv.statut === 'pret' || tv.statut === 'preparation') && (
                <button type="button" onClick={onReprendre} className="mt-1 cursor-pointer text-[12.5px] font-semibold text-brand-700 hover:underline">{t('Ouvrir le lien')}</button>
              )}
            </div>
            <StatutLien tv={tv} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function Champ({ label, erreur, children }: { label: string; erreur?: string; children: React.ReactNode }) {
  return (
    <label className="mt-3.5 block">
      <span className="field-label">{t(label)} <span className="text-stylo">*</span></span>
      {children}
      {erreur && <span className="mt-1 block text-[12.5px] font-medium text-stylo-700">{t(erreur)}</span>}
    </label>
  );
}

export function ModalTelechargement({ s, lienId, onClose }: { s: Sauvegarde; lienId?: string; onClose: () => void }) {
  const toast = useToast();
  useTelechargements();
  const [id, setId] = useState<string | null>(() => lienId ?? lienEnCours(s.id)?.id ?? null);
  const tv = id ? lireTelechargement(id) : undefined;

  // Compte à rebours du lien
  const [, setTic] = useState(0);
  useEffect(() => {
    if (tv?.statut !== 'pret') return;
    const i = window.setInterval(() => setTic((n) => n + 1), 1000);
    return () => window.clearInterval(i);
  }, [tv?.statut]);

  if (!tv) return <Formulaire s={s} onClose={onClose} onCree={(n) => { setId(n.id); if (n.statut === 'pret') toast(t('Lien créé : valable 15 minutes.')); }} />;
  if (tv.statut === 'preparation') return <Preparation tv={tv} onClose={onClose} />;
  return <Lien tv={tv} onClose={onClose} onNouvelle={() => setId(null)} />;
}

function Formulaire({ s, onClose, onCree }: { s: Sauvegarde; onClose: () => void; onCree: (tv: Telechargement) => void }) {
  const [portee, setPortee] = useState<PorteeTelechargement>('tout');
  const [ecole, setEcole] = useState('');
  const [motif, setMotif] = useState('');
  const [mdpFichier, setMdpFichier] = useState('');
  const [mdpFichierBis, setMdpFichierBis] = useState('');
  const [mdp, setMdp] = useState('');
  const [code, setCode] = useState('');
  const [err, setErr] = useState<Erreurs>({});
  const valider = () => {
    const r = demander({ sauvegardeId: s.id, portee, ecole: ecole || undefined, motif, mdpFichier, mdpFichierBis, mdp, code });
    if ('id' in r) onCree(r as Telechargement);
    else setErr(r);
  };
  const taille = (n?: number) => `${n ?? 0} Mo`;
  const date = `${new Date(s.debut).toLocaleDateString(localeDates(), { day: '2-digit', month: '2-digit' })} à ${hm(s.debut)}`;
  return (
    <Modal
      title={t('Télécharger la sauvegarde')}
      lead={`${s.id} · ${date} · ${taille(s.tailleMo)}`}
      onClose={onClose}
      width="max-w-lg"
      footer={<><Button variant="secondary" onClick={onClose}>{t('Annuler')}</Button><Button icon={Lock} onClick={valider}>{t('Créer le lien')}</Button></>}
    >
      {err.general && <p role="alert" className="mb-3 rounded-xl bg-stylo-50 px-3.5 py-3 text-[13.5px] font-medium text-stylo-700">{t(err.general)}</p>}
      <fieldset>
        <legend className="field-label">{t('Quoi ?')}</legend>
        <div className="mt-1 grid gap-2">
          {([['tout', 'Toute la plateforme', `Toutes les écoles · ${taille(s.tailleMo)} · prêt tout de suite`], ['ecole', 'Une seule école', 'Ses données seulement (ex. une école qui quitte Franck School) · préparé en 2 à 5 min']] as const).map(([v, titre, texte]) => (
            <label key={v} className={clsx('flex cursor-pointer gap-3 rounded-xl p-3 ring-inset transition-colors', portee === v ? 'bg-brand-50 ring-2 ring-brand-600' : 'ring-1 ring-papier-ligne hover:ring-brand-300')}>
              <input type="radio" name="portee" value={v} checked={portee === v} onChange={() => setPortee(v)} className="mt-0.5 size-4 accent-brand-700" />
              <span className="text-[13px]"><b className="block text-[13.5px]">{t(titre)}</b><span className="text-encre-doux">{texte}</span></span>
            </label>
          ))}
        </div>
      </fieldset>
      {portee === 'ecole' && (
        <Champ label={t('École')} erreur={err.ecole}>
          <select className="field-input" value={ecole} onChange={(e) => setEcole(e.target.value)}>
            <option value="">{t('Choisir…')}</option>
            {ECOLES.map((e) => <option key={e.nom} value={e.nom}>{t(e.nom)} · {tailleEcole(s, e.nom)} {t('Mo')}</option>)}
          </select>
        </Champ>
      )}
      <p className="mt-3.5 flex gap-2 rounded-xl bg-orange-50 px-3.5 py-3 text-[12.5px] text-[#6B3A00]">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span>{t('Ce fichier contient les données personnelles d’élèves mineurs, de parents et de paiements. À garder sur un support chiffré, jamais envoyé par WhatsApp ou e-mail.')}</span>
      </p>
      <Champ label={t('Motif')} erreur={err.motif}>
        <input value={motif} onChange={(e) => setMotif(e.target.value)} className="field-input" placeholder={t('Ex. : copie hors ligne du trimestre')} />
      </Champ>
      <div className="grid gap-x-3 sm:grid-cols-2 [&>*]:min-w-0">
        <Champ label={t('Mot de passe du fichier')} erreur={err.mdpFichier}>
          <input type="password" autoComplete="new-password" value={mdpFichier} onChange={(e) => setMdpFichier(e.target.value)} className="field-input" />
        </Champ>
        <Champ label={t('Le retaper')} erreur={err.mdpFichierBis}>
          <input type="password" autoComplete="new-password" value={mdpFichierBis} onChange={(e) => setMdpFichierBis(e.target.value)} className="field-input" />
        </Champ>
      </div>
      <p className="mt-1.5 text-[12.5px] text-encre-doux">{MDP_FICHIER_MIN} {t('caractères minimum, lettres et chiffres. À retenir : Franck School ne le garde pas et ne pourra pas ouvrir le fichier à votre place.')}</p>
      <div className="grid gap-x-3 sm:grid-cols-2 [&>*]:min-w-0">
        <Champ label={t('Votre mot de passe')} erreur={err.mdp}>
          <input type="password" autoComplete="current-password" value={mdp} onChange={(e) => setMdp(e.target.value)} className="field-input" />
        </Champ>
        <Champ label={t('Code de vérification')} erreur={err.code}>
          <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" className="field-input font-mono tracking-[0.3em]" placeholder="123456" />
        </Champ>
      </div>
    </Modal>
  );
}

function Preparation({ tv, onClose }: { tv: Telechargement; onClose: () => void }) {
  const pct = Math.round(((tv.etape + 0.5) / ETAPES_ECOLE.length) * 100);
  const eleves = tv.ecole ? elevesDe(tv.ecole) : 0;
  return (
    <Modal title={t('Préparation de la copie')} lead={`${tv.ecole} · depuis ${tv.sauvegardeId}`} onClose={onClose} width="max-w-lg" footer={<Button variant="secondary" onClick={onClose}>{t('Fermer')}</Button>}>
      <div className="flex justify-between text-[13.5px]"><b>{t(ETAPES_ECOLE[tv.etape])}</b><span>{pct} %</span></div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-papier-2" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={t('Préparation')}>
        <div className="h-full rounded-full bg-brand-700 transition-[width] duration-500" style={{ width: `${pct}%` }} />
      </div>
      <ol className="mt-4 grid gap-2 text-[13px]">
        {ETAPES_ECOLE.map((e, i) => (
          <li key={e} className={clsx('flex items-center gap-2', i < tv.etape ? 'font-medium text-valide-700' : i === tv.etape ? 'font-semibold' : 'text-encre-pale')}>
            {i < tv.etape ? <Check className="size-4" aria-hidden /> : i === tv.etape ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Circle className="size-3.5" aria-hidden />}
            {t(e)}{i === 2 && eleves ? t(' ({v1} élèves)', { v1: eleves.toLocaleString('fr-FR') }) : ''}
          </li>
        ))}
      </ol>
      <p className="mt-4 text-[12.5px] text-encre-doux">{t('Vous pouvez fermer cette fenêtre : une notification arrive quand le lien est prêt.')}</p>
    </Modal>
  );
}

function Lien({ tv, onClose, onNouvelle }: { tv: Telechargement; onClose: () => void; onNouvelle: () => void }) {
  const toast = useToast();
  const reste = secondesRestantes(tv);
  const telecharger = () => {
    {
      const r = utiliser(tv.id);
      if (typeof r === 'string') return toast(t(r));
      const f = fichierDemo(r);
      try {
        const url = URL.createObjectURL(new Blob([f.contenu], { type: 'text/plain;charset=utf-8' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = f.nom;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } catch {
        /* le navigateur refuse : le lien reste noté comme utilisé */
      }
      toast(t('Téléchargement lancé. Le lien ne marchera plus.'));
    }
  };
  const lead = `${tv.ecole ?? 'Toute la plateforme'} · ${tv.sauvegardeId} · ${tv.tailleMo} Mo`;

  if (tv.statut !== 'pret') {
    const titre = tv.statut === 'utilise' ? 'Fichier téléchargé' : tv.statut === 'expire' ? 'Lien expiré' : 'Lien annulé';
    return (
      <Modal title={t(titre)} lead={lead} onClose={onClose} width="max-w-lg" footer={<>{tv.statut !== 'utilise' && <Button variant="secondary" onClick={onNouvelle}>{t('Nouvelle demande')}</Button>}<Button onClick={onClose}>{t('Fermer')}</Button></>}>
        {tv.statut === 'utilise' ? (
          <p className="flex gap-2 rounded-xl bg-valide-50 px-3.5 py-3 text-[13px] text-valide-700"><Check className="mt-0.5 size-4 shrink-0" aria-hidden /><span>{t('Téléchargé à')} {hm(tv.utiliseLe!)}{t('. Le lien ne marche plus et le fichier temporaire a été effacé du serveur. Ouvrez le ZIP avec le mot de passe du fichier.')}</span></p>
        ) : (
          <p className="text-[13.5px] text-encre-doux">{tv.statut === 'expire' ? t('Le lien n’a pas été utilisé dans les {MINUTES_LIEN} minutes.', { MINUTES_LIEN }) : t('Le lien a été annulé.')} {t('Le fichier temporaire a été effacé du serveur. Faites une nouvelle demande si besoin.')}</p>
        )}
        {tv.empreinte && <p className="mt-3 text-[12.5px] text-encre-doux">{t('Empreinte SHA-256 :')} <span className="font-mono">{t(tv.empreinte)}</span></p>}
      </Modal>
    );
  }
  return (
    <Modal
      title={t('Lien prêt')}
      lead={lead}
      onClose={onClose}
      width="max-w-lg"
      footer={<><Button variant="secondary" className="text-stylo-700" onClick={() => { annuler(tv.id); toast(t('Lien annulé. Le fichier temporaire est effacé.')); }}>{t('Annuler le lien')}</Button><Button variant="secondary" onClick={onClose}>{t('Fermer')}</Button></>}
    >
      <div className="flex flex-col items-center gap-1 text-center sm:flex-row sm:items-center sm:gap-4 sm:text-left">
        <div className="shrink-0">
          <span className="text-[12.5px] text-encre-doux">{t('Valable encore')}</span>
          <p className="text-[34px] font-extrabold leading-none tracking-[-0.02em] tabular-nums" aria-live="off">{mmss(reste)}</p>
        </div>
        <p className="text-[12.5px] text-encre-doux">{t('Un seul usage · depuis cet appareil seulement (adresse')} {masquerIp(tv.adresseIp)}{t(') · le lien ne marche pas s’il est copié ailleurs.')}</p>
      </div>
      <Button icon={Download} size="lg" className="mt-4 w-full" onClick={telecharger}>
        <span className="truncate"><span className="hidden sm:inline">{t('Télécharger')} {nomFichier(tv)} </span><span className="sm:hidden">{t('Télécharger')} </span>({tv.tailleMo} {t('Mo)')}</span>
      </Button>
      <p className="mt-3 flex gap-2 rounded-xl bg-orange-50 px-3.5 py-2.5 text-[12.5px] text-[#6B3A00] sm:hidden"><Wifi className="mt-0.5 size-4 shrink-0" aria-hidden />{tv.tailleMo} {t('Mo : utilisez plutôt le Wi-Fi ou un ordinateur.')}</p>
      <p className="mt-3 flex gap-2 rounded-xl bg-valide-50 px-3.5 py-3 text-[12.5px] text-valide-700"><Lock className="mt-0.5 size-4 shrink-0" aria-hidden /><span>{t('Le fichier est un ZIP chiffré (AES-256) : il s’ouvre seulement avec le mot de passe que vous avez choisi. Franck School ne le connaît pas.')}</span></p>
      <p className="mt-3 text-[12.5px] text-encre-doux">{t('Empreinte SHA-256 pour vérifier le fichier :')} <span className="font-mono">{tv.empreinte}</span> {t('· noté au journal comme action sensible.')}</p>
    </Modal>
  );
}
