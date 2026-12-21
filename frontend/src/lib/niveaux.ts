/**
 * Niveaux et séries de la plateforme (décision 067).
 * En production : tables niveaux et series, API /api/v1/plateforme/niveaux-et-series (lot 1b).
 * Démonstration : stockage navigateur (clé « fs.niveaux »), mêmes listes que NiveauxEtSeriesSeeder.
 */

export type SousSysteme = 'francophone' | 'anglophone';
export type Enseignement = 'maternelle' | 'primaire' | 'secondaire_general' | 'secondaire_technique';
export type Cycle = 'premier' | 'second';

export interface Niveau {
  id: number;
  sousSysteme: SousSysteme;
  enseignement: Enseignement;
  libelle: string;
  cycle: Cycle | null;
  ordre: number;
  actif: boolean;
}

export interface Serie {
  id: number;
  sousSysteme: SousSysteme;
  enseignement: Enseignement;
  libelle: string;
  actif: boolean;
}

export interface Catalogue {
  v: number;
  niveaux: Niveau[];
  series: Serie[];
}

export const SOUS_SYSTEMES: { value: SousSysteme; label: string }[] = [
  { value: 'francophone', label: 'Francophone' },
  { value: 'anglophone', label: 'Anglophone' },
];

export const ENSEIGNEMENTS: { value: Enseignement; label: string }[] = [
  { value: 'maternelle', label: 'Maternelle' },
  { value: 'primaire', label: 'Primaire' },
  { value: 'secondaire_general', label: 'Secondaire général' },
  { value: 'secondaire_technique', label: 'Secondaire technique' },
];

export const CYCLES: Record<Cycle, string> = { premier: 'Premier cycle', second: 'Second cycle' };

export const estSecondaire = (e: Enseignement) => e === 'secondaire_general' || e === 'secondaire_technique';

type Liste = [string, Cycle | null][];
const P = 'premier' as const;
const S = 'second' as const;
const formes: Liste = [['Form 1', P], ['Form 2', P], ['Form 3', P], ['Form 4', P], ['Form 5', P], ['Lower Sixth', S], ['Upper Sixth', S]];

const NIVEAUX: Record<SousSysteme, Record<Enseignement, Liste>> = {
  francophone: {
    maternelle: [['Petite section', null], ['Moyenne section', null], ['Grande section', null]],
    primaire: [['SIL', null], ['CP', null], ['CE1', null], ['CE2', null], ['CM1', null], ['CM2', null]],
    secondaire_general: [['6e', P], ['5e', P], ['4e', P], ['3e', P], ['2nde', S], ['1ère', S], ['Tle', S]],
    secondaire_technique: [['1re année', P], ['2e année', P], ['3e année', P], ['4e année', P], ['2nde', S], ['1ère', S], ['Tle', S]],
  },
  anglophone: {
    maternelle: [['Nursery 1', null], ['Nursery 2', null]],
    primaire: [['Class 1', null], ['Class 2', null], ['Class 3', null], ['Class 4', null], ['Class 5', null], ['Class 6', null]],
    secondaire_general: formes,
    secondaire_technique: formes,
  },
};

const SERIES: Record<SousSysteme, Partial<Record<Enseignement, string[]>>> = {
  francophone: { secondaire_general: ['A', 'C', 'D', 'E', 'TI'] },
  anglophone: { secondaire_general: ['Arts', 'Commercial', 'Science'] },
};

const CLE = 'fs.niveaux';
const VERSION = 1;

export function catalogueParDefaut(): Catalogue {
  const niveaux: Niveau[] = [];
  const series: Serie[] = [];
  for (const { value: ss } of SOUS_SYSTEMES) {
    for (const { value: en } of ENSEIGNEMENTS) {
      NIVEAUX[ss][en].forEach(([libelle, cycle], i) =>
        niveaux.push({ id: niveaux.length + 1, sousSysteme: ss, enseignement: en, libelle, cycle, ordre: i + 1, actif: true }),
      );
      (SERIES[ss][en] ?? []).forEach((libelle) => series.push({ id: series.length + 1, sousSysteme: ss, enseignement: en, libelle, actif: true }));
    }
  }
  return { v: VERSION, niveaux, series };
}

export function lireCatalogue(): Catalogue {
  try {
    const v = JSON.parse(localStorage.getItem(CLE) ?? 'null');
    if (v && v.v === VERSION) return v;
  } catch {
    /* stockage indisponible */
  }
  return catalogueParDefaut();
}

export function ecrireCatalogue(c: Catalogue) {
  try {
    localStorage.setItem(CLE, JSON.stringify(c));
  } catch {
    /* rien */
  }
}

/** Niveaux d'une section et d'un enseignement, dans l'ordre. */
export const niveauxDe = (c: Catalogue, ss: SousSysteme, en: Enseignement) =>
  c.niveaux.filter((n) => n.sousSysteme === ss && n.enseignement === en).sort((a, b) => a.ordre - b.ordre);

export const seriesDe = (c: Catalogue, ss: SousSysteme, en: Enseignement) =>
  c.series.filter((s) => s.sousSysteme === ss && s.enseignement === en).sort((a, b) => a.libelle.localeCompare(b.libelle, 'fr'));

/** Échange la place d'un niveau avec son voisin (sens -1 : monter, +1 : descendre). Renvoie un nouveau catalogue. */
export function deplacer(c: Catalogue, id: number, sens: -1 | 1): Catalogue {
  const n = c.niveaux.find((x) => x.id === id);
  if (!n) return c;
  const liste = niveauxDe(c, n.sousSysteme, n.enseignement);
  const voisin = liste[liste.findIndex((x) => x.id === id) + sens];
  if (!voisin) return c;
  return {
    ...c,
    niveaux: c.niveaux.map((x) => (x.id === n.id ? { ...x, ordre: voisin.ordre } : x.id === voisin.id ? { ...x, ordre: n.ordre } : x)),
  };
}

/** Message d'erreur, ou '' si le libellé est accepté (obligatoire, 30 caractères, pas de doublon dans la même liste). */
export function erreurLibelle(libelle: string, existants: { id: number; libelle: string }[], idActuel?: number): string {
  const tv = libelle.trim();
  if (!tv) return 'Le libellé est obligatoire.';
  if (tv.length > 30) return 'Au plus 30 caractères.';
  if (existants.some((x) => x.id !== idActuel && x.libelle.trim().toLowerCase() === tv.toLowerCase())) return 'Ce libellé existe déjà dans cette section et cet enseignement.';
  return '';
}
