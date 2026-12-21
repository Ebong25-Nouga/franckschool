import { localeDates } from '../../lib/langue';
import clsx from 'clsx';
import type { LucideIcon } from 'lucide-react';
import { AlertTriangle, Camera, Check, Copy, History, KeyRound, Laptop, LogOut, MapPin, MessageSquareText, Printer, ShieldCheck, Smartphone, SmartphoneNfc, Ticket } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { Avatar, Button, Modal, PageHeader, Panel, PanelHead, Pill, Segmented, useToast } from '../../components/kit';
import {
  CODES_TOTAL, JOURS_HISTORIQUE, MDP_HISTORIQUE, RESULTATS, changerApplication, changerMotDePasse, changerPhoto, changerSmsSecours, connexionsRecentes, deconnecterAutres,
  deconnecterSession, demanderChangementEmail, enregistrerProfil, estEchec, joursDepuis, lireCompte, masquerEmail, masquerTel, nouveauxCodes, renouvelerAvant, solidite,
  type Compte as C, type Connexion, type ResultatConnexion,
} from '../../lib/compte';
import { maintenant } from '../../lib/horloge';
import { lireParametres } from '../../lib/parametres';
import { t } from '@/lib/langue';

/**
 * Mon compte du Super Administrateur (cahier Super Admin, section 2 ; maquette validée le 03/12).
 * Changer l'e-mail, le mot de passe ou la double vérification redemande le mot de passe actuel.
 */
const date = (iso: string) => new Date(iso).toLocaleDateString(localeDates());
const heure = (iso: string) => new Date(iso).toLocaleTimeString(localeDates(), { hour: '2-digit', minute: '2-digit' });
function quand(iso: string) {
  const d = new Date(iso);
  const auj = maintenant();
  const hier = new Date(auj);
  hier.setDate(hier.getDate() - 1);
  if (d.toDateString() === auj.toDateString()) return `Aujourd’hui ${heure(iso)}`;
  if (d.toDateString() === hier.toDateString()) return `Hier ${heure(iso)}`;
  return `${d.toLocaleDateString(localeDates(), { day: '2-digit', month: '2-digit' })} ${heure(iso)}`;
}
function activite(iso: string) {
  const min = Math.round((maintenant().getTime() - new Date(iso).getTime()) / 60000);
  if (min < 5) return 'actif maintenant';
  if (min < 60) return `il y a ${min} min`;
  if (min < 12 * 60) return `il y a ${Math.round(min / 60)} h`;
  return quand(iso).replace('Hier', 'hier');
}
const TONS: Record<ResultatConnexion, 'valide' | 'stylo' | 'orange'> = { reussie: 'valide', echouee: 'stylo', bloquee: 'stylo', inhabituelle: 'orange' };
const mdpOk = (m: string) => m.length >= 6;

export default function Compte() {
  const toast = useToast();
  const [c, setC] = useState<C>(lireCompte);
  useEffect(() => {
    const f = () => setC(lireCompte());
    window.addEventListener('fs:compte', f);
    return () => window.removeEventListener('fs:compte', f);
  }, []);
  // Depuis la notification « Connexion inhabituelle » : on arrive sur l'historique
  const { hash } = useLocation();
  useEffect(() => {
    if (hash !== '#connexions') return;
    const tv = setTimeout(() => document.getElementById('connexions')?.scrollIntoView({ block: 'start' }), 80);
    return () => clearTimeout(tv);
  }, [hash]);
  const [fenetre, setFenetre] = useState<null | 'email' | 'application' | 'sms' | 'codes' | 'autres'>(null);
  const mdpRef = useRef<HTMLDivElement>(null);
  const [formMdp, setFormMdp] = useState(false);
  const voirMdp = () => {
    setFormMdp(true);
    setTimeout(() => mdpRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30);
  };

  return (
    <>
      <PageHeader title={t('Mon compte')} lead="Votre identité et la sécurité de votre compte Super Administrateur." />
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <div className="grid min-w-0 gap-5">
          <Profil c={c} onEmail={() => setFenetre('email')} />
          <div ref={mdpRef} className="scroll-mt-24">
            <MotDePasse c={c} ouvert={formMdp} onOuvrir={() => setFormMdp(true)} />
          </div>
          <Double c={c} ouvrir={setFenetre} />
        </div>
        <div className="grid min-w-0 gap-5">
          <Appareils c={c} onAutres={() => setFenetre('autres')} />
          <Historique c={c} onPasMoi={voirMdp} />
        </div>
      </div>

      {fenetre === 'email' && <ModalEmail actuel={c.profil.email} onClose={() => setFenetre(null)} onOk={(e) => { demanderChangementEmail(e); setFenetre(null); toast(t('Lien de confirmation envoyé à {v1}. L’adresse actuelle reste active jusqu’au clic.', { v1: masquerEmail(e) })); }} />}
      {fenetre === 'application' && <ModalApplication actuelle={c.double.application} onClose={() => setFenetre(null)} onOk={(n) => { changerApplication(n); setFenetre(null); toast(t('Application de vérification changée : {n}. L’ancienne ne donne plus de codes valables.', { n })); }} />}
      {fenetre === 'sms' && <ModalSms actuel={c.double.smsSecours} onClose={() => setFenetre(null)} onOk={(tv) => { changerSmsSecours(tv); setFenetre(null); toast(t('Numéro de secours changé : {v1}.', { v1: masquerTel(tv) })); }} />}
      {fenetre === 'codes' && <ModalCodes onClose={() => setFenetre(null)} />}
      {fenetre === 'autres' && (
        <Modal
          title={t('Déconnecter les autres appareils ?')}
          lead="Ils devront se reconnecter avec le mot de passe et le code de vérification."
          onClose={() => setFenetre(null)}
          footer={<><Button variant="secondary" onClick={() => setFenetre(null)}>{t('Annuler')}</Button><Button variant="danger" icon={LogOut} onClick={() => { const n = deconnecterAutres(); setFenetre(null); toast(t('{n} appareil{v2} déconnecté{v3}.', { n, v2: n > 1 ? 's' : '', v3: n > 1 ? 's' : '' })); }}>{t('Déconnecter')}</Button></>}
        >
          <ul className="grid gap-2 text-sm">
            {c.sessions.filter((s) => !s.actuelle).map((s) => <li key={s.id} className="flex items-center gap-2"><LogOut className="size-4 text-encre-pale" aria-hidden /> <b>{t(s.appareil)}</b> <span className="text-encre-doux">· {t(s.lieu)}</span></li>)}
          </ul>
          <p className="mt-3 text-[13px] text-encre-doux">{t('Cet appareil reste connecté.')}</p>
        </Modal>
      )}
    </>
  );
}

/* ------------------------------ Identité ------------------------------ */
function Profil({ c, onEmail }: { c: C; onEmail: () => void }) {
  const toast = useToast();
  const [nom, setNom] = useState(c.profil.nom);
  const [tel, setTel] = useState(c.profil.telephone);
  const [essai, setEssai] = useState(false);
  const fichier = useRef<HTMLInputElement>(null);
  useEffect(() => {
    setNom(c.profil.nom);
    setTel(c.profil.telephone);
  }, [c.profil.nom, c.profil.telephone]);
  const modifie = nom.trim() !== c.profil.nom || tel.trim() !== c.profil.telephone;
  const nomOk = nom.trim().length >= 3;
  const telOk = /^\+?[\d\s]{9,17}$/.test(tel.trim());

  const choisirPhoto = (f: File | undefined) => {
    if (!f) return;
    if (!/^image\/(jpeg|png|webp)$/.test(f.type)) return toast(t('Choisissez une image JPG, PNG ou WebP.'));
    if (f.size > 5 * 1024 * 1024) return toast(t('Image trop lourde : 5 Mo au maximum.'));
    const img = new Image();
    img.onload = () => {
      // Réduite à 192 px : la photo reste légère (en production, elle va dans le stockage des fichiers)
      const tv = 192;
      const cv = document.createElement('canvas');
      cv.width = cv.height = tv;
      const r = Math.max(tv / img.width, tv / img.height);
      cv.getContext('2d')!.drawImage(img, (tv - img.width * r) / 2, (tv - img.height * r) / 2, img.width * r, img.height * r);
      URL.revokeObjectURL(img.src);
      toast(changerPhoto(cv.toDataURL('image/jpeg', 0.85)) ? t('Photo de profil changée.') : t('La photo n’a pas pu être enregistrée dans ce navigateur.'));
    };
    img.src = URL.createObjectURL(f);
  };

  return (
    <Panel className="p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-4">
          <Avatar name={c.profil.nom} photo={c.profil.photo} size="xl" />
          <div className="min-w-0">
            <h2 className="truncate text-[17px] font-semibold">{t(c.profil.nom)}</h2>
            <p className="text-[13px] text-encre-doux">{t('Super Administrateur · depuis le')} {date(c.profil.depuis)}</p>
          </div>
        </div>
        <div className="flex gap-2">
          <input ref={fichier} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { choisirPhoto(e.target.files?.[0]); e.target.value = ''; }} />
          <Button variant="secondary" size="sm" icon={Camera} onClick={() => fichier.current?.click()}>{c.profil.photo ? t('Changer la photo') : t('Ajouter une photo')}</Button>
          {c.profil.photo && <Button variant="ghost" size="sm" onClick={() => { changerPhoto(undefined); toast(t('Photo retirée.')); }}>{t('Retirer')}</Button>}
        </div>
      </div>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <label className="block min-w-0">
          <span className="field-label">{t('Nom complet')}</span>
          <input value={nom} onChange={(e) => setNom(e.target.value)} autoComplete="name" className="field-input" />
          {essai && !nomOk && <span className="mt-1 block text-[12.5px] font-medium text-stylo-700">{t('3 caractères minimum.')}</span>}
        </label>
        <label className="block min-w-0">
          <span className="field-label">{t('Téléphone')}</span>
          <input value={tel} onChange={(e) => setTel(e.target.value)} inputMode="tel" autoComplete="tel" className="field-input chiffres" />
          {essai && !telOk && <span className="mt-1 block text-[12.5px] font-medium text-stylo-700">{t('Numéro incomplet.')}</span>}
        </label>
      </div>
      <div className="mt-4">
        <span className="field-label">{t('Adresse e-mail (sert à se connecter)')}</span>
        <div className="flex min-h-11 items-center justify-between gap-3 rounded-[10px] bg-papier/70 px-3.5 ring-1 ring-inset ring-papier-ligne">
          <span className="min-w-0 truncate text-sm">{masquerEmail(c.profil.email)}</span>
          <button type="button" onClick={onEmail} className="cursor-pointer text-sm font-semibold text-brand-700 hover:underline">{t('Changer')}</button>
        </div>
        <p className="mt-1.5 text-[12.5px] text-encre-doux">{t('Un lien de confirmation est envoyé à la nouvelle adresse ; l’ancienne reste active jusqu’au clic.')}</p>
      </div>
      {modifie && (
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={() => { setNom(c.profil.nom); setTel(c.profil.telephone); setEssai(false); }}>{t('Annuler')}</Button>
          <Button size="sm" icon={Check} onClick={() => { setEssai(true); if (nomOk && telOk) { enregistrerProfil(nom.trim(), tel.trim()); setEssai(false); toast(t('Profil enregistré.')); } }}>{t('Enregistrer')}</Button>
        </div>
      )}
    </Panel>
  );
}

/* ------------------------------ Mot de passe ------------------------------ */
function MotDePasse({ c, ouvert, onOuvrir }: { c: C; ouvert: boolean; onOuvrir: () => void }) {
  const toast = useToast();
  const [actuel, setActuel] = useState('');
  const [nouveau, setNouveau] = useState('');
  const [conf, setConf] = useState('');
  const [autres, setAutres] = useState(true);
  const [essai, setEssai] = useState(false);
  const s = solidite(nouveau);
  const jours = joursDepuis(c.mdpChangeLe);
  const limite = renouvelerAvant(c);
  const proche = (limite.getTime() - maintenant().getTime()) / 86400000 < 14;
  const erreurs = {
    actuel: !mdpOk(actuel) ? 'Mot de passe actuel obligatoire.' : '',
    nouveau: nouveau.length < s.min ? `${s.min} caractères minimum.` : s.score < 3 ? 'Trop faible : ajoutez ' + s.regles.filter((r) => !r.ok).map((r) => r.texte).join(', ') + '.' : nouveau === actuel ? 'Le nouveau doit être différent de l’actuel.' : '',
    conf: conf !== nouveau ? 'Les deux mots de passe ne sont pas identiques.' : '',
  };
  const valider = () => {
    setEssai(true);
    if (erreurs.actuel || erreurs.nouveau || erreurs.conf) return;
    const n = changerMotDePasse(autres);
    setActuel(''); setNouveau(''); setConf(''); setEssai(false);
    toast(t('Mot de passe changé.{v1}', { v1: n ? ` ${n} autre${n > 1 ? 's' : ''} appareil${n > 1 ? 's' : ''} déconnecté${n > 1 ? 's' : ''}.` : '' }));
  };
  const erreur = (tv: string) => essai && tv && <span className="mt-1 block text-[12.5px] font-medium text-stylo-700">{t(tv)}</span>;

  return (
    <Panel>
      <PanelHead icon={KeyRound} title={t('Mot de passe')} hint={<>{t('Changé')} {jours === 0 ? t('aujourd’hui') : t('il y a {jours} jour{v2}', { jours, v2: jours > 1 ? 's' : '' })} · <span className={clsx(proche && 'font-semibold text-orange')}>{t('à renouveler avant le')} {date(limite.toISOString())}</span> <span className="hidden sm:inline">{t('(tous les')} {lireParametres().securite.renouvellement} {t('jours)')}</span></>} />
      <div className="px-5 pb-5 sm:px-6 sm:pb-6">
        {!ouvert && <Button variant="secondary" className="w-full sm:hidden" onClick={onOuvrir}>{t('Changer le mot de passe')}</Button>}
        <form className={clsx(!ouvert && 'hidden sm:block')} onSubmit={(e) => { e.preventDefault(); valider(); }} noValidate>
          <input type="text" autoComplete="username" value={c.profil.email} readOnly hidden />
          <label className="block">
            <span className="field-label">{t('Mot de passe actuel')}</span>
            <input type="password" autoComplete="current-password" value={actuel} onChange={(e) => setActuel(e.target.value)} className="field-input" />
            {erreur(erreurs.actuel)}
          </label>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="block min-w-0">
              <span className="field-label">{t('Nouveau mot de passe')}</span>
              <input type="password" autoComplete="new-password" value={nouveau} onChange={(e) => setNouveau(e.target.value)} className="field-input" aria-describedby="force-mdp" />
              {erreur(erreurs.nouveau)}
            </label>
            <label className="block min-w-0">
              <span className="field-label">{t('Confirmer')}</span>
              <input type="password" autoComplete="new-password" value={conf} onChange={(e) => setConf(e.target.value)} className="field-input" />
              {erreur(erreurs.conf)}
            </label>
          </div>
          <div className="mt-3 flex gap-1" aria-hidden>
            {[1, 2, 3, 4].map((i) => <span key={i} className={clsx('h-1.5 flex-1 rounded-full', i <= s.score ? (s.score >= 3 ? 'bg-valide' : s.score === 2 ? 'bg-orange' : 'bg-stylo') : 'bg-papier-2')} />)}
          </div>
          <p id="force-mdp" className="mt-1.5 text-[12.5px] text-encre-doux">
            {nouveau ? <><b className="text-encre">{t(s.libelle)}</b> · {nouveau.length} {t('caractères ·')} </> : null}
            {s.regles.map((r, i) => <span key={r.texte} className={clsx(nouveau && r.ok && 'text-valide-700')}>{i ? ', ' : ''}{nouveau && r.ok ? '✓ ' : ''}{t(r.texte)}</span>)}
            {t('. Il ne peut pas être un des')} {MDP_HISTORIQUE} {t('derniers.')}
          </p>
          <label className="mt-4 flex cursor-pointer items-start gap-2.5 text-sm">
            <input type="checkbox" checked={autres} onChange={(e) => setAutres(e.target.checked)} className="mt-0.5 size-4 accent-brand-700" />
            {t('Déconnecter mes autres appareils après le changement')}
          </label>
          <div className="mt-4 flex justify-end">
            <Button type="submit" className="w-full sm:w-auto">{t('Changer le mot de passe')}</Button>
          </div>
        </form>
      </div>
    </Panel>
  );
}

/* ------------------------------ Double vérification ------------------------------ */
function Ligne({ icon: Icon, titre, children, action }: { icon: LucideIcon; titre: ReactNode; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center gap-3 py-3.5">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-papier-2 text-encre-doux"><Icon className="size-[18px]" aria-hidden /></span>
      <div className="min-w-0 flex-1 text-[13px] text-encre-doux">
        <p className="text-sm font-semibold text-encre">{titre}</p>
        {children}
      </div>
      {action}
    </div>
  );
}
function Double({ c, ouvrir }: { c: C; ouvrir: (f: 'application' | 'sms' | 'codes') => void }) {
  const peu = c.double.codesRestants <= 3;
  return (
    <Panel>
      <PanelHead icon={ShieldCheck} title={t('Double vérification')} hint="Un code à 6 chiffres est demandé à chaque connexion sur un nouvel appareil." action={<Pill tone="valide">{t('Activée')}</Pill>} />
      <div className="divide-y divide-papier-ligne/70 px-5 sm:px-6">
        <Ligne icon={SmartphoneNfc} titre={t('Application d’authentification')} action={<Button variant="secondary" size="sm" onClick={() => ouvrir('application')}>{t('Changer')}</Button>}>
          {t(c.double.application)} {t('· activée le')} {date(c.double.activeeLe)}
        </Ligne>
        <Ligne icon={MessageSquareText} titre={t('SMS de secours')} action={<Button variant="secondary" size="sm" onClick={() => ouvrir('sms')}>{t('Modifier')}</Button>}>
          <span className="chiffres">{masquerTel(c.double.smsSecours)}</span><span className="hidden sm:inline"> {t('· si l’application n’est pas disponible')}</span>
        </Ligne>
        <Ligne icon={Ticket} titre={t('Codes de secours')} action={<Button variant="secondary" size="sm" onClick={() => ouvrir('codes')}><span>{t('Nouveaux')}<span className="hidden sm:inline"> {t('codes')}</span></span></Button>}>
          <span className={clsx(peu && 'font-semibold text-orange')}>{c.double.codesRestants} {t('code')}{c.double.codesRestants > 1 ? 's' : ''} {t('restant')}{c.double.codesRestants > 1 ? 's' : ''} {t('sur')} {CODES_TOTAL}</span>
          <span className="hidden sm:inline"> {t('· à imprimer et ranger en lieu sûr')}</span>
        </Ligne>
      </div>
      <p className="border-t border-papier-ligne/70 px-5 py-3.5 text-[12.5px] text-encre-doux sm:px-6">{t('Obligatoire pour les Super Admins (Paramètres › Sécurité) : elle ne peut pas être désactivée ici.')}</p>
    </Panel>
  );
}

/* ------------------------------ Appareils ------------------------------ */
function Appareils({ c, onAutres }: { c: C; onAutres: () => void }) {
  const toast = useToast();
  const autres = c.sessions.filter((s) => !s.actuelle).length;
  const n = c.sessions.length;
  return (
    <Panel>
      <PanelHead icon={MapPin} title={t('Appareils connectés')} hint={`${n} session${n > 1 ? 's' : ''} ouverte${n > 1 ? 's' : ''} · déconnexion après ${lireParametres().securite.inactivite} min d’inactivité`} />
      <ul className="divide-y divide-papier-ligne/70 px-5 sm:px-6">
        {c.sessions.map((s) => (
          <li key={s.id}>
            <Ligne
              icon={s.type === 'telephone' ? Smartphone : Laptop}
              titre={<>{t(s.appareil)}{s.actuelle && <span className="ml-2 rounded-md bg-brand-50 px-1.5 py-0.5 text-[11px] font-bold text-brand-700">{t('Cet appareil')}</span>}</>}
              action={!s.actuelle && <Button variant="secondary" size="sm" onClick={() => { deconnecterSession(s.id); toast(t('{appareil} déconnecté.', { appareil: s.appareil })); }} aria-label={t('Déconnecter {appareil}', { appareil: s.appareil })}>{t('Déconnecter')}</Button>}
            >
              {t(s.lieu)} · <span className="chiffres">{t(s.ip)}</span> · {activite(s.derniere)}
            </Ligne>
          </li>
        ))}
      </ul>
      {autres > 0 ? (
        <div className="border-t border-papier-ligne/70 px-5 py-3.5 sm:px-6">
          <Button variant="secondary" size="sm" icon={LogOut} className="w-full text-stylo sm:w-auto" onClick={onAutres}>{t('Déconnecter les autres appareils')}</Button>
        </div>
      ) : (
        <p className="border-t border-papier-ligne/70 px-5 py-3.5 text-[13px] text-encre-doux sm:px-6">{t('Aucun autre appareil connecté.')}</p>
      )}
    </Panel>
  );
}

/* ------------------------------ Historique ------------------------------ */
function Historique({ c, onPasMoi }: { c: C; onPasMoi: () => void }) {
  const [filtre, setFiltre] = useState<'toutes' | 'echecs'>('toutes');
  const [nb, setNb] = useState(8);
  const toutes = connexionsRecentes(c);
  const echecs = toutes.filter(estEchec);
  const liste = filtre === 'echecs' ? echecs : toutes;
  return (
    <Panel>
      <div id="connexions" className="scroll-mt-24" />
      <PanelHead
        icon={History}
        title={t('Historique des connexions')}
        hint={`${JOURS_HISTORIQUE} derniers jours · réussies et échouées`}
        action={<Segmented label={t('Filtrer les connexions')} value={filtre} onChange={(v) => { setFiltre(v); setNb(8); }} options={[{ value: 'toutes', label: 'Toutes' }, { value: 'echecs', label: 'Échouées', count: echecs.length }]} />}
      />
      <ul className="divide-y divide-papier-ligne/70 border-t border-papier-ligne/70">
        {liste.slice(0, nb).map((x) => <LigneConnexion key={x.id} x={x} />)}
      </ul>
      {liste.length > nb && (
        <div className="border-t border-papier-ligne/70 px-5 py-3 text-center sm:px-6">
          <Button variant="ghost" size="sm" onClick={() => setNb(nb + 8)}>{t('Voir plus (')}{liste.length - nb})</Button>
        </div>
      )}
      <p className="flex items-start gap-2 border-t border-papier-ligne/70 px-5 py-3.5 text-[13px] text-encre-doux sm:px-6">
        <AlertTriangle className="mt-0.5 size-4 shrink-0 text-stylo" aria-hidden />
        <span>{t('Ce n’était pas vous ?')} <button type="button" onClick={onPasMoi} className="cursor-pointer font-semibold text-stylo hover:underline">{t('Changez votre mot de passe')}</button> {t('et déconnectez les autres appareils.')}</span>
      </p>
    </Panel>
  );
}
function LigneConnexion({ x }: { x: Connexion }) {
  const grave = x.resultat === 'bloquee';
  return (
    <li className={clsx('flex items-start gap-3 px-5 py-3 sm:px-6', grave && 'bg-stylo-50/50')}>
      <div className="min-w-0 flex-1">
        <p className={clsx('text-sm font-semibold chiffres', grave ? 'text-stylo-700' : 'text-encre')}>{quand(x.quand)}</p>
        <p className="text-[13px] text-encre-doux">{t(x.appareil)} · {t(x.lieu)} <span className="hidden chiffres sm:inline">· {t(x.ip)}</span></p>
        <p className="text-[12.5px] text-encre-pale">{t(x.raison)}</p>
      </div>
      <Pill tone={TONS[x.resultat]}>{t(RESULTATS[x.resultat])}</Pill>
    </li>
  );
}

/* ------------------------------ Fenêtres ------------------------------ */
function ChampMdp({ v, set, essai }: { v: string; set: (v: string) => void; essai: boolean }) {
  return (
    <label className="mt-4 block">
      <span className="field-label">{t('Mot de passe actuel')}</span>
      <input type="password" autoComplete="current-password" value={v} onChange={(e) => set(e.target.value)} className="field-input" />
      {essai && !mdpOk(v) && <span className="mt-1 block text-[12.5px] font-medium text-stylo-700">{t('Mot de passe obligatoire.')}</span>}
    </label>
  );
}

function ModalEmail({ actuel, onClose, onOk }: { actuel: string; onClose: () => void; onOk: (e: string) => void }) {
  const [e, setE] = useState('');
  const [mdp, setMdp] = useState('');
  const [essai, setEssai] = useState(false);
  const ok = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(e.trim()) && e.trim().toLowerCase() !== actuel;
  return (
    <Modal title={t('Changer l’adresse e-mail')} lead="Elle sert à vous connecter et à recevoir les alertes." onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>{t('Annuler')}</Button><Button onClick={() => { setEssai(true); if (ok && mdpOk(mdp)) onOk(e.trim().toLowerCase()); }}>{t('Envoyer le lien')}</Button></>}>
      <label className="block">
        <span className="field-label">{t('Nouvelle adresse')}</span>
        <input type="email" autoComplete="email" value={e} onChange={(x) => setE(x.target.value)} className="field-input" placeholder={t('nom@exemple.cm')} />
        {essai && !ok && <span className="mt-1 block text-[12.5px] font-medium text-stylo-700">{e.trim().toLowerCase() === actuel ? t('C’est déjà votre adresse.') : t('Adresse e-mail non valable.')}</span>}
      </label>
      <ChampMdp v={mdp} set={setMdp} essai={essai} />
      <p className="mt-4 rounded-xl bg-papier px-3.5 py-3 text-[13px] text-encre-doux">{t('Un lien valable 60 minutes part vers la nouvelle adresse. L’ancienne reçoit un e-mail d’information et reste active jusqu’au clic.')}</p>
    </Modal>
  );
}

const APPLICATIONS = ['Google Authenticator', 'Microsoft Authenticator', 'Authy', '2FAS'];
function ModalApplication({ actuelle, onClose, onOk }: { actuelle: string; onClose: () => void; onOk: (n: string) => void }) {
  const [app, setApp] = useState(APPLICATIONS.find((a) => a !== actuelle) ?? APPLICATIONS[0]);
  const [code, setCode] = useState('');
  const [mdp, setMdp] = useState('');
  const [essai, setEssai] = useState(false);
  const codeOk = /^\d{6}$/.test(code);
  // Faux QR code pour la démonstration (en production, il est créé par le serveur)
  const cases = Array.from({ length: 121 }, (_, i) => ((i * 7919) % 13) % 3 === 0 || [0, 1, 2, 11, 13, 22, 23, 24, 8, 9, 10, 19, 21, 30, 31, 32, 88, 89, 90, 99, 101, 110, 111, 112].includes(i));
  return (
    <Modal title={t('Changer d’application')} lead="Scannez le code avec la nouvelle application, puis tapez le code qu’elle affiche." onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>{t('Annuler')}</Button><Button onClick={() => { setEssai(true); if (codeOk && mdpOk(mdp)) onOk(app); }}>{t('Valider')}</Button></>}>
      <label className="block">
        <span className="field-label">{t('Application')}</span>
        <select value={app} onChange={(e) => setApp(e.target.value)} className="field-input">{APPLICATIONS.map((a) => <option key={a} value={a}>{t(a)}</option>)}</select>
      </label>
      <div className="mt-4 flex flex-col items-center gap-4 rounded-xl bg-papier p-4 sm:flex-row">
        <div className="grid size-[132px] shrink-0 grid-cols-11 gap-px rounded-lg bg-white p-2" aria-label={t('Code à scanner (démonstration)')} role="img">
          {cases.map((n, i) => <span key={i} className={n ? 'bg-encre' : 'bg-white'} />)}
        </div>
        <p className="text-[13px] text-encre-doux">{t('Impossible de scanner ? Tapez cette clé dans l’application :')}<br /><b className="font-mono text-[13px] tracking-wider text-encre">{t('JBSW Y3DP EHPK 3PXP')}</b></p>
      </div>
      <label className="mt-4 block">
        <span className="field-label">{t('Code à 6 chiffres')}</span>
        <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" autoComplete="one-time-code" className="field-input font-mono tracking-[0.3em]" placeholder="123456" />
        {essai && !codeOk && <span className="mt-1 block text-[12.5px] font-medium text-stylo-700">{t('Tapez les 6 chiffres affichés.')}</span>}
      </label>
      <ChampMdp v={mdp} set={setMdp} essai={essai} />
    </Modal>
  );
}

function ModalSms({ actuel, onClose, onOk }: { actuel: string; onClose: () => void; onOk: (tv: string) => void }) {
  const [tv, setT] = useState(actuel);
  const [mdp, setMdp] = useState('');
  const [essai, setEssai] = useState(false);
  const ok = /^\+?[\d\s]{9,17}$/.test(tv.trim());
  return (
    <Modal title={t('Numéro SMS de secours')} lead="Il reçoit un code si l’application n’est pas disponible." onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>{t('Annuler')}</Button><Button onClick={() => { setEssai(true); if (ok && mdpOk(mdp)) onOk(tv.trim()); }}>{t('Enregistrer')}</Button></>}>
      <label className="block">
        <span className="field-label">{t('Numéro de téléphone')}</span>
        <input value={tv} onChange={(e) => setT(e.target.value)} inputMode="tel" autoComplete="tel" className="field-input chiffres" />
        {essai && !ok && <span className="mt-1 block text-[12.5px] font-medium text-stylo-700">{t('Numéro incomplet.')}</span>}
      </label>
      <ChampMdp v={mdp} set={setMdp} essai={essai} />
    </Modal>
  );
}

function ModalCodes({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [mdp, setMdp] = useState('');
  const [essai, setEssai] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);
  if (!codes)
    return (
      <Modal title={t('Nouveaux codes de secours')} lead={`${CODES_TOTAL} nouveaux codes, utilisables une seule fois. Les anciens ne marcheront plus.`} onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>{t('Annuler')}</Button><Button onClick={() => { setEssai(true); if (mdpOk(mdp)) setCodes(nouveauxCodes()); }}>{t('Créer les codes')}</Button></>}>
        <ChampMdp v={mdp} set={setMdp} essai={essai} />
      </Modal>
    );
  const copier = () => {
    navigator.clipboard?.writeText(codes.join('\n')).then(() => toast(t('Codes copiés.')), () => toast(t('Copie impossible : notez les codes à la main.')));
  };
  return (
    <Modal title={t('Vos codes de secours')} lead="Ils ne seront plus jamais affichés. Imprimez-les ou notez-les maintenant." onClose={onClose} footer={<><Button variant="secondary" icon={Copy} onClick={copier}>{t('Copier')}</Button><Button variant="secondary" icon={Printer} onClick={() => window.print()}>{t('Imprimer')}</Button><Button onClick={onClose}>{t('J’ai rangé mes codes')}</Button></>}>
      <ol className="grid grid-cols-2 gap-2">
        {codes.map((x, i) => <li key={x + i} className="rounded-lg bg-papier px-3 py-2 text-center font-mono text-[15px] font-semibold tracking-wider">{t(x)}</li>)}
      </ol>
    </Modal>
  );
}
