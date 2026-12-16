/**
 * Formules et réglages des prix lus et écrits sur le serveur (lot 7a, décision 090).
 * Traduit les noms du serveur (prix_mensuel, personnes_min…) vers ceux de l'écran (mensuel, min…).
 * Chaque envoi porte un motif obligatoire : le serveur l'écrit au journal.
 */
import { api } from './api';
import type { FonctionId, Formule, Reductions, Regles, Tarifs } from './formules';

interface PlanServeur {
  id: number;
  code: string;
  nom: string;
  prix_mensuel: number | null;
  base_interne_devis: number | null;
  personnes_min: number;
  personnes_max: number | null;
  modules: FonctionId[];
  actif: boolean;
}
interface ReglagesServeur {
  reduction_3_mois: number;
  reduction_6_mois: number;
  reduction_12_mois: number;
  mois_offerts_12_mois: number;
  duree_essai_jours: number;
  delai_grace_jours: number;
  rappels_avant_echeance_jours: number[];
  rappels_autres_durees_jours: number[];
  delai_grace_6_mois_jours: number;
}

const URL = '/plateforme/formules';

const versFormule = (p: PlanServeur): Formule => ({
  id: p.code,
  serveurId: p.id,
  nom: p.nom,
  mensuel: p.prix_mensuel,
  baseInterne: p.base_interne_devis ?? undefined,
  min: p.personnes_min,
  max: p.personnes_max,
  fonctions: p.modules,
  active: p.actif,
});

const versReglages = (r: ReglagesServeur): Pick<Tarifs, 'reductions' | 'regles'> => ({
  reductions: { m3: r.reduction_3_mois, m6: r.reduction_6_mois, m12: r.reduction_12_mois, moisOfferts12: r.mois_offerts_12_mois },
  regles: {
    rappels: r.rappels_avant_echeance_jours,
    rappelsAutres: r.rappels_autres_durees_jours,
    grace: r.delai_grace_jours,
    grace6: r.delai_grace_6_mois_jours,
    essai: r.duree_essai_jours,
  },
});

export async function chargerTarifs(): Promise<Tarifs> {
  const { data } = await api<{ data: { formules: PlanServeur[]; reglages: ReglagesServeur } }>(URL);
  return { v: 2, formules: data.formules.map(versFormule), ...versReglages(data.reglages) };
}

/** Crée la formule (sans serveurId) ou la modifie. Renvoie la formule telle que le serveur l'a gardée. */
export async function enregistrerFormule(f: Formule, motif: string): Promise<Formule> {
  const corps = {
    nom: f.nom,
    prix_mensuel: f.mensuel,
    base_interne_devis: f.mensuel === null ? (f.baseInterne ?? null) : null,
    personnes_min: f.min,
    personnes_max: f.max,
    modules: f.fonctions,
    actif: f.active,
    motif,
  };
  const { data } = f.serveurId
    ? await api<{ data: PlanServeur }>(`${URL}/${f.serveurId}`, 'PUT', corps)
    : await api<{ data: PlanServeur }>(URL, 'POST', corps);
  return versFormule(data);
}

/** Réductions et règles partent ensemble : le serveur attend tous les réglages. */
export async function enregistrerReglages(r: Reductions, g: Regles, motif: string): Promise<Pick<Tarifs, 'reductions' | 'regles'>> {
  const { data } = await api<{ data: ReglagesServeur }>(`${URL}/reglages`, 'PUT', {
    reduction_3_mois: r.m3,
    reduction_6_mois: r.m6,
    reduction_12_mois: r.m12,
    mois_offerts_12_mois: r.moisOfferts12,
    duree_essai_jours: g.essai,
    delai_grace_jours: g.grace,
    rappels_avant_echeance_jours: g.rappels,
    rappels_autres_durees_jours: g.rappelsAutres,
    delai_grace_6_mois_jours: g.grace6,
    motif,
  });
  return versReglages(data);
}
