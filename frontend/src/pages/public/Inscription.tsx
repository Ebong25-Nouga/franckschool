/**
 * Site public > Inscrire mon école (lot 8b, décision 100), mode serveur seulement.
 * L'école remplit le formulaire, choisit sa formule et paie sur Nelsius (compte de
 * Franck School). Le propriétaire reçoit l'argent, vérifie, puis valide (compte
 * ouvert, période payée à partir du jour de validation) ou rembourse.
 */
import { CheckCircle2, Clock, CreditCard, XCircle } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Button } from '@/components/kit';
import { ErreurApi, MODE_API } from '@/lib/api';
import { type Duree, type FormulaireInscription, type FormulePublique, formulesPubliques, inscrire, suivreInscription } from '@/lib/abonnementEnLigneServeur';
import { fcfa } from '@/lib/caisseServeur';
import { adresseSure } from '@/lib/paiementEnLigneServeur';
import { ChoixFormule, message, useSuivi } from '../direction/AbonnementEnLigne';
import { REGIONS, SOUS_SYSTEMES, TYPES } from '../plateforme/NouvelEtablissement';
import { Champ, Liste, Saisie } from '../secretariat/commun';
import { CadreAuth } from './CadreAuth';
import { t } from '@/lib/langue';

const VIDE: FormulaireInscription = {
  nom_ecole: '', type: 'secondaire_general', sous_systeme: 'francophone', ville: '', region: 'Centre',
  contact_prenom: '', contact_nom: '', contact_role: 'Fondateur', email: '', telephone: '', nombre_eleves: 0,
  plan_id: 0, duree_mois: 12, site_web: '',
};

export function Inscription() {
  const [formules, setFormules] = useState<FormulePublique[] | null>(null);
  const [f, setF] = useState<FormulaireInscription>(VIDE);
  const [champs, setChamps] = useState<Record<string, string[]>>({});
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const set = <K extends keyof FormulaireInscription>(k: K, v: FormulaireInscription[K]) => setF((x) => ({ ...x, [k]: v }));

  useEffect(() => {
    if (!MODE_API) return;
    formulesPubliques()
      .then((liste) => {
        setFormules(liste);
        setF((x) => ({ ...x, plan_id: liste[0]?.id ?? 0 }));
      })
      .catch((e: unknown) => setErreur(message(e, 'Les formules n’ont pas pu être chargées.')));
  }, []);

  const envoyer = async (ev: FormEvent) => {
    ev.preventDefault();
    if (envoi) return;
    setEnvoi(true);
    setErreur('');
    setChamps({});
    try {
      const { adresse } = await inscrire({ ...f, nombre_eleves: Number(f.nombre_eleves) });
      if (!adresseSure(adresse)) throw new Error('adresse');
      window.location.assign(adresse);
    } catch (e: unknown) {
      if (e instanceof ErreurApi && Object.keys(e.champs).length) setChamps(e.champs);
      setErreur(message(e, 'La page de paiement n’a pas pu s’ouvrir. Réessayez dans un instant.'));
      setEnvoi(false);
    }
  };

  const err = (k: keyof FormulaireInscription) => champs[k]?.[0];
  let corps;
  if (!MODE_API) corps = <p className="text-sm text-encre-doux">{t('L’inscription en ligne fonctionne avec le serveur de Franck School. Dans cette démonstration, utilisez « Demander une démonstration ».')}</p>;
  else if (!formules) corps = erreur ? <p role="alert" className="text-sm font-semibold text-stylo">{t(erreur)}</p> : <p role="status" className="text-sm text-encre-doux">{t('Chargement…')}</p>;
  else if (formules.length === 0) corps = <p role="status" className="text-sm text-encre-doux">{t('Aucune formule n’est en vente en ligne pour l’instant. Contactez Franck School.')}</p>;
  else
    corps = (
      <form onSubmit={envoyer} className="space-y-4" noValidate>
        <Champ label={t('Nom de l’école')} erreur={err('nom_ecole')}>
          <Saisie value={f.nom_ecole} onChange={(e) => set('nom_ecole', e.target.value)} required minLength={3} maxLength={150} autoComplete="organization" />
        </Champ>
        <div className="grid gap-4 sm:grid-cols-2">
          <Champ label={t('Type')} erreur={err('type')}>
            <Liste value={f.type} onChange={(e) => set('type', e.target.value)} options={TYPES.map(([value, label]) => ({ value, label }))} />
          </Champ>
          <Champ label={t('Sous-système')} erreur={err('sous_systeme')}>
            <Liste value={f.sous_systeme} onChange={(e) => set('sous_systeme', e.target.value)} options={SOUS_SYSTEMES.map(([value, label]) => ({ value, label }))} />
          </Champ>
          <Champ label={t('Ville')} erreur={err('ville')}>
            <Saisie value={f.ville} onChange={(e) => set('ville', e.target.value)} required maxLength={100} autoComplete="address-level2" />
          </Champ>
          <Champ label={t('Région')} erreur={err('region')}>
            <Liste value={f.region} onChange={(e) => set('region', e.target.value)} options={REGIONS} />
          </Champ>
          <Champ label={t('Prénom du responsable')} erreur={err('contact_prenom')}>
            <Saisie value={f.contact_prenom} onChange={(e) => set('contact_prenom', e.target.value)} required maxLength={100} autoComplete="given-name" />
          </Champ>
          <Champ label={t('Nom du responsable')} erreur={err('contact_nom')}>
            <Saisie value={f.contact_nom} onChange={(e) => set('contact_nom', e.target.value)} required maxLength={100} autoComplete="family-name" />
          </Champ>
          <Champ label={t('Fonction')} erreur={err('contact_role')}>
            <Saisie value={f.contact_role} onChange={(e) => set('contact_role', e.target.value)} required maxLength={60} />
          </Champ>
          <Champ label={t('Nombre d’élèves')} erreur={err('nombre_eleves')}>
            <Saisie type="number" inputMode="numeric" min={1} value={f.nombre_eleves || ''} onChange={(e) => set('nombre_eleves', Number(e.target.value))} required />
          </Champ>
          <Champ label={t('E-mail')} erreur={err('email')}>
            <Saisie type="email" value={f.email} onChange={(e) => set('email', e.target.value)} required maxLength={150} autoComplete="email" />
          </Champ>
          <Champ label={t('Téléphone (WhatsApp)')} erreur={err('telephone')}>
            <Saisie type="tel" inputMode="tel" value={f.telephone} onChange={(e) => set('telephone', e.target.value)} required maxLength={30} autoComplete="tel" placeholder={t('6XX XX XX XX')} />
          </Champ>
        </div>
        {/* Piège à robots : caché aux personnes, ignoré par les lecteurs d'écran. */}
        <div inert aria-hidden className="absolute -left-[9999px] size-px overflow-hidden opacity-0">
          <input type="text" name="site_web" tabIndex={-1} autoComplete="off" value={f.site_web} onChange={(e) => set('site_web', e.target.value)} />
        </div>
        <ChoixFormule formules={formules} planId={f.plan_id} duree={f.duree_mois} onPlan={(id) => set('plan_id', id)} onDuree={(d: Duree) => set('duree_mois', d)} />
        {(err('plan_id') || err('duree_mois')) && <p role="alert" className="text-sm font-semibold text-stylo">{err('plan_id') ?? err('duree_mois')}</p>}
        <p className="text-[13px] text-encre-doux">{t('Après le paiement, Franck School vérifie votre demande. Votre accès est ouvert à la validation : la période payée commence ce jour-là. Si la demande est refusée, l’argent vous est remboursé.')}</p>
        {erreur && <p role="alert" className="text-sm font-semibold text-stylo">{t(erreur)}</p>}
        <Button type="submit" icon={CreditCard} disabled={envoi} className="w-full">{envoi ? t('Ouverture du paiement…') : t('Payer et envoyer ma demande')}</Button>
      </form>
    );

  return (
    <CadreAuth titre={t('Inscrivez votre école en quelques minutes.')} texte={t('Remplissez le formulaire, payez par MTN Mobile Money ou Orange Money, et Franck School ouvre votre accès après vérification.')}>
      <h1 className="font-display text-[28px] font-bold tracking-[-0.03em]">{t('Inscrire mon école')}</h1>
      <p className="mb-6 mt-2 text-[15px] text-encre-doux">{t('Tous les champs sont obligatoires.')}</p>
      {corps}
    </CadreAuth>
  );
}

const REFERENCE = /^FS-INS-[0-9A-Z]{26}$/;

export function InscriptionRetour() {
  const [params] = useSearchParams();
  const reference = params.get('reference') ?? '';
  return <SuiviInscription key={reference} reference={reference} />;
}

function SuiviInscription({ reference }: { reference: string }) {
  const valide = REFERENCE.test(reference);
  const { etat, erreur, fini } = useSuivi(reference, valide, suivreInscription, (d) => d.statut === 'paiement_en_cours');

  let contenu;
  if (!MODE_API) contenu = <p className="text-sm text-encre-doux">{t('Cette page sert au vrai paiement, avec le serveur de Franck School.')}</p>;
  else if (!valide) contenu = <p role="alert" className="text-sm font-semibold text-stylo">{t('Ce lien de paiement est incomplet.')}</p>;
  else if (!etat) contenu = erreur ? <p role="alert" className="text-sm font-semibold text-stylo">{t(erreur)}</p> : <p role="status" className="text-sm text-encre-doux">{t('Lecture de l’état du paiement…')}</p>;
  else if (etat.statut === 'echoue')
    contenu = (
      <div role="alert">
        <p className="flex items-center gap-2 text-lg font-bold text-stylo"><XCircle className="size-6" aria-hidden /> {t('Paiement non abouti')}</p>
        <p className="mt-2 text-sm text-encre-doux">{t('Si de l’argent a quand même été pris, la demande sera enregistrée dès que Nelsius le confirme. Vous pouvez aussi refaire une demande.')}</p>
      </div>
    );
  else if (etat.statut === 'paiement_en_cours')
    contenu = (
      <div role="status">
        <p className="flex items-center gap-2 text-lg font-bold"><Clock className="size-6" aria-hidden /> {t('Paiement en cours…')}</p>
        <p className="mt-2 text-sm text-encre-doux">
          {fini ? t('Toujours pas de réponse. Revenez dans quelques minutes : la demande sera enregistrée dès que Nelsius confirme.') : t('Validez le paiement sur votre téléphone (code secret MTN ou Orange). Cette page se met à jour toute seule.')}
        </p>
      </div>
    );
  else if (etat.statut === 'a_rembourser' || etat.statut === 'rembourse')
    contenu = (
      <div role="status">
        <p className="flex items-center gap-2 text-lg font-bold"><XCircle className="size-6" aria-hidden /> {t('Demande non retenue')}</p>
        <p className="mt-2 text-sm text-encre-doux">
          {etat.statut === 'rembourse' ? t('Les {v1} vous ont été remboursés.', { v1: fcfa(etat.montant) }) : t('Les {v1} vont vous être remboursés.', { v1: fcfa(etat.montant) })} {t('Franck School vous contacte pour vous expliquer pourquoi.')}
        </p>
      </div>
    );
  else if (etat.statut === 'validee')
    contenu = (
      <div role="status">
        <p className="flex items-center gap-2 text-lg font-bold text-valide"><CheckCircle2 className="size-6" aria-hidden /> {t('Inscription validée')}</p>
        <p className="mt-2 text-sm text-encre-doux">{t('L’espace de «')} {t(etat.nom_ecole)} {t('» est ouvert. Franck School vous a envoyé le lien pour créer votre mot de passe (WhatsApp ou e-mail).')}</p>
      </div>
    );
  else
    contenu = (
      <div role="status">
        <p className="flex items-center gap-2 text-lg font-bold text-valide"><CheckCircle2 className="size-6" aria-hidden /> {t('Paiement reçu')}</p>
        <p className="mt-2 text-sm text-encre-doux">
          {fcfa(etat.montant)} {t('reçus pour «')} {t(etat.nom_ecole)} {t('». Franck School vérifie votre demande et vous envoie le lien pour créer votre mot de passe (WhatsApp ou e-mail). Gardez cette référence :')} <b className="break-all text-encre">{t(etat.reference)}</b>.
        </p>
      </div>
    );

  return (
    <CadreAuth titre={t('Merci pour votre confiance.')} texte={t('Votre demande d’inscription est suivie par Franck School.')}>
      <h1 className="mb-6 font-display text-[28px] font-bold tracking-[-0.03em]">{t('Votre inscription')}</h1>
      {contenu}
      {erreur && etat && <p role="alert" className="mt-3 text-[13px] font-semibold text-stylo">{t(erreur)}</p>}
      <Link to="/" className="mt-6 inline-flex min-h-10 items-center rounded-[10px] bg-brand-700 px-4 text-sm font-semibold text-white hover:bg-brand-800">{t('Retour à l’accueil')}</Link>
    </CadreAuth>
  );
}
