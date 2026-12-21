import { useCallback, useEffect, useState } from 'react';
import { api, ecole, ErreurApi, MODE_API } from '@/lib/api';
import { niveauDe, type ChangementFrais, type FraisNiveau, type TrancheFrais } from '../secretariat/donnees';
import { useSecretariat, visibles } from '../secretariat/store';
import { t } from '@/lib/langue';

/**
 * Frais de scolarité de l'école, pour la page de l'administration et la vue du secrétariat.
 * Démonstration : données du navigateur. Mode serveur : GET/PUT /{école}/frais (Laravel, MySQL),
 * chaque changement est écrit dans le journal par le serveur.
 */
export interface NiveauFrais {
  f: FraisNiveau;
  /** Classes et élèves du niveau (connus en démonstration seulement). */
  classes: string[] | null;
  eleves: number | null;
  /** Le prix n'a pas encore été fixé par l'administration. */
  aFixer: boolean;
}

interface FraisServeur {
  niveau: { id: number; libelle: string };
  frais: { total: number; tranches: { libelle: string; montant: number; date_limite: string }[]; modifie_le: string | null; modifie_par: string | null } | null;
  historique: { quand: string; par: string | null; total_avant: number | null; total_apres: number | null; tranches_avant: number; tranches_apres: number; motif: string | null }[];
}

function depuisServeur(n: FraisServeur): NiveauFrais {
  const historique: ChangementFrais[] = n.historique
    .filter((h) => h.total_avant !== null)
    .map((h) => ({ quand: h.quand, par: h.par ?? 'Compte supprimé', totalAvant: h.total_avant ?? 0, totalApres: h.total_apres ?? 0, tranchesAvant: h.tranches_avant, tranchesApres: h.tranches_apres, motif: h.motif ?? undefined }));
  return {
    f: {
      id: n.niveau.id,
      niveau: n.niveau.libelle,
      total: n.frais?.total ?? 0,
      tranches: (n.frais?.tranches ?? []).map((tv) => ({ libelle: tv.libelle, montant: tv.montant, limite: tv.date_limite })),
      historique,
    },
    classes: null,
    eleves: null,
    aFixer: n.frais === null,
  };
}

export function useFrais() {
  const { etat, fixerFrais } = useSecretariat();
  const [serveur, setServeur] = useState<NiveauFrais[]>([]);
  const [annee, setAnnee] = useState<{ id: number; libelle: string; modifiable: boolean } | null>(null);
  const [peutModifier, setPeutModifier] = useState(!MODE_API);
  const [chargement, setChargement] = useState(MODE_API);
  const [erreur, setErreur] = useState('');

  useEffect(() => {
    if (!MODE_API) return;
    let actif = true;
    api<{ data: FraisServeur[]; annee: typeof annee; peut_modifier: boolean }>(ecole('/frais'))
      .then((r) => {
        if (!actif) return;
        setServeur(r.data.map(depuisServeur));
        setAnnee(r.annee);
        setPeutModifier(r.peut_modifier && !!r.annee?.modifiable);
      })
      .catch((e: unknown) => actif && setErreur(e instanceof ErreurApi ? t(e.premier) : t('Les frais n’ont pas pu être chargés.')))
      .finally(() => actif && setChargement(false));
    return () => {
      actif = false;
    };
  }, []);

  const enregistrer = useCallback(
    async (f: FraisNiveau, total: number, tranches: TrancheFrais[], motif: string) => {
      if (!MODE_API) {
        fixerFrais(f.niveau, total, tranches, motif);
        return;
      }
      if (!annee) throw new ErreurApi('Aucune année scolaire active.', 409);
      const r = await api<{ data: FraisServeur }>(ecole(`/frais/${f.id}`), 'PUT', {
        annee_scolaire_id: annee.id,
        total,
        tranches: tranches.map((tv) => ({ libelle: tv.libelle, montant: tv.montant, date_limite: tv.limite })),
        motif: motif || null,
      });
      const nouveau = depuisServeur(r.data);
      setServeur((l) => l.map((n) => (n.f.id === nouveau.f.id ? nouveau : n)));
    },
    [annee, fixerFrais],
  );

  const demo: NiveauFrais[] = MODE_API
    ? []
    : etat.frais.map((f) => ({
        f,
        classes: visibles(etat.classes).filter((c) => niveauDe(c.nom) === f.niveau).map((c) => c.nom),
        eleves: visibles(etat.eleves).filter((e) => niveauDe(e.classe) === f.niveau).length,
        aFixer: false,
      }));

  return { niveaux: MODE_API ? serveur : demo, annee: annee?.libelle ?? null, peutModifier, chargement, erreur, enregistrer };
}
