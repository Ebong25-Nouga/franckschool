import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useAuth } from '@/auth';
import { ecole, type Mode } from '@/data/demo';
import { etatInitial, isoJour, isoMinute, niveauDe, VERSION_DONNEES, type Absence, type ChangementFrais, type TrancheFrais, type Appel, type AvisParent, type EntreeJournal, type Etat, type Justification, type Operation, type Parametres } from './donnees';

/**
 * « Magasin » de l'espace secrétariat (démonstration, sans serveur).
 * Règle : toute action qui change une donnée écrit une ligne dans le journal.
 * La secrétaire ne peut ni modifier ni effacer une ligne du journal : aucune fonction ne le permet.
 */
const CLE = 'fs.secretariat';

type AvecId = { id: number };
type Collection = { [K in keyof Etat]: Etat[K] extends AvecId[] ? K : never }[keyof Etat];
type Element<K extends Collection> = Etat[K] extends (infer T)[] ? T : never;
export type Trace = Pick<EntreeJournal, 'module' | 'element' | 'elementId' | 'avant' | 'apres' | 'motif'> & { operation: string };

interface Api {
  etat: Etat;
  utilisateur: string;
  journaliser: (tv: Trace) => void;
  ajouter: <K extends Collection>(cle: K, item: Omit<Element<K>, 'id'>, tv: Trace) => number;
  modifier: <K extends Collection>(cle: K, id: number, patch: Partial<Element<K>>, tv: Trace) => void;
  /** Retrait réel, réservé aux données non historiques (cours et pauses d'emploi du temps). La trace reste au journal. */
  enlever: (cle: 'creneaux' | 'pauses', id: number, tv: Trace) => void;
  /** Masquage ou suppression logique : l'élément reste en base, l'administrateur le voit et peut le restaurer. */
  retirer: <K extends Collection>(cle: K, id: number, mode: 'masque' | 'supprime', motif: string, tv: Omit<Trace, 'operation' | 'motif'>) => void;
  /** Restauration par l'administrateur d'un élément masqué ou supprimé (motif obligatoire, tracé). */
  restaurer: <K extends Collection>(cle: K, id: number, motif: string, tv: Omit<Trace, 'operation' | 'motif'>) => void;
  majParametres: (p: Parametres, tv: Trace) => void;
  encaisser: (p: { eleveId: number; libelle: string; montant: number; mode: Mode; reference?: string }) => Operation;
  annulerOperation: (id: number, motif: string) => void;
  depenser: (p: { libelle: string; categorie: string; beneficiaire: string; montant: number; mode: Mode; reference?: string; justificatif: string }) => Operation;
  executerRemboursement: (id: number, mode: Mode) => void;
  /** Générer puis publier les bulletins d'une classe pour une période. */
  etatBulletins: (classe: string, periode: string, statut: 'genere' | 'publie') => void;
  /**
   * Appel d'un cours par son enseignant (décision 038) : crée ou corrige l'appel,
   * et tient à jour les absences et retards envoyés à la secrétaire. Une seule ligne au journal.
   */
  enregistrerAppel: (a: Omit<Appel, 'id' | 'valideLe' | 'modifieLe'>, quand: string) => void;
  /** Message aux parents d'un élève ou d'une classe (notification ; SMS si l'école l'a activé). */
  avertirParents: (a: Omit<AvisParent, 'id' | 'quand'>) => void;
  /**
   * La salle d'un cours est celle de sa classe (décision 077) : quand la salle de la classe change,
   * ses cours suivent. Pas de ligne au journal : la modification de la classe y est déjà.
   */
  salleDesCours: (classe: string, salle: string) => void;
  /** Le parent envoie une justification : l'absence passe « en attente » de vérification. */
  justifierParParent: (absenceId: number, j: Pick<Justification, 'motif' | 'message' | 'fichier'>) => void;
  /** La secrétaire accepte ou refuse la justification d'un parent ; le parent est prévenu. */
  traiterJustification: (id: number, decision: 'acceptee' | 'refusee', motifRefus?: string) => void;
  /**
   * L'administration de l'école change le prix d'un niveau ou ses tranches (étape 5a, décision 084).
   * Le montant dû des élèves du niveau suit ; l'argent déjà payé ne bouge pas ; les parents sont prévenus.
   */
  fixerFrais: (niveau: string, total: number, tranches: TrancheFrais[], motif?: string) => void;
  numeroDocument: (prefixe: string) => string;
  reinitialiser: () => void;
}

const Ctx = createContext<Api>(null!);

function charger(): Etat {
  try {
    const v = localStorage.getItem(CLE);
    if (v) {
      const e = JSON.parse(v) as Etat;
      if (e.version === VERSION_DONNEES) return e;
    }
  } catch {
    /* stockage indisponible ou données anciennes : on repart des données d'exemple */
  }
  return etatInitial();
}

const prochainId = (l: AvecId[]) => l.reduce((m, x) => Math.max(m, x.id), 0) + 1;

export function SecretariatProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const utilisateur = session?.nom ?? 'Inconnu';
  const role = session?.espace === 'admin' ? 'Administrateur' : session?.espace === 'prof' ? 'Enseignant' : session?.espace === 'parent' ? 'Parent' : 'Secrétaire';
  const [etat, setEtat] = useState<Etat>(charger);
  // Copie toujours à jour (mise à jour par appliquer), pour calculer un identifiant de façon synchrone
  const ref = useRef(etat);

  useEffect(() => {
    try {
      localStorage.setItem(CLE, JSON.stringify(etat));
    } catch {
      /* rien : les données restent en mémoire */
    }
  }, [etat]);

  const ligne = useCallback(
    (e: Etat, tv: Trace): EntreeJournal => ({ id: prochainId(e.journal), quand: isoMinute(new Date()), utilisateur, role, etablissement: ecole.court, ...tv }),
    [utilisateur, role],
  );

  const appliquer = useCallback(
    (f: (e: Etat) => Etat, tv?: Trace) => {
      const suivant = f(ref.current);
      const final = tv ? { ...suivant, journal: [ligne(suivant, tv), ...suivant.journal] } : suivant;
      ref.current = final;
      setEtat(final);
    },
    [ligne],
  );

  const api = useMemo<Api>(() => {
    const numeroOp = (e: Etat) => `TR-${String(470 + prochainId(e.operations)).padStart(6, '0')}`;
    return {
      etat,
      utilisateur,
      journaliser: (tv) => appliquer((e) => e, tv),
      ajouter: (cle, item, tv) => {
        const id = prochainId(ref.current[cle] as AvecId[]);
        appliquer((e) => ({ ...e, [cle]: [{ ...item, id }, ...(e[cle] as AvecId[])] }), { ...tv, elementId: id });
        return id;
      },
      modifier: (cle, id, patch, tv) => appliquer((e) => ({ ...e, [cle]: (e[cle] as AvecId[]).map((x) => (x.id === id ? { ...x, ...patch } : x)) }), { ...tv, elementId: id }),
      enlever: (cle, id, tv) => appliquer((e) => ({ ...e, [cle]: (e[cle] as AvecId[]).filter((x) => x.id !== id) }), { ...tv, elementId: id }),
      retirer: (cle, id, mode, motif, tv) =>
        appliquer(
          (e) => ({ ...e, [cle]: (e[cle] as AvecId[]).map((x) => (x.id === id ? { ...x, etat: mode, motifRetrait: motif, retirePar: utilisateur, retireLe: isoMinute(new Date()) } : x)) }),
          { ...tv, elementId: id, motif, operation: mode === 'masque' ? 'Masquage' : 'Suppression' },
        ),
      restaurer: (cle, id, motif, tv) =>
        appliquer(
          (e) => ({ ...e, [cle]: (e[cle] as AvecId[]).map((x) => (x.id === id ? { ...x, etat: 'actif', motifRetrait: undefined, retirePar: undefined, retireLe: undefined } : x)) }),
          { ...tv, elementId: id, motif, operation: 'Restauration' },
        ),
      majParametres: (p, tv) => appliquer((e) => ({ ...e, parametres: p }), tv),
      encaisser: ({ eleveId, libelle, montant, mode, reference }) => {
        const e0 = ref.current;
        const el = e0.eleves.find((x) => x.id === eleveId)!;
        const op: Operation = { id: prochainId(e0.operations), numero: numeroOp(e0), date: isoMinute(new Date()), type: 'recette', libelle, eleveId, eleve: `${el.nom} ${el.prenom}`, classe: el.classe, mode, montant, auteur: utilisateur, reference: reference || undefined };
        appliquer(
          (e) => ({ ...e, operations: [op, ...e.operations], eleves: e.eleves.map((x) => (x.id === eleveId ? { ...x, paye: x.paye + montant } : x)) }),
          { operation: 'Encaissement', module: 'Caisse', element: `${op.numero} · ${montant.toLocaleString('fr-FR')} FCFA · ${op.eleve}`, elementId: op.id, apres: `${libelle}, ${mode}${reference ? `, réf. ${reference}` : ''}` },
        );
        return op;
      },
      annulerOperation: (id, motif) => {
        const e0 = ref.current;
        const orig = e0.operations.find((o) => o.id === id)!;
        const inverse: Operation = { ...orig, id: prochainId(e0.operations), numero: numeroOp(e0), date: isoMinute(new Date()), type: 'annulation', libelle: `Annulation de ${orig.numero}`, montant: orig.montant, auteur: utilisateur, origine: orig.numero, annulee: undefined, reference: undefined };
        appliquer(
          (e) => ({
            ...e,
            operations: [inverse, ...e.operations.map((o) => (o.id === id ? { ...o, annulee: { par: utilisateur, le: inverse.date, motif, numero: inverse.numero } } : o))],
            eleves: orig.type === 'recette' && orig.eleveId ? e.eleves.map((x) => (x.id === orig.eleveId ? { ...x, paye: Math.max(0, x.paye - orig.montant) } : x)) : e.eleves,
          }),
          { operation: 'Annulation', module: 'Caisse', element: `${orig.numero} annulée par ${inverse.numero}`, elementId: orig.id, avant: `${orig.libelle}, ${orig.montant.toLocaleString('fr-FR')} FCFA`, apres: 'Écriture inverse enregistrée', motif },
        );
      },
      depenser: (p) => {
        const e0 = ref.current;
        const op: Operation = { id: prochainId(e0.operations), numero: numeroOp(e0), date: isoMinute(new Date()), type: 'depense', auteur: utilisateur, ...p, reference: p.reference || undefined };
        appliquer((e) => ({ ...e, operations: [op, ...e.operations] }), { operation: 'Dépense', module: 'Dépenses', element: `${op.numero} · ${p.montant.toLocaleString('fr-FR')} FCFA · ${p.libelle}`, elementId: op.id, apres: `${p.categorie}, ${p.beneficiaire}, justificatif ${p.justificatif}` });
        return op;
      },
      executerRemboursement: (id, mode) => {
        const e0 = ref.current;
        const d = e0.remboursements.find((x) => x.id === id)!;
        const op: Operation = { id: prochainId(e0.operations), numero: numeroOp(e0), date: isoMinute(new Date()), type: 'remboursement', libelle: `Remboursement : ${d.motif}`, eleveId: d.eleveId, eleve: d.eleve, classe: d.classe, mode, montant: d.montant, auteur: utilisateur, origine: d.paiement };
        appliquer(
          (e) => ({
            ...e,
            operations: [op, ...e.operations],
            remboursements: e.remboursements.map((x) => (x.id === id ? { ...x, statut: 'executee', executeLe: op.date } : x)),
            eleves: e.eleves.map((x) => (x.id === d.eleveId ? { ...x, paye: Math.max(0, x.paye - d.montant) } : x)),
          }),
          { operation: 'Exécution', module: 'Remboursements', element: `${op.numero} · ${d.montant.toLocaleString('fr-FR')} FCFA · ${d.eleve}`, elementId: id, avant: 'Approuvée', apres: `Exécutée (${mode})` },
        );
      },
      etatBulletins: (classe, periode, statut) =>
        appliquer((e) => ({ ...e, bulletins: { ...e.bulletins, [`${classe}|${periode}`]: { statut, le: isoMinute(new Date()), par: utilisateur } } }), {
          operation: statut === 'genere' ? 'Génération' : 'Publication aux parents',
          module: 'Bulletins',
          element: `Bulletins ${classe}, ${periode}`,
        }),
      enregistrerAppel: (a, quand) => {
        const e0 = ref.current;
        const ancien = e0.appels.find((x) => x.creneauId === a.creneauId && x.date === a.date);
        const id = ancien?.id ?? prochainId(e0.appels);
        const appel: Appel = ancien ? { ...ancien, ...a, modifieLe: quand } : { ...a, id, valideLe: quand };
        const nbA = a.signales.filter((s) => s.statut === 'absent').length;
        const nbR = a.signales.length - nbA;
        appliquer(
          (e) => {
            let idAbs = prochainId(e.absences);
            const liees = e.absences.filter((x) => x.appelId === id && x.etat === 'actif');
            const absences = e.absences.map((x): Absence => {
              if (x.appelId !== id || x.etat !== 'actif') return x;
              const s = a.signales.find((y) => y.eleveId === x.eleveId);
              // Élève finalement présent : suppression logique, l'administrateur la voit encore
              if (!s) return { ...x, etat: 'supprime', motifRetrait: 'Appel corrigé par l’enseignant', retirePar: utilisateur, retireLe: isoMinute(new Date()) };
              return { ...x, type: s.statut === 'retard' ? 'retard' : 'absence', duree: s.minutes ? `${s.minutes} min` : undefined };
            });
            const nouvelles: Absence[] = a.signales
              .filter((s) => !liees.some((x) => x.eleveId === s.eleveId))
              .map((s) => ({ id: idAbs++, eleveId: s.eleveId, type: s.statut === 'retard' ? 'retard' : 'absence', date: a.date, creneau: a.plage, matiere: a.matiere, duree: s.minutes ? `${s.minutes} min` : undefined, statut: 'non_justifiee', auteur: utilisateur, appelId: id, etat: 'actif' }));
            // Les parents des élèves signalés sont prévenus aussitôt (notification, SMS si l'école l'a activé)
            let idAvis = prochainId(e.avisParents);
            const quandAvis = isoMinute(new Date());
            const avis: AvisParent[] = nouvelles.map((x) => {
              const el = e.eleves.find((y) => y.id === x.eleveId);
              const debut = a.plage.split(' – ')[0];
              return {
                id: idAvis++, quand: quandAvis, type: 'absence', eleveId: x.eleveId,
                titre: x.type === 'retard' ? 'Retard signalé' : 'Absence signalée',
                texte: x.type === 'retard' ? `${el?.prenom ?? 'Votre enfant'} est arrivé${el?.sexe === 'F' ? 'e' : ''} avec ${x.duree} de retard au cours de ${a.matiere} (${debut}).` : `${el?.prenom ?? 'Votre enfant'} est absent${el?.sexe === 'F' ? 'e' : ''} au cours de ${a.matiere} (${a.plage}). Signalé par ${a.prof}.`,
                lien: '/parent/presences',
              };
            });
            return { ...e, appels: ancien ? e.appels.map((x) => (x.id === id ? appel : x)) : [appel, ...e.appels], absences: [...nouvelles, ...absences], avisParents: [...avis, ...e.avisParents] };
          },
          {
            operation: ancien ? 'Correction de l’appel' : 'Appel',
            module: 'Appels',
            element: `${a.classe} · ${a.matiere} · ${a.date} ${a.plage}`,
            elementId: id,
            avant: ancien ? `${ancien.signales.filter((s) => s.statut === 'absent').length} absent(s), ${ancien.signales.filter((s) => s.statut === 'retard').length} retard(s)` : undefined,
            apres: `${a.effectif - a.signales.length} présent(s), ${nbA} absent(s), ${nbR} retard(s)`,
          },
        );
      },
      fixerFrais: (niveau, total, tranches, motif) => {
        const e0 = ref.current;
        const f = e0.frais.find((x) => x.niveau === niveau);
        if (!f) return;
        const quand = isoMinute(new Date());
        const fr = (n: number) => `${n.toLocaleString('fr-FR')} FCFA`;
        const changement: ChangementFrais = { quand, par: utilisateur, totalAvant: f.total, totalApres: total, tranchesAvant: f.tranches.length, tranchesApres: tranches.length, motif: motif || undefined };
        const prixChange = total !== f.total;
        const titre = prixChange ? 'Frais de scolarité modifiés' : 'Échéancier modifié';
        const texte = prixChange
          ? `La scolarité de ${niveau} passe de ${fr(f.total)} à ${fr(total)} pour l’année. L’argent déjà payé reste compté ; le reste à payer et les tranches sont à jour dans « Paiements ».`
          : `Les tranches de la scolarité de ${niveau} ont changé (montants ou dates). Le prix de l’année reste ${fr(total)}. Voir « Paiements ».`;
        let idAvis = prochainId(e0.avisParents);
        const avis: AvisParent[] = e0.classes
          .filter((c) => c.etat === 'actif' && niveauDe(c.nom) === niveau)
          .map((c) => ({ id: idAvis++, quand, type: 'frais', classe: c.nom, titre, texte, lien: '/parent/paiements' }));
        appliquer(
          (e) => ({
            ...e,
            frais: e.frais.map((x) => (x.id === f.id ? { ...x, total, tranches, historique: [changement, ...x.historique] } : x)),
            eleves: e.eleves.map((el) => (niveauDe(el.classe) === niveau ? { ...el, du: total } : el)),
            avisParents: [...avis, ...e.avisParents],
          }),
          { operation: 'Modification', module: 'Frais de scolarité', element: `Scolarité ${niveau}`, elementId: f.id, avant: `${fr(f.total)}, ${f.tranches.length} tranche(s)`, apres: `${fr(total)}, ${tranches.length} tranche(s)`, motif: motif || undefined },
        );
      },
      avertirParents: (a) => appliquer((e) => ({ ...e, avisParents: [{ ...a, id: prochainId(e.avisParents), quand: isoMinute(new Date()) }, ...e.avisParents] })),
      salleDesCours: (classe, salle) => appliquer((e) => ({ ...e, creneaux: e.creneaux.map((c) => (c.classe === classe ? { ...c, salle } : c)) })),
      justifierParParent: (absenceId, j) => {
        const e0 = ref.current;
        const abs = e0.absences.find((x) => x.id === absenceId);
        const el = abs && e0.eleves.find((x) => x.id === abs.eleveId);
        if (!abs || !el) return;
        const nouvelle: Justification = { id: prochainId(e0.justifications), absenceId, eleveId: abs.eleveId, parent: utilisateur, envoyeLe: isoMinute(new Date()), statut: 'en_attente', ...j };
        appliquer(
          (e) => ({ ...e, justifications: [nouvelle, ...e.justifications], absences: e.absences.map((x) => (x.id === absenceId ? { ...x, statut: 'en_attente', motif: j.motif } : x)) }),
          { operation: 'Justification envoyée par le parent', module: 'Absences', element: `${el.nom} ${el.prenom} (${el.classe}), ${abs.date} ${abs.creneau}`, elementId: absenceId, avant: 'Non justifiée', apres: `En attente : ${j.motif}${j.fichier ? `, pièce jointe ${j.fichier.nom}` : ''}` },
        );
      },
      traiterJustification: (id, decision, motifRefus) => {
        const e0 = ref.current;
        const j = e0.justifications.find((x) => x.id === id);
        const abs = j && e0.absences.find((x) => x.id === j.absenceId);
        const el = j && e0.eleves.find((x) => x.id === j.eleveId);
        if (!j || !abs || !el) return;
        const quand = isoMinute(new Date());
        const quoi = abs.type === 'retard' ? 'du retard' : 'de l’absence';
        const avis: AvisParent = {
          id: prochainId(e0.avisParents), quand, type: 'justification', eleveId: j.eleveId,
          titre: decision === 'acceptee' ? 'Justification acceptée' : 'Justification refusée',
          texte: decision === 'acceptee' ? `L’école a accepté la justification ${quoi} de ${el.prenom} (${abs.matiere !== '—' ? abs.matiere : abs.creneau}).` : `L’école a refusé la justification ${quoi} de ${el.prenom} : ${motifRefus}`,
          lien: '/parent/presences',
        };
        appliquer(
          (e) => ({
            ...e,
            justifications: e.justifications.map((x) => (x.id === id ? { ...x, statut: decision, traiteePar: utilisateur, traiteeLe: quand, motifRefus: decision === 'refusee' ? motifRefus : undefined } : x)),
            absences: e.absences.map((x) => (x.id === j.absenceId ? { ...x, statut: decision === 'acceptee' ? 'justifiee' : 'non_justifiee', motif: decision === 'acceptee' ? j.motif : undefined } : x)),
            avisParents: [avis, ...e.avisParents],
          }),
          { operation: decision === 'acceptee' ? 'Justification acceptée' : 'Justification refusée', module: 'Absences', element: `${el.nom} ${el.prenom} (${el.classe}), ${abs.date} ${abs.creneau}`, elementId: abs.id, avant: 'En attente', apres: decision === 'acceptee' ? `Justifiée : ${j.motif}` : 'Non justifiée', motif: motifRefus },
        );
      },
      numeroDocument: (prefixe) => `${prefixe}-${new Date().getFullYear()}-${String(prochainId(ref.current.documents) + 40).padStart(4, '0')}`,
      reinitialiser: () => {
        const e = etatInitial();
        ref.current = e;
        setEtat(e);
      },
    };
  }, [etat, utilisateur, appliquer]);

  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export const useSecretariat = () => useContext(Ctx);

/* ---------- Sélecteurs utiles ---------- */
export const visibles = <T extends { etat: string }>(l: T[]) => l.filter((x) => x.etat === 'actif');
export const aujourdhui = () => isoJour(new Date());
