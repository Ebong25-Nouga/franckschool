/**
 * Ce que l'enseignant tape ne se perd jamais (décision 114) : chaque note, chaque absence est
 * écrite tout de suite sur l'appareil, puis effacée de l'appareil quand le serveur l'a enregistrée.
 * Rangé par école et par compte : une autre personne sur le même appareil ne le voit pas.
 */
import { ErreurApi } from './api';
import { enregistrerNotes, notesDe, type EvaluationServeur, type NoteEleve } from './notesServeur';

const PREFIXE = 'fs.brouillon|';
/** Seulement ce que le navigateur a refusé d'écrire sur l'appareil. */
const memoire = new Map<string, string>();
const abonnes = new Set<() => void>();
const abonner = (f: () => void) => { abonnes.add(f); return () => { abonnes.delete(f); }; };

export const proprietaireDe = (s: { ecole?: string; email?: string; nom: string } | null) => `${s?.ecole ?? ''}|${s?.email ?? s?.nom ?? ''}`;
/** false : navigation privée ou mémoire pleine, il ne faut pas fermer la page. */
export const appareilGarde = () => memoire.size === 0;

export function lireBrouillon<T>(proprietaire: string, nom: string): T | null {
  const cle = `${PREFIXE}${proprietaire}|${nom}`;
  try {
    const brut = memoire.get(cle) ?? localStorage.getItem(cle);
    return brut === null ? null : (JSON.parse(brut) as T);
  } catch { return null; }
}

export function ecrireBrouillon(proprietaire: string, nom: string, valeur: unknown) {
  const cle = `${PREFIXE}${proprietaire}|${nom}`;
  memoire.delete(cle);
  try {
    if (valeur === null) localStorage.removeItem(cle); else localStorage.setItem(cle, JSON.stringify(valeur));
  } catch { if (valeur !== null) memoire.set(cle, JSON.stringify(valeur)); }
  abonnes.forEach((f) => f());
}

function nomsDe(proprietaire: string, debut: string): string[] {
  const p = `${PREFIXE}${proprietaire}|`;
  const cles = new Set(memoire.keys());
  try { for (let i = 0; i < localStorage.length; i++) cles.add(localStorage.key(i) ?? ''); } catch { /* accès refusé */ }
  return [...cles].filter((c) => c.startsWith(p + debut)).map((c) => c.slice(p.length));
}

/** L'appel d'un autre jour ne peut plus être validé : son brouillon ne sert plus. */
export function oublierAnciensAppels(proprietaire: string, date: string) {
  nomsDe(proprietaire, 'appel:').filter((n) => !n.startsWith(`appel:${date}:`)).forEach((n) => ecrireBrouillon(proprietaire, n, null));
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', (e) => { if (memoire.size > 0) e.preventDefault(); });
}

/* ---- Notes ---- */

interface BrouillonNotes { libelle: string; notes: Record<number, { texte: string; base: number | null }> }
const nomNotes = (evaluationId: number) => `notes:${evaluationId}`;
export const notesEnAttente = (proprietaire: string, evaluationId: number) => lireBrouillon<BrouillonNotes>(proprietaire, nomNotes(evaluationId)) !== null;
export const oublierNotes = (proprietaire: string, evaluationId: number) => ecrireBrouillon(proprietaire, nomNotes(evaluationId), null);
/** Évaluation supprimée depuis un autre appareil : ses notes gardées ici ne peuvent plus servir. */
export function oublierSupprimees(proprietaire: string, libelle: string, evaluationIds: number[]) {
  nomsDe(proprietaire, 'notes:').forEach((n) => {
    if (!evaluationIds.some((id) => nomNotes(id) === n) && lireBrouillon<BrouillonNotes>(proprietaire, n)?.libelle === libelle) ecrireBrouillon(proprietaire, n, null);
  });
}
/** Pour useSyncExternalStore : « Maths · 6e A, Maths · 5e B », ou une chaîne vide. */
export const abonnerBrouillons = abonner;
export const relevesEnAttente = (proprietaire: string) =>
  [...new Set(nomsDe(proprietaire, 'notes:').map((n) => lireBrouillon<BrouillonNotes>(proprietaire, n)?.libelle).filter(Boolean))].join(', ');

const nombre = (v: number | string | null) => (v === null ? null : Number(v));
const lire = (texte: string) => (texte.trim() === '' ? null : Number(texte.trim().replace(',', '.')));
export const noteValide = (texte: string, sur: number) => texte.trim() === '' || (/^\d+([.,]\d{1,2})?$/.test(texte.trim()) && lire(texte)! <= sur);
const memeNote = (texte: string, valeur: number | null) => noteValide(texte, Infinity) && lire(texte) === nombre(valeur);
export const texteNote = (valeur: number | null) => (valeur === null ? '' : String(Number(valeur)).replace('.', ','));

const PAUSE_MS = 2_000;
const NOUVEL_ESSAI_MS = 15_000;

export interface VueNotes {
  evaluation: EvaluationServeur | null;
  eleves: NoteEleve[];
  /** Cases touchées par l'enseignant et pas encore confirmées par le serveur. */
  textes: Record<number, string>;
  /** Notes retrouvées sur l'appareil mais refusées : envoyée, saisie fermée ou changée ailleurs. */
  ecartees: { id: number; nom: string; texte: string }[];
  envoi: boolean;
  /** « reseau » : nouvel essai tout seul. Sinon, la phrase du serveur. */
  probleme: string | null;
}

/** Envois en route, par feuille : une feuille refermée puis rouverte attend l'envoi de la précédente. */
const vols = new Map<string, Promise<boolean>>();

/** La feuille de notes ouverte : garde sur l'appareil, enregistre toute seule, réessaie sans internet. */
export class SaisieNotes {
  private vue: VueNotes = { evaluation: null, eleves: [], textes: {}, ecartees: [], envoi: false, probleme: null };
  private abonnes = new Set<() => void>();
  private minuteur: ReturnType<typeof setTimeout> | undefined;
  /** Notes parties sans réponse : le serveur a peut-être cette valeur, l'écran ne le sait pas. */
  private douteux = new Map<number, number | null>();
  private focus: number | null = null;
  private ouverte = false;
  private readonly proprietaire: string;
  private readonly evaluationId: number;
  private readonly libelle: string;
  private readonly lecture: boolean;

  constructor(o: { proprietaire: string; evaluationId: number; libelle: string; lecture: boolean }) {
    this.proprietaire = o.proprietaire;
    this.evaluationId = o.evaluationId;
    this.libelle = o.libelle;
    this.lecture = o.lecture;
  }

  lireVue = () => this.vue;
  abonner = (f: () => void) => { this.abonnes.add(f); return () => { this.abonnes.delete(f); }; };
  private poser(suite: Partial<VueNotes>) {
    this.vue = { ...this.vue, ...suite };
    this.abonnes.forEach((f) => f());
  }

  get modifiable() { return !this.lecture && !!this.vue.evaluation?.modifiable; }
  private get cle() { return `${this.proprietaire}|${this.evaluationId}`; }
  private get vol() { return vols.get(this.cle); }
  private attente() {
    if (!this.modifiable) return [];
    return this.vue.eleves.filter((e) => {
      const texte = this.vue.textes[e.inscription_id];
      return !e.envoyee && texte !== undefined && (this.douteux.has(e.inscription_id) || !memeNote(texte, e.valeur));
    });
  }
  get enAttente() { return this.attente().length; }

  private garder(changer: (notes: BrouillonNotes['notes']) => BrouillonNotes['notes']) {
    const nom = nomNotes(this.evaluationId);
    // Relu à chaque fois : un autre onglet a pu garder d'autres cases.
    const notes = changer(lireBrouillon<BrouillonNotes>(this.proprietaire, nom)?.notes ?? {});
    ecrireBrouillon(this.proprietaire, nom, Object.keys(notes).length ? { libelle: this.libelle, notes } : null);
  }
  private oublier(ids: (id: number, texte: string) => boolean) {
    if (!notesEnAttente(this.proprietaire, this.evaluationId)) return;
    this.garder((notes) => Object.fromEntries(Object.entries(notes).filter(([id, n]) => !ids(Number(id), n.texte))));
  }

  ouvrir = () => {
    this.ouverte = true;
    window.addEventListener('online', this.reprendre);
    return this.charger();
  };
  /** La page se ferme : dernier envoi tout de suite ; si internet manque, la note reste sur l'appareil. */
  fermer = () => {
    this.ouverte = false;
    window.removeEventListener('online', this.reprendre);
    void this.sauver();
  };
  private reprendre = () => { void this.sauver(); };

  private async charger(delai = PAUSE_MS) {
    while (this.vol) await this.vol;
    const { evaluation, eleves } = (await notesDe(this.evaluationId)).data;
    const gardees = lireBrouillon<BrouillonNotes>(this.proprietaire, nomNotes(this.evaluationId))?.notes ?? {};
    const textes: Record<number, string> = {};
    const ecartees: VueNotes['ecartees'] = [];
    const deja = new Set<number>();
    for (const [cle, { texte, base }] of Object.entries(gardees)) {
      const id = Number(cle);
      const e = eleves.find((x) => x.inscription_id === id);
      if (e && memeNote(texte, e.valeur)) deja.add(id);
      else if (e && !e.envoyee && !this.lecture && evaluation.modifiable && (nombre(e.valeur) === base || (this.douteux.has(id) && nombre(e.valeur) === this.douteux.get(id)))) textes[id] = texte;
      else ecartees.push({ id, nom: e ? `${e.eleve.nom} ${e.eleve.prenom}` : '', texte });
    }
    this.douteux.clear();
    this.oublier((id) => deja.has(id));
    this.poser({ evaluation, eleves, textes, ecartees });
    if (this.enAttente) this.planifier(delai);
  }

  effacerEcartees = () => {
    const ids = new Set(this.vue.ecartees.map((x) => x.id));
    this.oublier((id) => ids.has(id));
    this.poser({ ecartees: [] });
  };

  entrer = (id: number) => { this.focus = id; };
  /** On quitte la case : « 12,00 » déjà enregistré redevient « 12 ». */
  quitter = (id: number) => {
    this.focus = null;
    const e = this.vue.eleves.find((x) => x.inscription_id === id);
    if (e && !this.vol && !this.douteux.has(id) && this.vue.textes[id] !== undefined && memeNote(this.vue.textes[id], e.valeur)) this.retirer((x) => x === id);
  };
  private retirer(ids: (id: number, texte: string) => boolean) {
    this.poser({ textes: Object.fromEntries(Object.entries(this.vue.textes).filter(([id, x]) => !ids(Number(id), x))) });
  }

  changer = (id: number, texte: string) => {
    const e = this.vue.eleves.find((x) => x.inscription_id === id);
    if (!e) return;
    // Même revenue à la valeur connue du serveur, la case repart si l'ancien texte est en route ou sans réponse.
    if (memeNote(texte, e.valeur) && !this.vol && !this.douteux.has(id)) this.oublier((x) => x === id);
    else this.garder((notes) => ({ ...notes, [id]: { texte, base: nombre(e.valeur) } }));
    this.poser({ textes: { ...this.vue.textes, [id]: texte }, ecartees: this.vue.ecartees.filter((x) => x.id !== id) });
    this.planifier(PAUSE_MS);
  };

  private planifier(delai: number) {
    clearTimeout(this.minuteur);
    if (this.ouverte) this.minuteur = setTimeout(this.reprendre, delai);
  }

  /** true : plus rien à enregistrer. false : il reste une note fausse, ou le serveur n'a pas répondu. */
  sauver = async (): Promise<boolean> => {
    clearTimeout(this.minuteur);
    for (;;) {
      if (this.vol) {
        if (!(await this.vol)) return false;
        continue;
      }
      if (this.vue.probleme === 'reseau' && this.enAttente) {
        // Après une coupure, relire d'abord : la note a pu changer sur un autre appareil entre-temps.
        try { await this.charger(); } catch { this.planifier(NOUVEL_ESSAI_MS); return false; }
        this.poser({ probleme: null });
        continue;
      }
      const reste = this.attente();
      const lot = reste.filter((e) => noteValide(this.vue.textes[e.inscription_id], this.vue.evaluation!.note_sur));
      if (lot.length === 0) return reste.length === 0;
      vols.set(this.cle, this.envoyer(lot).finally(() => { vols.delete(this.cle); }));
    }
  };

  private async envoyer(lot: NoteEleve[]): Promise<boolean> {
    const partis = new Map(lot.map((e) => [e.inscription_id, this.vue.textes[e.inscription_id]]));
    this.poser({ envoi: true });
    try {
      const { evaluation, eleves } = (await enregistrerNotes(this.evaluationId, [...partis].map(([id, x]) => {
        const valeur = lire(x);
        return valeur === null ? { inscription_id: id, statut: 'aucune' as const, valeur } : { inscription_id: id, statut: 'saisie' as const, valeur };
      }))).data;
      partis.forEach((_, id) => this.douteux.delete(id));
      this.oublier((id, x) => partis.get(id) === x);
      this.poser({ evaluation, eleves, envoi: false, probleme: null });
      this.retirer((id, x) => partis.get(id) === x && id !== this.focus);
      // Case retapée pendant l'envoi : elle part ensuite, comparée à la nouvelle valeur du serveur.
      for (const e of this.attente()) this.garder((notes) => ({ ...notes, [e.inscription_id]: { texte: notes[e.inscription_id]?.texte ?? this.vue.textes[e.inscription_id], base: nombre(e.valeur) } }));
      return true;
    } catch (x) {
      const statut = x instanceof ErreurApi ? x.statut : 0;
      const passager = statut === 0 || statut === 429 || statut >= 500;
      if (passager) partis.forEach((x, id) => this.douteux.set(id, lire(x)));
      this.poser({ envoi: false, probleme: passager ? 'reseau' : (x as ErreurApi).premier });
      if (passager) this.planifier(NOUVEL_ESSAI_MS);
      // Note envoyée depuis un autre appareil : on relit la feuille, les autres notes peuvent partir.
      if (statut === 409 && this.ouverte) setTimeout(() => { void this.charger(NOUVEL_ESSAI_MS).catch(() => undefined); });
      return false;
    }
  }
}
