import { localeDates } from '../../lib/langue';
/**
 * Direction > Abonnement (lot 8b, décision 100), mode serveur seulement.
 * L'école choisit une formule et une durée, voit le prix calculé par le serveur,
 * paie sur Nelsius (compte de Franck School). Au retour, la page attend la
 * confirmation : l'abonnement est prolongé tout de suite, sans attendre le propriétaire.
 */
import { CheckCircle2, Clock, CreditCard, XCircle } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Bloc, Titre } from '@/components/espace';
import { Button } from '@/components/kit';
import { ErreurApi, MODE_API } from '@/lib/api';
import { demarrerRenouvellement, type Duree, DUREES, type PrixParDuree, renouvellement, type RenouvellementEnLigne, suivreRenouvellement, type SuiviRenouvellement } from '@/lib/abonnementEnLigneServeur';
import { fcfa } from '@/lib/caisseServeur';
import { adresseSure } from '@/lib/paiementEnLigneServeur';
import { cn } from '@/lib/utils';
import { t } from '@/lib/langue';

export const message = (e: unknown, defaut: string) => (e instanceof ErreurApi ? e.premier : defaut);
const dateLongue = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString(localeDates(), { day: 'numeric', month: 'long', year: 'numeric' });
export const libelleDuree = (m: number) => `${m} mois`;

/** Choix de la formule et de la durée, partagé avec le formulaire d'inscription public. */
export function ChoixFormule({
  formules, planId, duree, onPlan, onDuree,
}: {
  formules: { id: number; nom: string; prix: PrixParDuree }[];
  planId: number | null;
  duree: Duree;
  onPlan: (id: number) => void;
  onDuree: (d: Duree) => void;
}) {
  const choisie = formules.find((f) => f.id === planId);
  return (
    <div className="space-y-5">
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">{t('Formule')}</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {formules.map((f) => (
            <label key={f.id} className={cn('flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-500', f.id === planId ? 'border-brand-600 bg-brand-50' : 'border-papier-ligne hover:border-brand-300')}>
              <input type="radio" name="formule" className="accent-brand-700" checked={f.id === planId} onChange={() => onPlan(f.id)} />
              <span className="min-w-0">
                <span className="block font-semibold">{t(f.nom)}</span>
                <span className="block whitespace-nowrap text-[13px] text-encre-doux chiffres">{fcfa(f.prix[1])} {t('/ mois')}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">{t('Durée')}</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {DUREES.map((d) => (
            <label key={d} className={cn('flex min-h-11 cursor-pointer items-center justify-center rounded-xl border px-3 text-sm font-semibold transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-500', d === duree ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-papier-ligne hover:border-brand-300')}>
              <input type="radio" name="duree" className="sr-only" checked={d === duree} onChange={() => onDuree(d)} />
              {libelleDuree(d)}
            </label>
          ))}
        </div>
      </fieldset>
      {choisie && (
        <p className="flex flex-wrap items-baseline justify-between gap-2 rounded-xl bg-papier px-4 py-3">
          <span className="text-sm text-encre-doux">{t(choisie.nom)} · {libelleDuree(duree)}</span>
          <span className="font-display text-2xl font-extrabold tracking-[-0.03em] chiffres" aria-live="polite">{fcfa(choisie.prix[duree])}</span>
        </p>
      )}
    </div>
  );
}

/** Redemande l'état au serveur toutes les 4 s, 2 minutes au plus, tant que le paiement attend. */
const INTERVALLE = 4000;
const ESSAIS_MAX = 30;
export function useSuivi<T>(reference: string, valide: boolean, lire: (r: string) => Promise<T>, attend: (tv: T) => boolean) {
  const [etat, setEtat] = useState<T | null>(null);
  const [erreur, setErreur] = useState('');
  const [fini, setFini] = useState(false);
  useEffect(() => {
    if (!MODE_API || !valide) return;
    let actif = true;
    let minuterie: ReturnType<typeof setTimeout> | undefined;
    let n = 0;
    const suite = (continuer: boolean) => {
      n += 1;
      if (continuer && n < ESSAIS_MAX) minuterie = setTimeout(tour, INTERVALLE);
      else setFini(true);
    };
    const tour = () => {
      lire(reference)
        .then((tv) => {
          if (!actif) return;
          setEtat(tv);
          setErreur('');
          suite(attend(tv));
        })
        .catch((e: unknown) => {
          if (!actif) return;
          setErreur(message(e, 'L’état du paiement n’a pas pu être lu.'));
          suite(true);
        });
    };
    tour();
    return () => {
      actif = false;
      clearTimeout(minuterie);
    };
    // lire et attend sont des fonctions fixes du module appelant
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reference, valide]);
  return { etat, erreur, fini };
}

export function AbonnementEnLigne() {
  const [donnees, setDonnees] = useState<RenouvellementEnLigne | null>(null);
  const [erreur, setErreur] = useState('');
  const [planId, setPlanId] = useState<number | null>(null);
  const [duree, setDuree] = useState<Duree>(12);
  const [envoi, setEnvoi] = useState(false);

  useEffect(() => {
    if (!MODE_API) return;
    renouvellement()
      .then((d) => {
        setDonnees(d);
        const actuelle = d.formules.find((f) => f.id === d.abonnement?.plan_id) ?? d.formules[0];
        setPlanId(actuelle?.id ?? null);
      })
      .catch((e: unknown) => setErreur(message(e, 'Les formules n’ont pas pu être chargées.')));
  }, []);

  const payer = async () => {
    if (envoi || planId === null) return;
    setEnvoi(true);
    setErreur('');
    try {
      const { adresse } = await demarrerRenouvellement(planId, duree);
      if (!adresseSure(adresse)) throw new Error('adresse');
      window.location.assign(adresse);
    } catch (e: unknown) {
      setErreur(message(e, 'La page de paiement n’a pas pu s’ouvrir. Réessayez dans un instant.'));
      setEnvoi(false);
    }
  };

  const ab = donnees?.abonnement;
  let corps;
  if (!MODE_API) corps = <p className="text-sm text-encre-doux">{t('Cette page sert au vrai paiement, avec le serveur de Franck School.')}</p>;
  else if (!donnees) corps = erreur ? <p role="alert" className="text-sm font-semibold text-stylo">{t(erreur)}</p> : <p role="status" className="text-sm text-encre-doux">{t('Chargement…')}</p>;
  else if (!donnees.disponible) corps = <p role="status" className="text-sm text-encre-doux">{t('Le paiement en ligne des abonnements n’est pas encore ouvert. Contactez Franck School pour payer autrement.')}</p>;
  else if (donnees.formules.length === 0) corps = <p role="status" className="text-sm text-encre-doux">{t('Aucune formule n’est en vente en ligne pour l’instant. Contactez Franck School.')}</p>;
  else
    corps = (
      <div className="space-y-5">
        <ChoixFormule formules={donnees.formules} planId={planId} duree={duree} onPlan={setPlanId} onDuree={setDuree} />
        {erreur && <p role="alert" className="text-sm font-semibold text-stylo">{t(erreur)}</p>}
        <Button icon={CreditCard} disabled={envoi || planId === null} onClick={payer}>{envoi ? t('Ouverture du paiement…') : t('Payer en ligne')}</Button>
      </div>
    );

  return (
    <>
      <Titre titre={t('Abonnement')} texte={t('Renouvelez l’abonnement de l’école et payez en ligne (MTN Mobile Money ou Orange Money).')} />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Bloc titre={t('Renouveler en ligne')} icone={CreditCard}>{corps}</Bloc>
        <Bloc titre={t('Abonnement actuel')}>
          {ab ? (
            <p className="text-sm">
              {ab.est_essai ? t('Essai gratuit') : t('Abonnement')} {t('jusqu’au')} <b>{dateLongue(ab.date_fin)}</b>.
              <span className="mt-2 block text-encre-doux">{t('La nouvelle période commence le lendemain de cette date : aucun jour n’est perdu.')}</span>
            </p>
          ) : (
            <p className="text-sm text-encre-doux">{donnees ? t('Aucune période en cours : la nouvelle commencera le jour du paiement.') : '…'}</p>
          )}
        </Bloc>
      </div>
    </>
  );
}

const REFERENCE = /^FS-ABO-[0-9A-Z]{26}$/;

export function AbonnementRetour() {
  const [params] = useSearchParams();
  const reference = params.get('reference') ?? '';
  return <SuiviAbonnement key={reference} reference={reference} />;
}

function SuiviAbonnement({ reference }: { reference: string }) {
  const valide = REFERENCE.test(reference);
  const { etat, erreur, fini } = useSuivi<SuiviRenouvellement>(reference, valide, suivreRenouvellement, (p) => p.statut === 'en_attente');

  let contenu;
  if (!MODE_API) contenu = <p className="text-sm text-encre-doux">{t('Cette page sert au vrai paiement, avec le serveur de Franck School.')}</p>;
  else if (!valide) contenu = <p role="alert" className="text-sm font-semibold text-stylo">{t('Ce lien de paiement est incomplet.')}</p>;
  else if (!etat) contenu = erreur ? <p role="alert" className="text-sm font-semibold text-stylo">{t(erreur)}</p> : <p role="status" className="text-sm text-encre-doux">{t('Lecture de l’état du paiement…')}</p>;
  else if (etat.statut === 'confirme')
    contenu = (
      <div role="status">
        <p className="flex items-center gap-2 text-lg font-bold text-valide"><CheckCircle2 className="size-6" aria-hidden /> {t('Abonnement renouvelé')}</p>
        <p className="mt-2 text-sm text-encre-doux">
          {fcfa(etat.montant)} {t('payés pour')} {libelleDuree(etat.duree_mois)}.{etat.numero ? t(' Paiement n° {numero}.', { numero: etat.numero }) : ''}
          {etat.date_fin && <> {t('L’école est abonnée jusqu’au')} <b className="text-encre">{dateLongue(etat.date_fin)}</b>.</>}
        </p>
      </div>
    );
  else if (etat.statut === 'echoue')
    contenu = (
      <div role="alert">
        <p className="flex items-center gap-2 text-lg font-bold text-stylo"><XCircle className="size-6" aria-hidden /> {t('Paiement non abouti')}</p>
        <p className="mt-2 text-sm text-encre-doux">{t('Si de l’argent a quand même été pris, l’abonnement sera prolongé dès que Nelsius le confirme. Vous pouvez réessayer.')}</p>
      </div>
    );
  else if (etat.statut !== 'en_attente')
    contenu = (
      <div role="status">
        <p className="flex items-center gap-2 text-lg font-bold"><Clock className="size-6" aria-hidden /> {t('Paiement reçu, traité par Franck School')}</p>
        <p className="mt-2 text-sm text-encre-doux">{t('Franck School s’occupe de ce paiement. En cas de question, contactez Franck School avec la référence ci-dessus.')}</p>
      </div>
    );
  else
    contenu = (
      <div role="status">
        <p className="flex items-center gap-2 text-lg font-bold"><Clock className="size-6" aria-hidden /> {t('Paiement en cours…')}</p>
        <p className="mt-2 text-sm text-encre-doux">
          {fini ? t('Toujours pas de réponse. Revenez dans quelques minutes : l’abonnement sera prolongé dès que Nelsius confirme.') : t('Validez le paiement sur votre téléphone (code secret MTN ou Orange). Cette page se met à jour toute seule.')}
        </p>
      </div>
    );

  return (
    <>
      <Titre titre={t('Paiement de l’abonnement')} texte={etat ? t('Référence {reference}', { reference: etat.reference }) : undefined} />
      <section className="max-w-xl rounded-[22px] bg-white p-6 shadow-feuille">
        {contenu}
        {erreur && etat && <p role="alert" className="mt-3 text-[13px] font-semibold text-stylo">{t(erreur)}</p>}
        <Link to="/direction/abonnement" className="mt-6 inline-flex min-h-10 items-center rounded-[10px] bg-brand-700 px-4 text-sm font-semibold text-white hover:bg-brand-800">{t('Retour à l’abonnement')}</Link>
      </section>
    </>
  );
}
