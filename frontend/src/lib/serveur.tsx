import { AlertCircle, Loader2 } from 'lucide-react';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Button } from '@/components/kit';
import { api, ErreurApi } from './api';
import { t } from '@/lib/langue';

/**
 * Lot 9e : lecture simple d'une adresse du serveur pour les écrans branchés.
 * Exemple : const { donnees, erreur, recharger } = useServeur<Annee[]>(ecole('/anciennes-annees'));
 * Une réponse arrivée après un changement d'adresse (ou après la fermeture de l'écran) est ignorée.
 */
export function useServeur<T>(chemin: string | null, { sansEnveloppe = false }: { sansEnveloppe?: boolean } = {}) {
  const [etat, setEtat] = useState<{ chemin: string | null; donnees: T | null; erreur: string }>({ chemin: null, donnees: null, erreur: '' });
  const [tour, setTour] = useState(0);

  useEffect(() => {
    if (chemin === null) return;
    let actif = true;
    // Certaines adresses répondent sans l'enveloppe { data } (ex. présences du parent).
    api<{ data: T } | T>(chemin)
      .then((r) => actif && setEtat({ chemin, donnees: sansEnveloppe ? (r as T) : (r as { data: T }).data, erreur: '' }))
      .catch((x: unknown) => actif && setEtat({ chemin, donnees: null, erreur: x instanceof ErreurApi ? x.premier : 'Chargement impossible. Vérifiez la connexion internet.' }));
    return () => {
      actif = false;
    };
  }, [chemin, tour, sansEnveloppe]);

  const recharger = useCallback(() => setTour((tv) => tv + 1), []);
  // Tant que la réponse de la nouvelle adresse n'est pas arrivée, on montre « Chargement ».
  const aJour = etat.chemin === chemin;
  return { donnees: aJour ? etat.donnees : null, erreur: aJour ? etat.erreur : '', recharger };
}

/** Message « Chargement… » ou erreur avec un bouton « Réessayer », sinon le contenu. */
export function AttenteServeur<T>({ donnees, erreur, recharger, children }: { donnees: T | null; erreur: string; recharger: () => void; children: (d: T) => ReactNode }) {
  if (erreur) {
    return (
      <p role="alert" className="flex flex-wrap items-center gap-2.5 rounded-xl bg-stylo-50 p-4 text-sm text-stylo-700">
        <AlertCircle className="size-4 shrink-0" aria-hidden />
        <span className="flex-1">{t(erreur)}</span>
        <Button size="sm" variant="secondary" onClick={recharger}>{t('Réessayer')}</Button>
      </p>
    );
  }
  if (donnees === null) {
    return <p className="flex items-center gap-2 p-6 text-sm text-encre-doux"><Loader2 className="size-4 animate-spin" aria-hidden /> {t('Chargement…')}</p>;
  }
  return <>{children(donnees)}</>;
}
