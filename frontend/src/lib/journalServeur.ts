/**
 * Journal lu sur le serveur Laravel (table journal_activites, décision 085).
 * Une ligne = une action : « Jean MANGA · Modification · 4e : 150 000 → 160 000 FCFA ».
 * Le journal ne se modifie pas et ne s'efface pas : on ne fait que le lire.
 */
import { useEffect, useState } from 'react';
import { api, ErreurApi } from './api';
import type { Categorie, Evenement } from './journal';
import type { EntreeJournal } from '../pages/secretariat/donnees';
import { t } from '@/lib/langue';

export interface LigneJournalServeur {
  id: number;
  quand: string;
  ecole: { id: number; nom: string } | null;
  auteur: string;
  action: string;
  module: string;
  description: string;
  details: Record<string, unknown> | null;
  adresse_ip?: string | null;
}

interface PageJournal {
  data: LigneJournalServeur[];
  meta: { total: number; page: number; par_page: number };
}

/** On lit au plus 4 pages de 50 lignes (les 200 dernières actions). */
const PAGES_MAX = 4;

export const OPERATIONS: Record<string, string> = {
  creation: 'Création',
  modification: 'Modification',
  encaissement: 'Encaissement',
  annulation: 'Annulation',
  connexion: 'Connexion',
  suppression: 'Suppression',
  restauration: 'Restauration',
  consultation: 'Consultation',
};

const fcfa = (n: number) => `${n.toLocaleString('fr-FR')} FCFA`;

/** « avant » ou « après » d'une ligne, en texte court : « 150 000 FCFA » ou « payé 60 000 FCFA ». */
function valeur(v: unknown): string | undefined {
  if (v === null || v === undefined || typeof v !== 'object') return undefined;
  const o = v as { total?: unknown; paye?: unknown };
  if (typeof o.total === 'number') return fcfa(o.total);
  if (typeof o.paye === 'number') return `payé ${fcfa(o.paye)}`;
  return undefined;
}

const texte = (v: unknown) => (typeof v === 'string' && v.trim() !== '' ? v : undefined);

export function versEntreeJournal(l: LigneJournalServeur): EntreeJournal {
  return {
    id: l.id,
    quand: l.quand,
    utilisateur: l.auteur,
    role: '—',
    etablissement: l.ecole?.nom ?? 'Plateforme',
    operation: OPERATIONS[l.action] ?? l.action,
    module: l.module,
    element: l.description,
    avant: valeur(l.details?.avant),
    apres: valeur(l.details?.apres),
    motif: texte(l.details?.motif),
  };
}

const CATEGORIE: Record<string, Categorie> = { 'Frais de scolarité': 'paiement', Caisse: 'paiement' };

export function versEvenement(l: LigneJournalServeur): Evenement {
  const e = versEntreeJournal(l);
  const infos: [string, string][] = [['Module', l.module]];
  if (e.avant) infos.push(['Avant', e.avant]);
  if (e.apres) infos.push(['Après', e.apres]);
  if (e.motif) infos.push(['Motif', e.motif]);
  const reference = texte(l.details?.reference);
  if (reference) infos.push(['Référence', reference]);
  if (l.adresse_ip) infos.push(['Adresse IP', l.adresse_ip]);
  return {
    id: `J-${l.id}`,
    quand: l.quand,
    auteur: l.auteur,
    role: '—',
    ecole: e.etablissement,
    categorie: l.action === 'connexion' ? 'connexion' : (CATEGORIE[l.module] ?? 'parametre'),
    action: `${e.operation} · ${l.module}`,
    detail: l.description,
    sensible: l.action === 'modification' || l.action === 'annulation' || l.action === 'suppression',
    infos,
  };
}

/** Lit les dernières lignes du journal (école : ecole('/journal'), plateforme : '/plateforme/journal'). */
export function useJournalServeur(chemin: string, actif: boolean) {
  const [lignes, setLignes] = useState<LigneJournalServeur[]>([]);
  const [chargement, setChargement] = useState(actif);
  const [erreur, setErreur] = useState('');
  const [total, setTotal] = useState(0);

  useEffect(() => {
    if (!actif) return;
    let annule = false;
    (async () => {
      setChargement(true);
      setErreur('');
      try {
        const toutes: LigneJournalServeur[] = [];
        let nombre = 0;
        for (let page = 1; page <= PAGES_MAX; page++) {
          const r = await api<PageJournal>(`${chemin}?page=${page}`);
          toutes.push(...r.data);
          nombre = r.meta.total;
          if (page * r.meta.par_page >= r.meta.total) break;
        }
        if (!annule) {
          setLignes(toutes);
          setTotal(nombre);
        }
      } catch (e) {
        if (!annule) setErreur(e instanceof ErreurApi ? t(e.premier) : t('Le journal n’a pas pu être chargé.'));
      } finally {
        if (!annule) setChargement(false);
      }
    })();
    return () => {
      annule = true;
    };
  }, [chemin, actif]);

  /** Phrase à montrer quand le journal a plus de lignes que ce qui est chargé, sinon ''. */
  const tronque = total > lignes.length ? `Affichage des ${lignes.length} dernières actions sur ${total.toLocaleString('fr-FR')}.` : '';
  return { lignes, chargement, erreur, tronque };
}
