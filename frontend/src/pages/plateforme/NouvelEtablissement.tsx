import { localeDates } from '../../lib/langue';
import clsx from 'clsx';
import { ArrowLeft, Check, CheckCircle2, Lock, Send } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, Panel, useToast } from '../../components/kit';
import { emailPris, inviterAdministrateur, DUREE_LIEN_HEURES } from '../../lib/administrateurs';
import { ErreurApi, MODE_API } from '../../lib/api';
import { ouvrirEcole } from '../../lib/etablissementsServeur';
import { lireTarifs, type Tarifs } from '../../lib/formules';
import { chargerTarifs } from '../../lib/formulesServeur';
import { maintenant } from '../../lib/horloge';
import { noterJournal } from '../../lib/journal';
import { ajouterEtablissement, listeEtablissements } from './Etablissements';
import { EnvoiLien, lienDemo } from './EnvoiLien';
import { t } from '@/lib/langue';

/*
 * Interface n° 3 du Super Administrateur : Création d'un établissement (cahier, section 4).
 * Pour une école qui n'est pas passée par une demande d'inscription.
 * Crée l'espace (isolé), démarre l'essai gratuit, invite l'administrateur (décision 091) :
 * son compte est « en attente », un lien d'activation de 72 h est créé et envoyé par WhatsApp ;
 * il choisit lui-même son mot de passe (jamais vu par le Super Admin). Son e-mail est gardé pour le lot 9.
 * Mode serveur : POST /plateforme/etablissements (tout en une seule transaction).
 */

export const TYPES = [
  ['maternelle', 'Maternelle'], ['primaire', 'Primaire'], ['secondaire_general', 'Secondaire général'],
  ['secondaire_technique', 'Secondaire technique'], ['complexe', 'Complexe scolaire (plusieurs cycles)'],
] as const;
export const SOUS_SYSTEMES = [['francophone', 'Francophone'], ['anglophone', 'Anglophone'], ['bilingue', 'Bilingue']] as const;
export const REGIONS = ['Adamaoua', 'Centre', 'Est', 'Extrême-Nord', 'Littoral', 'Nord', 'Nord-Ouest', 'Ouest', 'Sud', 'Sud-Ouest'];
const COULEURS = ['#7C3AED', '#0E7490', '#B45309', '#15803D', '#BE123C', '#1D4ED8'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const fr = (n: number) => n.toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ');
const jour = (d: Date) => d.toLocaleDateString(localeDates(), { day: '2-digit', month: '2-digit', year: 'numeric' });
const cle = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

interface Formulaire {
  nom: string; ville: string; region: string; adresse: string; telephone: string; email: string;
  type: string; sousSysteme: string; formule: string;
  adminPrenom: string; adminNom: string; adminEmail: string; adminTelephone: string;
}
type Champ = keyof Formulaire;

function Etape({ n, titre, texte, fait, children }: { n: number; titre: string; texte: string; fait: boolean; children: ReactNode }) {
  return (
    <Panel className="p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <span className={clsx('grid size-8 shrink-0 place-items-center rounded-full text-sm font-bold', fait ? 'bg-valide-50 text-valide-700' : 'bg-brand-700 text-white')} aria-hidden>
          {fait ? <Check className="size-4" strokeWidth={3} /> : n}
        </span>
        <div className="min-w-0">
          <h2 className="font-display text-lg font-bold tracking-[-0.01em]">{t(titre)}</h2>
          <p className="mt-0.5 text-[13.5px] text-encre-doux">{t(texte)}</p>
        </div>
      </div>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">{children}</div>
    </Panel>
  );
}

export default function NouvelEtablissement() {
  const toast = useToast();
  const navigate = useNavigate();
  const [tarifs, setTarifs] = useState<Tarifs>(lireTarifs);
  const formules = tarifs.formules.filter((f) => f.active);
  const dureeEssai = tarifs.regles.essai;
  const [f, setF] = useState<Formulaire>({
    nom: '', ville: '', region: 'Choisir', adresse: '', telephone: '', email: '',
    type: 'secondaire_general', sousSysteme: 'francophone', formule: formules[1]?.nom ?? formules[0]?.nom ?? '',
    adminPrenom: '', adminNom: '', adminEmail: '', adminTelephone: '',
  });
  const [essaye, setEssaye] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [cree, setCree] = useState<{ id: number; identifiant: string; nom: string; prenom: string; admin: string; email: string; telephone: string; lien: string; fin: string } | null>(null);

  // Mode serveur : les formules en vente viennent du serveur (il faut leur numéro pour plan_id).
  useEffect(() => {
    if (!MODE_API) return;
    chargerTarifs()
      .then((tv) => {
        setTarifs(tv);
        setF((x) => (tv.formules.some((y) => y.active && y.nom === x.formule) ? x : { ...x, formule: tv.formules.find((y) => y.active)?.nom ?? '' }));
      })
      .catch(() => toast(t('Formules indisponibles : rechargez la page.')));
  }, [toast]);
  const racine = useRef<HTMLFormElement>(null);
  const set = <K extends Champ>(k: K, v: Formulaire[K]) => setF((x) => ({ ...x, [k]: v }));

  const tel = (tv: string) => tv.replace(/\D/g, '').length >= 9;
  const erreurs: Partial<Record<Champ, string>> = {
    nom: f.nom.trim().length < 3 ? 'Indiquez le nom de l’établissement.' : !MODE_API && listeEtablissements().some((e) => cle(e.nom) === cle(f.nom)) ? 'Un établissement porte déjà ce nom.' : '',
    ville: !f.ville.trim() ? 'Indiquez la ville.' : '',
    region: f.region === 'Choisir' ? 'Choisissez la région.' : '',
    telephone: !tel(f.telephone) ? 'Numéro invalide.' : '',
    email: !EMAIL.test(f.email.trim()) ? 'Adresse e-mail invalide.' : '',
    formule: !formules.some((x) => x.nom === f.formule) ? 'Choisissez une formule.' : '',
    adminPrenom: !f.adminPrenom.trim() ? 'Indiquez le prénom.' : '',
    adminNom: !f.adminNom.trim() ? 'Indiquez le nom.' : '',
    adminEmail: !EMAIL.test(f.adminEmail.trim()) ? 'Adresse e-mail invalide.' : !MODE_API && emailPris(f.adminEmail) ? 'Cette adresse sert déjà à un autre administrateur.' : '',
    adminTelephone: !tel(f.adminTelephone) ? 'Numéro invalide.' : '',
  };
  const ok = (ks: Champ[]) => ks.every((k) => !erreurs[k]);
  const ecoleOk = ok(['nom', 'ville', 'region', 'telephone', 'email']);
  const adminOk = ok(['adminPrenom', 'adminNom', 'adminEmail', 'adminTelephone']);

  const formule = formules.find((x) => x.nom === f.formule);
  // Essai seulement (décision 091) : le dernier jour d'essai est le jour de création + (durée − 1).
  const fin = maintenant();
  fin.setDate(fin.getDate() + dureeEssai - 1);
  const prochainId = `ETB-${String(Math.max(0, ...listeEtablissements().map((e) => e.id)) + 1).padStart(4, '0')}`;

  const err = (k: Champ) => (essaye && erreurs[k] ? <p id={`err-${k}`} className="mt-1 text-[12.5px] font-semibold text-stylo-700" role="alert">{t(erreurs[k])}</p> : null);
  const champ = (k: Champ, label: string, opts: { type?: string; aide?: string; plein?: boolean; placeholder?: string; auto?: string } = {}) => (
    <label className={clsx('block min-w-0', opts.plein && 'sm:col-span-2')}>
      <span className="field-label">{t(label)}</span>
      <input
        name={k}
        type={opts.type ?? 'text'}
        value={f[k] as string}
        onChange={(e) => set(k, e.target.value as never)}
        placeholder={opts.placeholder}
        autoComplete={opts.auto ?? 'off'}
        aria-invalid={essaye && !!erreurs[k]}
        aria-describedby={essaye && erreurs[k] ? `err-${k}` : undefined}
        className="field-input"
      />
      {err(k) ?? (opts.aide && <p className="mt-1 text-[12.5px] text-encre-doux">{t(opts.aide)}</p>)}
    </label>
  );

  const creer = async () => {
    setEssaye(true);
    const premier = (Object.keys(erreurs) as Champ[]).find((k) => erreurs[k]);
    if (premier) {
      requestAnimationFrame(() => racine.current?.querySelector<HTMLElement>(`[name="${premier}"]`)?.focus());
      toast(t('Il manque des informations : voyez les champs en rouge.'));
      return;
    }
    const adminComplet = `${f.adminPrenom.trim()} ${f.adminNom.trim()}`;
    if (MODE_API) {
      const plan = formules.find((x) => x.nom === f.formule)?.serveurId;
      if (!plan) return toast(t('Formule inconnue du serveur : rechargez la page.'));
      setEnvoi(true);
      try {
        const r = await ouvrirEcole({
          nom: f.nom.trim(), type: f.type, sous_systeme: f.sousSysteme, ville: f.ville.trim(), region: f.region, adresse: f.adresse.trim(),
          telephone: f.telephone.trim(), email: f.email.trim().toLowerCase(), plan_id: plan,
          admin_prenom: f.adminPrenom.trim(), admin_nom: f.adminNom.trim(), admin_email: f.adminEmail.trim(), admin_telephone: f.adminTelephone.trim(),
        });
        setCree({ id: r.ecole.id, identifiant: r.ecole.identifiant, nom: r.ecole.nom, prenom: f.adminPrenom.trim(), admin: adminComplet, email: f.adminEmail.trim().toLowerCase(), telephone: f.adminTelephone.trim(), lien: r.lien, fin: jour(new Date(r.ecole.echeance)) });
        window.scrollTo({ top: 0 });
      } catch (e) {
        toast(e instanceof ErreurApi ? t(e.premier) : t('L’école n’a pas été créée. Réessayez.'));
      } finally {
        setEnvoi(false);
      }
      return;
    }
    const auj = maintenant();
    const horo = `${jour(auj)} ${auj.toLocaleTimeString(localeDates(), { hour: '2-digit', minute: '2-digit' })}`;
    const etab = ajouterEtablissement({
      nom: f.nom.trim(), ville: f.ville.trim(), region: f.region, adresse: f.adresse.trim() || '—', telephone: f.telephone.trim(), email: f.email.trim().toLowerCase(),
      responsable: adminComplet, inscription: auj.toISOString(), formule: f.formule, statut: 'essai', echeance: fin.toISOString(),
      eleves: 0, utilisateurs: 1, connexions7j: 0, recouvrement: 0, couleur: COULEURS[listeEtablissements().length % COULEURS.length],
      evenements: [
        { quand: horo, texte: `Administrateur invité · ${adminComplet} · lien d’activation à envoyer par WhatsApp` },
        { quand: horo, texte: `Espace créé · formule ${f.formule} · essai de ${dureeEssai} jours · création directe` },
      ],
    });
    const admin = inviterAdministrateur({ ecoleId: etab.id, nom: adminComplet, fonction: '', email: f.adminEmail, telephone: f.adminTelephone, canaux: ['whatsapp'] });
    noterJournal({ ecole: f.nom.trim(), categorie: 'etablissement', action: 'Établissement créé', detail: `${etab.identifiant} · formule ${f.formule} · essai de ${dureeEssai} jours · création directe` });
    noterJournal({ ecole: f.nom.trim(), categorie: 'utilisateur', action: 'Administrateur invité', detail: `${admin.nom} · ${admin.email} · lien d’activation par WhatsApp` });
    setCree({ id: etab.id, identifiant: etab.identifiant, nom: f.nom.trim(), prenom: f.adminPrenom.trim(), admin: admin.nom, email: admin.email, telephone: admin.telephone, lien: lienDemo(), fin: jour(fin) });
    window.scrollTo({ top: 0 });
  };

  if (cree) {
    return (
      <div className="mx-auto max-w-2xl">
        <Panel className="p-6 text-center sm:p-10">
          <CheckCircle2 className="mx-auto size-14 text-valide" aria-hidden />
          <h1 className="mt-4 font-display text-2xl font-bold tracking-[-0.02em] sm:text-3xl">{t(cree.nom)} {t('est créé')}</h1>
          <p className="mt-2 font-mono text-sm text-encre-doux">{t(cree.identifiant)}</p>
          <ul className="mx-auto mt-6 grid max-w-md gap-2.5 text-left text-[14.5px]">
            <li className="flex gap-2.5"><Check className="mt-0.5 size-4 shrink-0 text-valide" aria-hidden />{t('Espace isolé et prêt, en essai gratuit jusqu’au')} {t(cree.fin)} {t('inclus.')}</li>
            <li className="flex gap-2.5"><Check className="mt-0.5 size-4 shrink-0 text-valide" aria-hidden />{t('Compte de')} {t(cree.admin)} ({t(cree.email)}{t(') créé « en attente d’activation ».')}</li>
            <li className="flex gap-2.5"><Check className="mt-0.5 size-4 shrink-0 text-valide" aria-hidden />{t('Création notée au journal d’activités.')}</li>
          </ul>
          <div className="mx-auto mt-6 max-w-lg"><EnvoiLien lien={cree.lien} prenom={cree.prenom} ecole={cree.nom} telephone={cree.telephone} /></div>
          <p className="mx-auto mt-4 max-w-md rounded-xl bg-brand-50 px-4 py-3 text-[13px] font-medium text-brand-700">{t('Si le lien expire avant l’activation, créez-en un nouveau depuis « Administrateurs d’écoles ».')}</p>
          <div className="mt-7 flex flex-col justify-center gap-2 sm:flex-row">
            <Button onClick={() => navigate(`/plateforme/etablissements?fiche=${cree.id}`)}>{t('Voir la fiche de l’école')}</Button>
            <Button variant="secondary" onClick={() => navigate(`/plateforme/administrateurs?q=${encodeURIComponent(cree.nom)}`)}>{t('Voir l’administrateur')}</Button>
          </div>
        </Panel>
      </div>
    );
  }

  const recap = (
    <Panel className="p-5 sm:p-6">
      <h2 className="font-display text-lg font-bold">{t('Ce qui va se passer')}</h2>
      <ol className="mt-3 grid list-decimal gap-1.5 pl-5 text-[13.5px] leading-relaxed marker:font-semibold marker:text-encre-pale">
        <li>{t('L’espace')} <b>{t(prochainId)}</b> {t('est créé, vide et isolé des autres écoles.')}</li>
        <li>{t('L’')}<b>{t('essai gratuit de')} {dureeEssai} {t('jours')}</b> {t('démarre (formule')} {t(f.formule)}{t('), jusqu’au')} <b>{jour(fin)}</b> {t('inclus. Une seule fois par école.')}</li>
        <li>{t('Le compte de')} <b>{`${f.adminPrenom} ${f.adminNom}`.trim() || t('l’administrateur')}</b> {t('est créé « en attente d’activation ».')}</li>
        <li>{t('Un')} <b>{t('lien d’activation')}</b> {t('valable')} <b>{DUREE_LIEN_HEURES} {t('heures')}</b> {t('s’affiche : vous l’envoyez par')} <b>{t('WhatsApp')}</b> {t('en un clic. L’administrateur choisit lui-même son mot de passe.')}</li>
        <li>{t('La création est notée au journal d’activités.')}</li>
      </ol>
      <p className="mt-4 flex gap-2 rounded-xl bg-brand-50 px-3.5 py-3 text-[12.5px] font-semibold text-brand-700">
        <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />{t('Vous ne créez ni ne voyez aucun mot de passe. Personne ne le connaît à part l’administrateur.')}
      </p>
      <div className="mt-5 grid gap-2">
        <Button type="submit" icon={Send} disabled={envoi}>{envoi ? t('Création…') : t('Créer l’école et le lien')}</Button>
        <Button type="button" variant="secondary" onClick={() => navigate('/plateforme/etablissements')}>{t('Annuler')}</Button>
      </div>
    </Panel>
  );

  return (
    <form ref={racine} noValidate onSubmit={(e) => { e.preventDefault(); void creer(); }}>
      <Link to="/plateforme/etablissements" className="inline-flex min-h-9 items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline"><ArrowLeft className="size-4" aria-hidden />{t('Établissements')}</Link>
      <h1 className="mt-1 font-display text-[28px] font-bold leading-tight tracking-[-0.03em] sm:text-[34px]">{t('Nouvel établissement')}</h1>
      <p className="mt-2 max-w-3xl text-[15px] text-encre-doux">{t('Pour une école qui n’est pas passée par une demande d’inscription (contrat signé sur place, par exemple).')}</p>

      <div className="mt-6 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_370px]">
        <div className="grid min-w-0 gap-4">
          <Etape n={1} titre={t('L’école')} texte={t('Identité et coordonnées. Le nom doit être unique sur la plateforme.')} fait={ecoleOk}>
            {champ('nom', 'Nom de l’établissement', { plein: true, placeholder: 'Collège Privé …' })}
            <label className="block min-w-0">
              <span className="field-label">{t('Type d’école')}</span>
              <select name="type" value={f.type} onChange={(e) => set('type', e.target.value)} className="field-input">
                {TYPES.map(([v, tv]) => <option key={v} value={v}>{t(tv)}</option>)}
              </select>
            </label>
            <label className="block min-w-0">
              <span className="field-label">{t('Sous-système')}</span>
              <select name="sousSysteme" value={f.sousSysteme} onChange={(e) => set('sousSysteme', e.target.value)} className="field-input">
                {SOUS_SYSTEMES.map(([v, tv]) => <option key={v} value={v}>{t(tv)}</option>)}
              </select>
            </label>
            {champ('ville', 'Ville')}
            <label className="block min-w-0">
              <span className="field-label">{t('Région')}</span>
              <select name="region" value={f.region} onChange={(e) => set('region', e.target.value)} className="field-input" aria-invalid={essaye && !!erreurs.region}>
                <option value={'Choisir'}>{t('Choisir')}</option>
                {REGIONS.map((r) => <option key={r} value={r}>{t(r)}</option>)}
              </select>
              {err('region')}
            </label>
            {champ('adresse', 'Adresse (facultatif)', { plein: true, placeholder: 'Quartier, repère' })}
            {champ('telephone', 'Téléphone de l’école', { type: 'tel', placeholder: '+237 6 …' })}
            {champ('email', 'E-mail de l’école', { type: 'email' })}
          </Etape>

          <Etape n={2} titre={t('Formule et essai gratuit')} texte={t('L’école commence par un essai gratuit de {dureeEssai} jours. Le paiement viendra ensuite (lot 8).', { dureeEssai })} fait={ok(['formule'])}>
            <label className="block min-w-0 sm:col-span-2">
              <span className="field-label">{t('Formule')}</span>
              <select name="formule" value={f.formule} onChange={(e) => set('formule', e.target.value)} className="field-input">
                {formules.map((x) => <option key={x.id} value={x.nom}>{t(x.nom)}</option>)}
              </select>
              {formule && <p className="mt-1 text-[12.5px] text-encre-doux">{formule.mensuel ? t('{v1} FCFA / mois', { v1: fr(formule.mensuel) }) : t('Sur devis')} · {formule.max ? t('jusqu’à {v1} élèves', { v1: fr(formule.max) }) : t('sans limite d’élèves')}</p>}
            </label>
          </Etape>

          <Etape n={3} titre={t('Administrateur de l’école')} texte={t('La personne qui gérera l’école : secrétaires, enseignants, classes, frais.')} fait={adminOk}>
            {champ('adminPrenom', 'Prénom')}
            {champ('adminNom', 'Nom')}
            {champ('adminEmail', 'E-mail', { type: 'email', aide: 'Sert d’identifiant de connexion. Gardé pour les e-mails (plus tard).' })}
            {champ('adminTelephone', 'Téléphone WhatsApp', { type: 'tel', placeholder: '+237 6 …', aide: 'Le lien d’activation part sur ce numéro WhatsApp.' })}
          </Etape>
        </div>
        <div className="lg:sticky lg:top-24">{recap}</div>
      </div>
    </form>
  );
}
