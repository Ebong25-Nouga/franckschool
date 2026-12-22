import type { CaseDouteuse, EleveLu, LigneAEnregistrer } from '@/lib/iaServeur';
import type { Lien } from '@/lib/elevesServeur';

export interface ParentFiche {
  nom: string;
  prenom: string;
  telephone: string;
  lien: Lien | '';
  /** Les doutes de CE parent : corriger le père n'efface pas le doute sur la mère. */
  aVerifier: CaseDouteuse[];
}
/** Un élève lu sur la fiche, tel que la secrétaire le corrige. */
export interface LigneFiche {
  cle: number;
  garder: boolean;
  nom: string;
  prenom: string;
  sexe: string;
  date_naissance: string;
  classe_lue: string;
  classe_id: string;
  parents: ParentFiche[];
  /** Cases que la secrétaire n'a pas encore touchées ni approuvées. */
  aVerifier: CaseDouteuse[];
  existe: EleveLu['existe'];
}

export const parentVide: ParentFiche = { nom: '', prenom: '', telephone: '', lien: '', aVerifier: [] };

/** Cases encore orange d'un élève, parents compris. */
export const nombreDeDoutes = (l: LigneFiche): number => l.aVerifier.length + l.parents.reduce((n, p) => n + p.aVerifier.length, 0);
export const toutEstJuste = (l: LigneFiche): LigneFiche => ({ ...l, aVerifier: [], parents: l.parents.map((p) => ({ ...p, aVerifier: [] })) });

const DOUTES_PARENT: CaseDouteuse[] = ['parent_nom', 'parent_telephone', 'parent_lien'];

/** Un élève qui existe déjà n'est pas coché : la secrétaire décide. */
export const versLignes = (eleves: EleveLu[]): LigneFiche[] =>
  eleves.map((e, i) => {
    // L'IA dit « un parent est douteux » sans dire lequel : tous ses parents sont à vérifier.
    const parents: ParentFiche[] = (e.parents.length ? e.parents : [{ ...parentVide, telephone_valide: false }]).map(({ telephone_valide, ...p }) => {
      const manque: Partial<Record<CaseDouteuse, boolean>> = { parent_nom: !p.nom, parent_telephone: !telephone_valide, parent_lien: !p.lien };
      return { nom: p.nom, prenom: p.prenom, telephone: p.telephone, lien: p.lien, aVerifier: DOUTES_PARENT.filter((c) => manque[c] || e.a_verifier.includes(c)) };
    });
    return {
      cle: i, garder: e.existe === null, nom: e.nom, prenom: e.prenom, sexe: e.sexe, date_naissance: e.date_naissance,
      classe_lue: e.classe_lue, classe_id: e.classe_id === null ? '' : String(e.classe_id), parents, aVerifier: e.a_verifier.filter((c) => !DOUTES_PARENT.includes(c)), existe: e.existe,
    };
  });

export const versEnvoi = (lignes: LigneFiche[]): LigneAEnregistrer[] =>
  lignes.map((l) => ({
    classe_id: l.classe_id ? Number(l.classe_id) : null,
    eleve: {
      nom: l.nom.trim(), prenom: l.prenom.trim(), sexe: l.sexe, date_naissance: l.date_naissance,
      tuteurs: l.parents.map((p) => ({ nom: p.nom.trim(), prenom: p.prenom.trim() || null, telephone: p.telephone.trim(), lien: p.lien })),
    },
  }));
