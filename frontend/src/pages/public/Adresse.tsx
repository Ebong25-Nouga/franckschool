import { ArrowRight, Loader2, School } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { CadreAuth } from './CadreAuth';
import ConnexionCentrale from './ConnexionCentrale';
import ConnexionEcoleServeur from './ConnexionEcoleServeur';
import { api, ErreurApi } from '../../lib/api';
import { t } from '@/lib/langue';

/**
 * Mode serveur : franckschool.cm/<lien> (lot 9a, décision 101).
 * Le serveur dit si c'est l'adresse secrète de l'administration centrale,
 * une école (sa page de connexion : parents et personnel, lots 9b-9c), ou rien.
 */
type Resultat = { type: 'plateforme' } | { type: 'ecole'; lien: string; nom: string } | { type: 'introuvable' } | { type: 'erreur'; texte: string };

export default function Adresse() {
  const { ecole: lien = '' } = useParams();
  const [resultat, setResultat] = useState<{ lien: string; valeur: Resultat } | null>(null);

  useEffect(() => {
    let actif = true;
    api<{ data: Resultat }>(`/adresse/${encodeURIComponent(lien)}`)
      .then((r) => actif && setResultat({ lien, valeur: r.data }))
      .catch((e: unknown) => {
        if (!actif) return;
        const introuvable = e instanceof ErreurApi && e.statut === 404;
        setResultat({ lien, valeur: introuvable ? { type: 'introuvable' } : { type: 'erreur', texte: e instanceof ErreurApi ? e.premier : 'Le serveur ne répond pas.' } });
      });
    return () => {
      actif = false;
    };
  }, [lien]);

  // Résultat d'une autre adresse (navigation en cours) : on attend le nouveau.
  const valeur = resultat?.lien === lien ? resultat.valeur : null;
  if (!valeur) {
    return (
      <CadreAuth titre={t('Votre école, partout avec vous.')} texte={t('Chaque établissement a son propre lien de connexion.')}>
        <p className="flex items-center gap-2 text-encre-doux"><Loader2 className="size-4 animate-spin" aria-hidden /> {t('Chargement…')}</p>
      </CadreAuth>
    );
  }
  if (valeur.type === 'plateforme') return <ConnexionCentrale adresse={lien} />;
  if (valeur.type === 'ecole') return <ConnexionEcoleServeur key={valeur.lien} lien={valeur.lien} nom={valeur.nom} />;

  return (
    <CadreAuth titre={t('Votre école, partout avec vous.')} texte={t('Chaque établissement a son propre lien de connexion.')}>
      <span className="grid size-14 place-items-center rounded-2xl bg-stylo-50 text-stylo"><School className="size-7" aria-hidden /></span>
      <h1 className="mt-5 font-display text-[30px] font-bold leading-tight tracking-[-0.03em]">{valeur.type === 'introuvable' ? t('École introuvable') : t('Page indisponible')}</h1>
      <p className="mt-2 text-encre-doux">
        {valeur.type === 'introuvable'
          ? t('Le lien « franckschool.cm/{lien} » ne correspond à aucun établissement. Vérifiez le lien reçu, ou demandez-le au secrétariat.', { lien })
          : t(valeur.texte)}
      </p>
      <Link to="/connexion" className="mt-8 inline-flex min-h-12 items-center gap-2 rounded-[10px] bg-brand-700 px-5 font-semibold text-white hover:bg-brand-800">{t('Connexion générale')} <ArrowRight className="size-4" aria-hidden /></Link>
    </CadreAuth>
  );
}
