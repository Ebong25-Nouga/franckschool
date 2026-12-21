import { localeDates } from '../../lib/langue';
/**
 * Bloc « Payer en ligne » du parent (lot 8a, décision 098), en mode serveur.
 * - École sans clé Nelsius : « payez au secrétariat ».
 * - Scolarité soldée : plus de bouton.
 * - Paiement déjà en cours (autre parent, moins de 15 minutes) : on ne peut payer que le reste.
 * Le serveur revérifie toujours le montant : ce bloc aide seulement à bien le choisir.
 */
import { CheckCircle2, Clock, Smartphone } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/kit';
import { ErreurApi } from '@/lib/api';
import { fcfa } from '@/lib/caisseServeur';
import { adresseSure, demarrerPaiement, type EtatEnLigne, etatEnLigne } from '@/lib/paiementEnLigneServeur';
import { t } from '@/lib/langue';

const heure = (iso: string) => new Date(iso).toLocaleTimeString(localeDates(), { hour: '2-digit', minute: '2-digit' });
const encadre = 'mt-5 rounded-2xl bg-papier p-4 text-[13.5px] leading-relaxed';

export function PayerEnLigneServeur({ eleveId, prenom }: { eleveId: number; prenom: string }) {
  const [etat, setEtat] = useState<EtatEnLigne | null>(null);
  const [montant, setMontant] = useState('');
  const [erreur, setErreur] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const occupe = useRef(false);

  // Retour arrière depuis la page Nelsius (page gardée en mémoire) : le bouton redevient utilisable.
  useEffect(() => {
    const retour = (e: PageTransitionEvent) => {
      if (!e.persisted) return;
      occupe.current = false;
      setEnvoi(false);
    };
    window.addEventListener('pageshow', retour);
    return () => window.removeEventListener('pageshow', retour);
  }, []);

  useEffect(() => {
    let actif = true;
    etatEnLigne(eleveId)
      .then((e) => {
        if (!actif) return;
        setEtat(e);
        setMontant(e.scolarite && e.scolarite.maximum > 0 ? String(e.scolarite.maximum) : '');
      })
      .catch((e: unknown) => {
        if (actif) setErreur(e instanceof ErreurApi ? t(e.premier) : t('Le paiement en ligne n’a pas pu être chargé.'));
      });
    return () => {
      actif = false;
    };
  }, [eleveId]);

  if (erreur && !etat) return <p role="alert" className="mt-4 text-[13px] font-semibold text-stylo">{t(erreur)}</p>;
  if (!etat) return <p role="status" className="mt-4 text-[13px] text-encre-doux">{t('Chargement du paiement en ligne…')}</p>;

  const s = etat.scolarite;
  if (etat.en_pause) {
    // Un paiement lancé avant la pause est quand même enregistré : le parent garde le lien pour le suivre.
    const lance = etat.en_cours.find((p) => p.mien && p.reference);
    return (
      <div className={`${encadre} text-encre-doux`}>
        <p>{t('Le paiement en ligne est en pause pour le moment. Vous pouvez payer au secrétariat (espèces, MTN MoMo, Orange Money ou banque).')}</p>
        {lance?.reference && (
          <p className="mt-2">
            {t('Votre paiement de')} {fcfa(lance.montant)} {t('commencé avant la pause sera quand même enregistré.')}{' '}
            <Link className="font-semibold text-brand-700 underline" to={`/parent/paiements/retour?reference=${encodeURIComponent(lance.reference)}`}>{t('Voir où il en est')}</Link>
          </p>
        )}
      </div>
    );
  }
  if (!etat.actif) {
    return <p className={`${encadre} text-encre-doux`}>{t('Le paiement en ligne n’est pas encore disponible pour cette école. Vous pouvez payer au secrétariat (espèces, MTN MoMo, Orange Money ou banque).')}</p>;
  }
  if (!s || s.reste === null) return <p className={`${encadre} text-encre-doux`}>{t('L’école n’a pas encore fixé le prix : le paiement en ligne s’ouvrira ensuite.')}</p>;
  if (s.reste <= 0) {
    return (
      <p className={`${encadre} flex items-center gap-2 font-semibold text-valide`}>
        <CheckCircle2 className="size-5 shrink-0" aria-hidden /> {t('Scolarité soldée. Merci.')}
      </p>
    );
  }

  const valeur = Number(montant);
  const valide = montant !== '' && Number.isInteger(valeur) && valeur >= s.minimum && valeur <= s.maximum;
  const mien = etat.en_cours.find((p) => p.mien);
  const autres = etat.en_cours.filter((p) => !p.mien);

  const payer = async () => {
    if (occupe.current || !valide) return;
    occupe.current = true;
    setEnvoi(true);
    setErreur('');
    try {
      const r = await demarrerPaiement(eleveId, valeur);
      if (!adresseSure(r.adresse)) throw new Error('adresse');
      window.location.assign(r.adresse);
    } catch (e: unknown) {
      setErreur(e instanceof ErreurApi ? t(e.premier) : t('Le paiement n’a pas pu commencer. Réessayez.'));
      occupe.current = false;
      setEnvoi(false);
    }
  };

  return (
    <div className="mt-5 rounded-2xl bg-papier p-4">
      <h3 className="flex items-center gap-2 font-display text-base font-bold">
        <Smartphone className="size-4" aria-hidden /> {t('Payer en ligne')}
      </h3>

      {mien && (
        <p className="mt-2 flex items-start gap-2 text-[13.5px] text-encre-doux">
          <Clock className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            {t('Votre paiement de')} {fcfa(mien.montant)} {t('est en cours (jusqu’à')} {heure(mien.expire_a)}).{' '}
            {mien.reference && (
              <Link className="font-semibold text-brand-700 underline" to={`/parent/paiements/retour?reference=${encodeURIComponent(mien.reference)}`}>
                {t('Voir où il en est')}
              </Link>
            )}
          </span>
        </p>
      )}
      {autres.length > 0 && (
        <p className="mt-2 flex items-start gap-2 text-[13.5px] text-encre-doux">
          <Clock className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            {t('Un autre paiement de')} {fcfa(autres.reduce((tv, p) => tv + p.montant, 0))} {t('est en cours pour')} {t(prenom)}.
          </span>
        </p>
      )}

      {s.maximum <= 0 ? (
        <p className="mt-3 text-[13.5px] font-semibold">{t('Tout le reste est déjà en cours de paiement. Réessayez dans quelques minutes si ce paiement n’aboutit pas.')}</p>
      ) : (
        <>
          <label className="mt-3 block">
            <span className="field-label">{t('Montant à payer (FCFA)')}</span>
            <input
              inputMode="numeric"
              className="field-input chiffres"
              value={montant}
              onChange={(e) => setMontant(e.target.value.replace(/\D/g, ''))}
              aria-describedby={erreur ? 'aide-montant erreur-montant' : 'aide-montant'}
              aria-invalid={montant !== '' && !valide}
            />
          </label>
          <p id="aide-montant" className="mt-1.5 text-[13px] text-encre-doux">
            {t('Minimum')} {fcfa(s.minimum)} {t('· maximum')} {fcfa(s.maximum)}{t('. Vous pouvez payer petit à petit. Les frais Mobile Money sont ajoutés par Nelsius.')}
          </p>
          {erreur && <p id="erreur-montant" role="alert" className="mt-2 text-[13px] font-semibold text-stylo">{t(erreur)}</p>}
          <Button className="mt-3 w-full sm:w-auto" icon={Smartphone} disabled={!valide || envoi} onClick={payer}>
            {envoi ? t('Ouverture de la page de paiement…') : valide ? t('Payer {v1} en ligne', { v1: fcfa(valeur) }) : t('Payer en ligne')}
          </Button>
        </>
      )}
    </div>
  );
}
