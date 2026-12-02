import clsx from 'clsx';
import { ArrowLeft, Check, CheckCircle2, Lock, Send } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, Panel, useToast } from '../../components/kit';
import { emailPris, inviterAdministrateur, libCanaux, DUREE_LIEN_HEURES, type Canal } from '../../lib/administrateurs';
import { lireTarifs } from '../../lib/formules';
import { maintenant } from '../../lib/horloge';
import { noterJournal } from '../../lib/journal';
import { ajouterEtablissement, listeEtablissements } from './Etablissements';

/*
 * Interface n° 3 du Super Administrateur : Création d'un établissement (cahier, section 4).
 * Pour une école qui n'est pas passée par une demande d'inscription.
 * Crée l'espace (isolé), démarre l'essai ou l'abonnement, invite l'administrateur :
 * il reçoit un lien d'activation et choisit lui-même son mot de passe (jamais vu par le Super Admin).
 */

const REGIONS = ['Adamaoua', 'Centre', 'Est', 'Extrême-Nord', 'Littoral', 'Nord', 'Nord-Ouest', 'Ouest', 'Sud', 'Sud-Ouest'];
const COULEURS = ['#7C3AED', '#0E7490', '#B45309', '#15803D', '#BE123C', '#1D4ED8'];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const fr = (n: number) => n.toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ');
const jour = (d: Date) => d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
const cle = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

interface Formulaire {
  nom: string; ville: string; region: string; adresse: string; telephone: string; email: string;
  formule: string; essai: boolean;
  adminNom: string; adminFonction: string; adminEmail: string; adminTelephone: string; canaux: Canal[];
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
          <h2 className="font-display text-lg font-bold tracking-[-0.01em]">{titre}</h2>
          <p className="mt-0.5 text-[13.5px] text-encre-doux">{texte}</p>
        </div>
      </div>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">{children}</div>
    </Panel>
  );
}

export default function NouvelEtablissement() {
  const toast = useToast();
  const navigate = useNavigate();
  const tarifs = lireTarifs();
  const formules = tarifs.formules.filter((f) => f.active);
  const dureeEssai = tarifs.regles.essai;
  const [f, setF] = useState<Formulaire>({
    nom: '', ville: '', region: 'Choisir', adresse: '', telephone: '', email: '',
    formule: formules[1]?.nom ?? formules[0]?.nom ?? '', essai: true,
    adminNom: '', adminFonction: '', adminEmail: '', adminTelephone: '', canaux: ['email', 'sms'],
  });
  const [essaye, setEssaye] = useState(false);
  const [cree, setCree] = useState<{ id: number; identifiant: string; nom: string; admin: string; email: string; canaux: Canal[]; fin: string } | null>(null);
  const racine = useRef<HTMLFormElement>(null);
  const set = <K extends Champ>(k: K, v: Formulaire[K]) => setF((x) => ({ ...x, [k]: v }));

  const tel = (t: string) => t.replace(/\D/g, '').length >= 9;
  const erreurs: Partial<Record<Champ, string>> = {
    nom: f.nom.trim().length < 3 ? 'Indiquez le nom de l’établissement.' : listeEtablissements().some((e) => cle(e.nom) === cle(f.nom)) ? 'Un établissement porte déjà ce nom.' : '',
    ville: !f.ville.trim() ? 'Indiquez la ville.' : '',
    region: f.region === 'Choisir' ? 'Choisissez la région.' : '',
    telephone: !tel(f.telephone) ? 'Numéro invalide.' : '',
    email: !EMAIL.test(f.email.trim()) ? 'Adresse e-mail invalide.' : '',
    adminNom: f.adminNom.trim().length < 3 ? 'Indiquez le nom complet.' : '',
    adminEmail: !EMAIL.test(f.adminEmail.trim()) ? 'Adresse e-mail invalide.' : emailPris(f.adminEmail) ? 'Cette adresse sert déjà à un autre administrateur.' : '',
    adminTelephone: !tel(f.adminTelephone) ? 'Numéro invalide.' : '',
    canaux: !f.canaux.length ? 'Choisissez au moins un moyen d’envoi.' : '',
  };
  const ok = (ks: Champ[]) => ks.every((k) => !erreurs[k]);
  const ecoleOk = ok(['nom', 'ville', 'region', 'telephone', 'email']);
  const adminOk = ok(['adminNom', 'adminEmail', 'adminTelephone', 'canaux']);

  const formule = formules.find((x) => x.nom === f.formule);
  const fin = maintenant();
  if (f.essai) fin.setDate(fin.getDate() + dureeEssai);
  else fin.setMonth(fin.getMonth() + 1);
  const prochainId = `ETB-${String(Math.max(0, ...listeEtablissements().map((e) => e.id)) + 1).padStart(4, '0')}`;

  const err = (k: Champ) => (essaye && erreurs[k] ? <p id={`err-${k}`} className="mt-1 text-[12.5px] font-semibold text-stylo-700" role="alert">{erreurs[k]}</p> : null);
  const champ = (k: Champ, label: string, opts: { type?: string; aide?: string; plein?: boolean; placeholder?: string; auto?: string } = {}) => (
    <label className={clsx('block min-w-0', opts.plein && 'sm:col-span-2')}>
      <span className="field-label">{label}</span>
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
      {err(k) ?? (opts.aide && <p className="mt-1 text-[12.5px] text-encre-doux">{opts.aide}</p>)}
    </label>
  );

  const creer = () => {
    setEssaye(true);
    const premier = (Object.keys(erreurs) as Champ[]).find((k) => erreurs[k]);
    if (premier) {
      requestAnimationFrame(() => racine.current?.querySelector<HTMLElement>(`[name="${premier}"]`)?.focus());
      toast('Il manque des informations : voyez les champs en rouge.');
      return;
    }
    const auj = maintenant();
    const horo = `${jour(auj)} ${auj.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
    const etab = ajouterEtablissement({
      nom: f.nom.trim(), ville: f.ville.trim(), region: f.region, adresse: f.adresse.trim() || '—', telephone: f.telephone.trim(), email: f.email.trim().toLowerCase(),
      responsable: f.adminNom.trim(), inscription: auj.toISOString(), formule: f.formule, statut: f.essai ? 'essai' : 'actif', echeance: fin.toISOString(),
      eleves: 0, utilisateurs: 1, connexions7j: 0, recouvrement: 0, couleur: COULEURS[listeEtablissements().length % COULEURS.length],
      evenements: [
        { quand: horo, texte: `Administrateur invité · ${f.adminNom.trim()} · lien envoyé par ${libCanaux(f.canaux)}` },
        { quand: horo, texte: `Espace créé · formule ${f.formule}${f.essai ? ` · essai de ${dureeEssai} jours` : ''} · création directe` },
      ],
    });
    const admin = inviterAdministrateur({ ecoleId: etab.id, nom: f.adminNom, fonction: f.adminFonction, email: f.adminEmail, telephone: f.adminTelephone, canaux: f.canaux });
    noterJournal({ ecole: f.nom.trim(), categorie: 'etablissement', action: 'Établissement créé', detail: `${etab.identifiant} · formule ${f.formule}${f.essai ? ` · essai de ${dureeEssai} jours` : ' · 1 mois'} · création directe` });
    noterJournal({ ecole: f.nom.trim(), categorie: 'utilisateur', action: 'Administrateur invité', detail: `${admin.nom} · ${admin.email} · lien envoyé par ${libCanaux(f.canaux)}` });
    setCree({ id: etab.id, identifiant: etab.identifiant, nom: f.nom.trim(), admin: admin.nom, email: admin.email, canaux: f.canaux, fin: jour(fin) });
    window.scrollTo({ top: 0 });
  };

  if (cree) {
    return (
      <div className="mx-auto max-w-2xl">
        <Panel className="p-6 text-center sm:p-10">
          <CheckCircle2 className="mx-auto size-14 text-valide" aria-hidden />
          <h1 className="mt-4 font-display text-2xl font-bold tracking-[-0.02em] sm:text-3xl">{cree.nom} est créé</h1>
          <p className="mt-2 font-mono text-sm text-encre-doux">{cree.identifiant}</p>
          <ul className="mx-auto mt-6 grid max-w-md gap-2.5 text-left text-[14.5px]">
            <li className="flex gap-2.5"><Check className="mt-0.5 size-4 shrink-0 text-valide" aria-hidden />Espace isolé et prêt, {f.essai ? `en essai jusqu’au ${cree.fin}` : `abonnement jusqu’au ${cree.fin}`}.</li>
            <li className="flex gap-2.5"><Check className="mt-0.5 size-4 shrink-0 text-valide" aria-hidden />Lien d’activation envoyé à {cree.admin} ({cree.email}) par {libCanaux(cree.canaux)}, valable {DUREE_LIEN_HEURES} heures.</li>
            <li className="flex gap-2.5"><Check className="mt-0.5 size-4 shrink-0 text-valide" aria-hidden />Création notée au journal d’activités.</li>
          </ul>
          <p className="mx-auto mt-5 max-w-md rounded-xl bg-brand-50 px-4 py-3 text-[13px] font-medium text-brand-700">Si le lien expire avant l’activation, renvoyez-le depuis « Administrateurs d’écoles ».</p>
          <div className="mt-7 flex flex-col justify-center gap-2 sm:flex-row">
            <Button onClick={() => navigate(`/plateforme/etablissements?fiche=${cree.id}`)}>Voir la fiche de l’école</Button>
            <Button variant="secondary" onClick={() => navigate(`/plateforme/administrateurs?q=${encodeURIComponent(cree.nom)}`)}>Voir l’administrateur</Button>
          </div>
        </Panel>
      </div>
    );
  }

  const recap = (
    <Panel className="p-5 sm:p-6">
      <h2 className="font-display text-lg font-bold">Ce qui va se passer</h2>
      <ol className="mt-3 grid list-decimal gap-1.5 pl-5 text-[13.5px] leading-relaxed marker:font-semibold marker:text-encre-pale">
        <li>L’espace <b>{prochainId}</b> est créé, vide et isolé des autres écoles.</li>
        <li>{f.essai ? <>L’abonnement démarre : <b>essai de {dureeEssai} jours</b>, fin le <b>{jour(fin)}</b>.</> : <>Abonnement <b>{f.formule}</b> d’un mois, jusqu’au <b>{jour(fin)}</b>{formule?.mensuel ? <> : <b>{fr(formule.mensuel)} FCFA</b> à encaisser</> : <> (prix sur devis)</>}.</>}</li>
        <li>Le compte de <b>{f.adminNom.trim() || 'l’administrateur'}</b> est créé « en attente d’activation ».</li>
        <li>Un <b>lien d’activation</b> part par {f.canaux.length ? libCanaux(f.canaux) : '…'}, valable <b>{DUREE_LIEN_HEURES} heures</b>. L’administrateur choisit lui-même son mot de passe.</li>
        <li>La création est notée au journal d’activités.</li>
      </ol>
      <p className="mt-4 flex gap-2 rounded-xl bg-brand-50 px-3.5 py-3 text-[12.5px] font-semibold text-brand-700">
        <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />Vous ne créez ni ne voyez aucun mot de passe. Personne ne le connaît à part l’administrateur.
      </p>
      <div className="mt-5 grid gap-2">
        <Button type="submit" icon={Send}>Créer et envoyer le lien</Button>
        <Button type="button" variant="secondary" onClick={() => navigate('/plateforme/etablissements')}>Annuler</Button>
      </div>
    </Panel>
  );

  return (
    <form ref={racine} noValidate onSubmit={(e) => { e.preventDefault(); creer(); }}>
      <Link to="/plateforme/etablissements" className="inline-flex min-h-9 items-center gap-1.5 text-sm font-semibold text-brand-700 hover:underline"><ArrowLeft className="size-4" aria-hidden />Établissements</Link>
      <h1 className="mt-1 font-display text-[28px] font-bold leading-tight tracking-[-0.03em] sm:text-[34px]">Nouvel établissement</h1>
      <p className="mt-2 max-w-3xl text-[15px] text-encre-doux">Pour une école qui n’est pas passée par une demande d’inscription (contrat signé sur place, par exemple).</p>

      <div className="mt-6 grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_370px]">
        <div className="grid min-w-0 gap-4">
          <Etape n={1} titre="L’école" texte="Identité et coordonnées. Le nom doit être unique sur la plateforme." fait={ecoleOk}>
            {champ('nom', 'Nom de l’établissement', { plein: true, placeholder: 'Collège Privé …' })}
            {champ('ville', 'Ville')}
            <label className="block min-w-0">
              <span className="field-label">Région</span>
              <select name="region" value={f.region} onChange={(e) => set('region', e.target.value)} className="field-input" aria-invalid={essaye && !!erreurs.region}>
                <option>Choisir</option>
                {REGIONS.map((r) => <option key={r}>{r}</option>)}
              </select>
              {err('region')}
            </label>
            {champ('adresse', 'Adresse (facultatif)', { plein: true, placeholder: 'Quartier, repère' })}
            {champ('telephone', 'Téléphone de l’école', { type: 'tel', placeholder: '+237 6 …' })}
            {champ('email', 'E-mail de l’école', { type: 'email' })}
          </Etape>

          <Etape n={2} titre="Formule et abonnement" texte="Comme pour une demande acceptée : un essai gratuit ou un abonnement payant." fait={true}>
            <label className="block min-w-0 sm:col-span-2">
              <span className="field-label">Formule</span>
              <select value={f.formule} onChange={(e) => set('formule', e.target.value)} className="field-input">
                {formules.map((x) => <option key={x.id}>{x.nom}</option>)}
              </select>
              {formule && <p className="mt-1 text-[12.5px] text-encre-doux">{formule.mensuel ? `${fr(formule.mensuel)} FCFA / mois` : 'Sur devis'} · {formule.max ? `jusqu’à ${fr(formule.max)} élèves` : 'sans limite d’élèves'}</p>}
            </label>
            <fieldset className="grid gap-3 sm:col-span-2 sm:grid-cols-2">
              <legend className="sr-only">Début</legend>
              {[
                { v: true, t: `Essai gratuit de ${dureeEssai} jours`, d: 'Puis conversion depuis « Abonnements »' },
                { v: false, t: 'Abonnement payant', d: 'Un mois, renouvelable dans « Abonnements »' },
              ].map((o) => (
                <label key={o.t} className={clsx('flex cursor-pointer gap-3 rounded-xl px-4 py-3.5 transition-shadow', f.essai === o.v ? 'bg-brand-50/60 ring-2 ring-brand-700' : 'ring-1 ring-papier-ligne hover:ring-brand-300')}>
                  <input type="radio" name="debut" checked={f.essai === o.v} onChange={() => set('essai', o.v)} className="mt-1 size-4 accent-brand-700" />
                  <span><span className="block font-semibold">{o.t}</span><span className="block text-[12.5px] text-encre-doux">{o.d}</span></span>
                </label>
              ))}
            </fieldset>
          </Etape>

          <Etape n={3} titre="Administrateur de l’école" texte="La personne qui gérera l’école : secrétaires, enseignants, classes, frais." fait={adminOk}>
            {champ('adminNom', 'Nom complet', { placeholder: 'Mme …' })}
            {champ('adminFonction', 'Fonction (facultatif)', { placeholder: 'Directrice', aide: 'Affichée dans sa fiche, sans effet sur les droits.' })}
            {champ('adminEmail', 'E-mail', { type: 'email', aide: 'Sert d’identifiant de connexion.' })}
            {champ('adminTelephone', 'Téléphone', { type: 'tel', placeholder: '+237 6 …', aide: 'Pour le SMS et la double authentification.' })}
            <fieldset className="sm:col-span-2">
              <legend className="field-label">Envoyer le lien d’activation par</legend>
              <div className="flex flex-wrap gap-5">
                {(['email', 'sms'] as Canal[]).map((c) => (
                  <label key={c} className="inline-flex min-h-11 cursor-pointer items-center gap-2 font-medium">
                    <input type="checkbox" name="canaux" checked={f.canaux.includes(c)} onChange={() => set('canaux', f.canaux.includes(c) ? f.canaux.filter((x) => x !== c) : [...f.canaux, c])} className="size-5 accent-brand-700" />
                    {c === 'email' ? 'E-mail' : 'SMS'}
                  </label>
                ))}
              </div>
              {err('canaux')}
            </fieldset>
          </Etape>
        </div>
        <div className="lg:sticky lg:top-24">{recap}</div>
      </div>
    </form>
  );
}
