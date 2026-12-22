import { localeDates } from '../../lib/langue';
import clsx from 'clsx';
import { ArrowDown, ArrowUp, ArrowUpRight, Bot, CalendarClock, Check, Copy, Download, FileSpreadsheet, FileText, Image as ImageIcon, Inbox, Lock, Menu, MessageSquare, MoreHorizontal, Paperclip, PenLine, Pencil, Plus, Search, SendHorizontal, ShieldCheck, Sparkles, SquarePen, Trash2, Wallet, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Feuille, useToast } from '@/components/kit';
import { t } from '@/lib/langue';

/*
 * Fenêtre de discussion avec l'assistant IA, commune à la secrétaire et au Super Administrateur
 * (décisions 044 et 046) : discussions enregistrées, fichiers joints, confirmation avant chaque demande.
 * Chaque espace fournit ses réponses (preparer), son compteur et ce qui se passe à la confirmation.
 */

export interface Fichier { nom: string; taille: number }
export interface Tableau { colonnes: string[]; lignes: string[][]; total?: string }
export interface Reponse {
  intro: string;
  tableau?: Tableau;
  brouillon?: string;
  fin?: string;
  sources?: string;
  /** Questions proposées pour continuer (1 ou 2), adaptées à la réponse */
  suites?: { label: string; question: string }[];
  /** Page à ouvrir */
  lien?: { label: string; to: string };
}
export interface Message { id: number; role: 'moi' | 'ia'; texte?: string; fichiers?: Fichier[]; reponse?: Reponse; quand: string }
export interface Conversation { id: number; titre: string; maj: string; messages: Message[] }
/** « reponse » : calculée d'avance (démonstration). En mode serveur, elle vient de « repondre ». */
export interface Preparation { plan: string[]; reponse?: Reponse }
export interface Suggestion { categorie: string; question: string }

interface Stock { v: number; conversations: Conversation[] }
interface Attente extends Preparation { texte: string; fichiers: Fichier[] }

const TAILLE_MAX = 10 * 1024 * 1024;
const FORMATS = '.pdf,.doc,.docx,.xls,.xlsx,.csv,.png,.jpg,.jpeg';

const heure = () => new Date().toISOString();
const heureOuJour = (iso: string) => {
  const d = new Date(iso);
  return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString(localeDates(), { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString(localeDates(), { weekday: 'short', day: '2-digit', month: '2-digit' });
};
const taille = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} Ko` : `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`);

/** Gras simple : **texte** */
const riche = (s: string) => s.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith('**') ? <b key={i} className="font-semibold text-encre">{p.slice(2, -2)}</b> : p));

function IconeFichier({ nom }: { nom: string }) {
  const ext = nom.split('.').pop()?.toLowerCase() ?? '';
  const [Ic, ton] = /xls|csv/.test(ext) ? [FileSpreadsheet, 'bg-valide text-white'] : /png|jpe?g/.test(ext) ? [ImageIcon, 'bg-feutre text-encre'] : [FileText, ext === 'pdf' ? 'bg-stylo text-white' : 'bg-brand-700 text-white'];
  return <span className={clsx('grid size-9 shrink-0 place-items-center rounded-[9px]', ton)}><Ic className="size-4" aria-hidden /></span>;
}

function CarteFichier({ f, onRetirer }: { f: Fichier; onRetirer?: () => void }) {
  return (
    <div className="flex max-w-full min-w-0 items-center gap-2.5 rounded-xl bg-white py-2 pl-2.5 pr-2 ring-1 ring-papier-ligne">
      <IconeFichier nom={f.nom} />
      <span className="min-w-0"><span className="block truncate text-[13.5px] font-semibold text-encre">{t(f.nom)}</span><span className="text-xs text-encre-doux">{taille(f.taille)}</span></span>
      {onRetirer && <button type="button" onClick={onRetirer} aria-label={t('Retirer {nom}', { nom: f.nom })} className="ml-1 grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-encre-doux hover:bg-papier"><X className="size-4" aria-hidden /></button>}
    </div>
  );
}

function BulleIA({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-2.5 sm:gap-3">
      <span className="hidden size-8 shrink-0 place-items-center rounded-[10px] bg-gradient-to-br from-brand-700 to-brand-500 text-white lg:grid"><Bot className="size-4" aria-hidden /></span>
      <div className="min-w-0 flex-1 text-[15px] leading-relaxed text-encre-doux lg:max-w-[85%] lg:text-[14.5px]">
        <p className="mb-1.5 flex items-center gap-1.5 text-[12.5px] font-semibold text-encre-doux lg:hidden" aria-hidden>
          <span className="grid size-[22px] place-items-center rounded-[7px] bg-gradient-to-br from-brand-700 to-brand-500 text-white"><Sparkles className="size-3" /></span>{t('Assistant')}
        </p>
        {children}
      </div>
    </div>
  );
}

/** Couleur d'une pastille de délai (« échue depuis 2 j », « dans 13 j ») */
function tonDelai(v: string) {
  if (/échu|retard|expir/i.test(v)) return 'bg-stylo-50 text-stylo-700';
  const n = /dans (\d+) ?j/i.exec(v);
  if (n) return +n[1] <= 15 ? 'bg-orange-50 text-orange' : 'bg-papier text-encre-doux';
  return null;
}

/** Bouton d'action compact sous une réponse (mobile et tablette) */
function Puce({ icon: Ic, children, onClick, fort }: { icon?: typeof Copy; children: ReactNode; onClick: () => void; fort?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={clsx('inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold transition-colors', fort ? 'bg-brand-50 text-brand-800 hover:bg-brand-100' : 'bg-papier text-encre-doux hover:bg-papier-2 hover:text-encre')}>
      {Ic && <Ic className="size-3.5" aria-hidden />}
      {children}
    </button>
  );
}

/** Colonne de chiffres (montants, nombres) : alignée à droite */
const estChiffre = (v: string) => /^[\d\s\u202f\u00a0.,/%+-]+(FCFA|\$|h|j)?$/i.test(v.trim()) || /FCFA|\$$/.test(v);
const colonnesChiffres = (tv: Tableau) => tv.colonnes.map((_, j) => j > 0 && tv.lignes.length > 0 && tv.lignes.every((l) => estChiffre(l[j] ?? '')));

/** Télécharge le tableau en CSV (ouvert directement par Excel : séparateur « ; », accents conservés). */
function telechargerTableau(tv: Tableau, titre: string) {
  // Un nom qui commence par « = » ou « + » serait exécuté par Excel comme une formule : l'apostrophe le garde en texte.
  const cell = (v: string) => `"${v.replace(/\*\*/g, '').replace(/^(?=[=+\-@\t\r])/, "'").replace(/"/g, '""')}"`;
  const csv = '\ufeff' + [tv.colonnes, ...tv.lignes].map((l) => l.map(cell).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${titre.replace(/[^\p{L}\p{N} -]/gu, '').trim().slice(0, 50) || 'tableau'}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function VueReponse({ r, titre, onQuestion }: { r: Reponse; titre: string; onQuestion: (q: string) => void }) {
  const toast = useToast();
  const nav = useNavigate();
  const [copie, setCopie] = useState(false);
  const texteCopie = [r.intro, r.tableau && [r.tableau.colonnes.join(' · '), ...r.tableau.lignes.map((l) => l.join(' · '))].join('\n'), r.brouillon, r.fin].filter(Boolean).join('\n\n').replace(/\*\*/g, '');
  const copier = async () => {
    try {
      await navigator.clipboard.writeText(texteCopie);
      setCopie(true);
      setTimeout(() => setCopie(false), 1500);
    } catch {
      toast(t('Copie impossible sur cet appareil. Sélectionnez le texte à la main.'));
    }
  };
  const droite = r.tableau ? colonnesChiffres(r.tableau) : [];
  return (
    <BulleIA>
      <p className="text-encre">{riche(r.intro)}</p>
      {r.tableau && (
        <div className="mt-2.5 overflow-hidden rounded-[14px] ring-1 ring-papier-ligne lg:rounded-xl">
          <table className="hidden w-full text-left text-[13.5px] lg:table">
            <thead className="bg-papier text-xs text-encre-doux"><tr>{r.tableau.colonnes.map((c, i) => <th key={c} className={clsx('px-3 py-2 font-semibold', droite[i] && 'text-right')}>{t(c)}</th>)}</tr></thead>
            <tbody>{r.tableau.lignes.map((l, i) => <tr key={i} className="border-t border-papier-ligne">{l.map((c, j) => <td key={j} className={clsx('px-3 py-2', j === 0 ? 'font-semibold text-encre' : 'chiffres', (droite[j] || (j > 0 && j === l.length - 1)) && 'whitespace-nowrap', droite[j] && 'text-right')}>{t(c)}</td>)}</tr>)}</tbody>
          </table>
          <ul className="divide-y divide-papier-ligne lg:hidden">
            {r.tableau.lignes.map((l, i) => {
              const fin = l[l.length - 1];
              const ton = l.length > 1 ? tonDelai(fin) : null;
              const milieu = l.slice(1, -1).map((v, k) => (droite[k + 1] ? `${r.tableau!.colonnes[k + 1]} : ${v}` : v)).join(' · ');
              return (
                <li key={i} className="flex items-center justify-between gap-3 px-3 py-2.5">
                  <span className="min-w-0">
                    <span className="block text-[14px] font-semibold leading-snug text-encre">{t(l[0])}</span>
                    {(milieu || ton) && <span className="mt-0.5 block text-[12.5px] leading-snug">{ton ? [milieu, fin.replace(/\s*·.*$/, '')].filter(Boolean).join(' · ') : t(milieu)}</span>}
                  </span>
                  {l.length > 1 && (ton
                    ? <span className={clsx('shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 text-[11.5px] font-semibold', ton)}>{fin.includes('·') ? fin.split('·').pop()!.trim() : t(fin)}</span>
                    : <span className="max-w-[45%] shrink-0 text-right"><b className="block text-[13px] font-semibold text-encre chiffres">{t(fin)}</b>{droite[l.length - 1] && l.length > 2 && <span className="block text-[11.5px] text-encre-pale">{t(r.tableau!.colonnes[l.length - 1])}</span>}</span>)}
                </li>
              );
            })}
          </ul>
          {r.tableau.total && <p className="border-t border-papier-ligne bg-papier px-3 py-2 text-[13px]">{t(r.tableau.total)}</p>}
        </div>
      )}
      {r.brouillon && <div className="mt-2.5 whitespace-pre-line rounded-xl bg-papier px-3.5 py-3 text-[14px] text-encre ring-1 ring-papier-ligne">{t(r.brouillon)}</div>}
      {r.fin && <p className="mt-2.5">{riche(r.fin)}</p>}
      {r.sources && <p className="mt-2 text-xs text-encre-pale">{t('Sources :')} {t(r.sources)}</p>}
      <div className="mt-2.5 hidden flex-wrap gap-1.5 lg:flex">
        <Button size="sm" variant="secondary" icon={copie ? Check : Copy} onClick={copier}>{copie ? t('Copié') : t('Copier')}</Button>
        {r.tableau && <Button size="sm" variant="secondary" icon={Download} onClick={() => telechargerTableau(r.tableau!, titre)}>{t('Télécharger en Excel')}</Button>}
        {r.lien && <Button size="sm" variant="secondary" iconRight={ArrowUpRight} onClick={() => nav(r.lien!.to)}>{t(r.lien.label)}</Button>}
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5 lg:hidden">
        <Puce icon={copie ? Check : Copy} onClick={copier}>{copie ? t('Copié') : t('Copier')}</Puce>
        {r.tableau && <Puce icon={Download} onClick={() => telechargerTableau(r.tableau!, titre)}>{t('Excel')}</Puce>}
        {r.lien && <Puce icon={ArrowUpRight} onClick={() => nav(r.lien!.to)}>{t(r.lien.label)}</Puce>}
      </div>
      {r.suites && r.suites.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5" aria-label={t('Questions de suite')}>
          {r.suites.map((x) => <Puce key={x.question} icon={Sparkles} fort onClick={() => onQuestion(x.question)}>{t(x.label)}</Puce>)}
        </div>
      )}
    </BulleIA>
  );
}

/** Icône d'une suggestion selon son sujet */
function iconeSuggestion(s: string) {
  if (/échéance|retard|absence|aujourd/i.test(s)) return CalendarClock;
  if (/rapporte|paiement|impay|revenu|caisse|encaiss|frais/i.test(s)) return Wallet;
  if (/demande|inscri/i.test(s)) return Inbox;
  if (/authentification|sécurité|compte|administrateur/i.test(s)) return ShieldCheck;
  if (/rédige|message|rappel|annonce/i.test(s)) return PenLine;
  return Sparkles;
}

/** Discussions classées par date (feuille mobile) */
function groupes(convs: Conversation[]) {
  const auj = new Date().toDateString();
  const semaine = Date.now() - 7 * 864e5;
  const g: { titre: string; convs: Conversation[] }[] = [{ titre: 'Aujourd’hui', convs: [] }, { titre: 'Cette semaine', convs: [] }, { titre: 'Plus ancien', convs: [] }];
  for (const c of convs) {
    const d = new Date(c.maj);
    g[d.toDateString() === auj ? 0 : d.getTime() >= semaine ? 1 : 2].convs.push(c);
  }
  return g.filter((x) => x.convs.length);
}

export interface DiscussionProps {
  cle: string;
  version: number;
  exemples: () => Conversation[];
  prenom: string;
  texteAccueil: string;
  accueil?: ReactNode;
  /** 4 suggestions affichées en cartes sur l'écran d'accueil */
  suggestions: Suggestion[];
  preparer: (texte: string, fichiers: Fichier[]) => Preparation;
  /**
   * Mode serveur : réponse demandée après la confirmation (texte seul, sans fichier).
   * « precedent » : dernier texte proposé, pour « rends-le plus court ». Une erreur rend la question à l'écran.
   */
  repondre?: (texte: string, precedent?: string) => Promise<Reponse>;
  /** Où garder les discussions (par défaut : cet appareil, sans limite de temps). */
  stockage?: Storage;
  /** Raison pour laquelle on ne peut pas poser de question (quota, IA coupée…) */
  bloque: string | null;
  /** Pastille en haut à droite (demandes restantes, crédit…) */
  compteur?: ReactNode;
  /** Phrase affichée dans la carte de confirmation (coût, demandes restantes) */
  cout: ReactNode;
  /** Demande confirmée : décompte et journal */
  onConfirmer: (texte: string, fichiers: Fichier[]) => void;
  /** Jauge en bas de la liste des discussions : demandes restantes ou crédit */
  confidentialite: string;
  noteDemo: string;
  /** Marges négatives pour que la discussion occupe toute la hauteur (selon l'espace et la taille d'écran) */
  bord?: string;
}

const EVENEMENT_REPONSE = 'fs-discussion-reponse';
const avecReponse = (s: Stock, id: number, reponse?: Reponse): Stock => ({
  ...s,
  conversations: s.conversations
    .map((c) => (c.id === id ? { ...c, maj: heure(), messages: [...c.messages, { id: c.messages.length + 1, role: 'ia' as const, reponse, quand: heure() }] } : c))
    .sort((x, y) => y.maj.localeCompare(x.maj)),
});

export function Discussion(p: DiscussionProps) {
  const toast = useToast();
  const stockage = p.stockage ?? localStorage;
  const lire = (): Stock => {
    try {
      const v = JSON.parse(stockage.getItem(p.cle) ?? 'null');
      if (v && v.v === p.version) return v;
    } catch {
      /* stockage indisponible */
    }
    return { v: p.version, conversations: p.exemples() };
  };
  const [stock, setStock] = useState<Stock>(lire);
  // On arrive toujours sur une nouvelle discussion : une question ne s'ajoute jamais à une ancienne discussion sans rapport
  const [courante, setCourante] = useState<number | null>(null);
  const [menuConv, setMenuConv] = useState<number | null>(null);
  const [renomme, setRenomme] = useState<{ id: number; titre: string } | null>(null);
  const [aSupprimer, setASupprimer] = useState<number | null>(null);
  const [texte, setTexte] = useState('');
  const [fichiers, setFichiers] = useState<Fichier[]>([]);
  const [attente, setAttente] = useState<Attente | null>(null);
  const [reflechit, setReflechit] = useState<number | null>(null);
  const [liste, setListe] = useState(false);
  const [q, setQ] = useState('');
  const fil = useRef<HTMLDivElement>(null);
  const champFichier = useRef<HTMLInputElement>(null);
  const saisie = useRef<HTMLTextAreaElement>(null);
  const [loin, setLoin] = useState(false);
  const suivre = () => {
    const f = fil.current;
    if (f) setLoin(f.scrollHeight - f.scrollTop - f.clientHeight > 240);
  };
  // Lecteur dont le cadre est plus haut que l'écran (application Claude sur téléphone) : on garde la discussion à hauteur d'écran
  const [hauteur] = useState<number | null>(() => {
    if (typeof window === 'undefined' || window.innerWidth >= 1024) return null;
    const ecran = window.screen?.availHeight || 0;
    return ecran > 0 && window.innerHeight > ecran * 1.15 ? Math.max(480, ecran - 64) : null;
  });

  useEffect(() => {
    try {
      stockage.setItem(p.cle, JSON.stringify(stock));
    } catch {
      /* rien */
    }
  }, [stock, p.cle, stockage]);

  // La réponse peut arriver après un changement de page : elle est rangée dans le stockage, puis relue ici.
  const present = useRef(true);
  useEffect(() => {
    present.current = true;
    const relire = (e: Event) => { if ((e as CustomEvent<string>).detail === p.cle) setStock(lire()); };
    window.addEventListener(EVENEMENT_REPONSE, relire);
    return () => { present.current = false; window.removeEventListener(EVENEMENT_REPONSE, relire); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- « lire » ne dépend que de la clé
  }, [p.cle]);

  const conv = stock.conversations.find((c) => c.id === courante) ?? null;
  const messages = useMemo(() => conv?.messages ?? [], [conv]);
  useEffect(() => {
    // Écran d'accueil : on garde le haut visible (petit téléphone).
    if (messages.length === 0 && !attente) return;
    fil.current?.scrollTo({ top: fil.current.scrollHeight, behavior: 'smooth' });
  }, [messages.length, attente, reflechit]);

  const nouvelle = () => {
    setCourante(null);
    setAttente(null);
    setTexte('');
    setFichiers([]);
    setListe(false);
    setTimeout(() => saisie.current?.focus(), 50);
  };

  const ajouterFichiers = (l: FileList | null) => {
    if (!l) return;
    const ok: Fichier[] = [];
    for (const f of Array.from(l)) {
      if (f.size > TAILLE_MAX) toast(t('« {name} » dépasse 10 Mo.', { name: f.name }));
      else if (!new RegExp(`\\.(${FORMATS.replace(/\./g, '').replace(/,/g, '|')})$`, 'i').test(f.name)) toast(t('« {name} » : format non accepté.', { name: f.name }));
      else ok.push({ nom: f.name, taille: f.size });
    }
    setFichiers((x) => {
      const tous = [...x, ...ok];
      if (tous.length > 3) toast(t('3 fichiers au maximum par demande.'));
      return tous.slice(0, 3);
    });
  };

  const envoyer = (question = texte) => {
    const tv = question.trim();
    if ((!tv && !fichiers.length) || p.bloque || attente || reflechit !== null) return;
    setAttente({ texte: tv, fichiers, ...p.preparer(tv, fichiers) });
    setTexte('');
    setFichiers([]);
  };

  const confirmer = () => {
    if (!attente) return;
    const a = attente;
    const ici = heure();
    const existe = courante !== null && stock.conversations.some((c) => c.id === courante);
    const id = existe ? courante! : stock.conversations.reduce((m, c) => Math.max(m, c.id), 0) + 1;
    const moi: Message = { id: 0, role: 'moi', texte: a.texte || undefined, fichiers: a.fichiers.length ? a.fichiers : undefined, quand: ici };
    setStock((s) => {
      if (!existe) {
        const titre = (a.texte || a.fichiers[0]?.nom || 'Nouvelle discussion').replace(/\s+/g, ' ').slice(0, 60);
        return { ...s, conversations: [{ id, titre, maj: ici, messages: [{ ...moi, id: 1 }] }, ...s.conversations] };
      }
      return { ...s, conversations: s.conversations.map((c) => (c.id === id ? { ...c, maj: ici, messages: [...c.messages, { ...moi, id: c.messages.length + 1 }] } : c)) };
    });
    setCourante(id);
    setAttente(null);
    setReflechit(id);
    p.onConfirmer(a.texte, a.fichiers);
    const repondu = (reponse?: Reponse) => {
      if (!present.current) {
        // Déconnexion entre-temps : le stockage est vide, on n'écrit rien.
        if (stockage.getItem(p.cle) === null) return;
        stockage.setItem(p.cle, JSON.stringify(avecReponse(lire(), id, reponse)));
        window.dispatchEvent(new CustomEvent(EVENEMENT_REPONSE, { detail: p.cle }));
        return;
      }
      setStock((s) => avecReponse(s, id, reponse));
      setReflechit(null);
    };
    if (!p.repondre) {
      setTimeout(() => repondu(a.reponse), 1100);
      return;
    }
    const precedent = existe ? messages.map((m) => m.reponse?.brouillon).filter(Boolean).pop() : undefined;
    p.repondre(a.texte, precedent).then(repondu, (e: unknown) => {
      repondu({ intro: e instanceof Error ? e.message : t('Une erreur est survenue. Réessayez plus tard.') });
      setTexte(a.texte);
    });
  };

  const annuler = () => {
    if (!attente) return;
    setTexte(attente.texte);
    setFichiers(attente.fichiers);
    setAttente(null);
    toast(t('Demande annulée : elle n’est pas décomptée.'));
  };

  const renommer = () => {
    if (!renomme) return;
    const titre = renomme.titre.replace(/\s+/g, ' ').trim().slice(0, 60);
    if (titre) setStock((s) => ({ ...s, conversations: s.conversations.map((c) => (c.id === renomme.id ? { ...c, titre } : c)) }));
    setRenomme(null);
  };
  const supprimer = (id: number) => {
    setStock((s) => ({ ...s, conversations: s.conversations.filter((c) => c.id !== id) }));
    if (courante === id) nouvelle();
    setASupprimer(null);
    setMenuConv(null);
    toast(t('Discussion supprimée.'));
  };

  const tv = q.trim().toLowerCase();
  const convs = stock.conversations.filter((c) => !tv || c.titre.toLowerCase().includes(tv));

  const vueListe = (feuille = false) => (
    <div className="flex h-full min-h-0 flex-col gap-3 p-3.5">
      <Button icon={Plus} onClick={nouvelle} className={feuille ? 'min-h-12 rounded-[14px]' : undefined}>{t('Nouvelle discussion')}</Button>
      <label className="relative block">
        <span className="sr-only">{t('Chercher une discussion')}</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-encre-pale" aria-hidden />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('Chercher une discussion')} className="field-input min-h-10 pl-9 text-[14px]" />
      </label>
      <div className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
        {convs.length === 0 && <p className="px-2 py-6 text-center text-[13px] text-encre-doux">{t('Aucune discussion.')}</p>}
        {groupes(convs).map((g) => (
          <div key={g.titre}>
            <p className="mx-1 mb-1 mt-3 text-[11.5px] font-bold uppercase tracking-[0.06em] text-encre-pale first:mt-1">{t(g.titre)}</p>
            <ul className="space-y-0.5">
              {g.convs.map((c) => (
                <li key={c.id} className="group relative">
                  {renomme?.id === c.id ? (
                    <form onSubmit={(e) => (e.preventDefault(), renommer())} className="px-1 py-1">
                      <label className="sr-only" htmlFor={`renommer-${c.id}`}>{t('Nouveau titre')}</label>
                      <input id={`renommer-${c.id}`} autoFocus value={renomme.titre} maxLength={60} onChange={(e) => setRenomme({ id: c.id, titre: e.target.value })} onBlur={renommer} onKeyDown={(e) => e.key === 'Escape' && setRenomme(null)} className="field-input min-h-10 text-[14px]" />
                    </form>
                  ) : (
                    <>
                      <button type="button" onClick={() => (setCourante(c.id), setAttente(null), setListe(false))} aria-current={c.id === courante} className={clsx('flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-[10px] py-2 pl-3 pr-10 text-left', c.id === courante ? 'bg-brand-50' : 'hover:bg-papier')}>
                        <span className={clsx('block min-w-0 flex-1 truncate font-semibold', feuille ? 'text-[14.5px]' : 'text-[13.5px]', c.id === courante ? 'text-brand-800' : 'text-encre')}>{t(c.titre)}</span>
                        {feuille && <span className="shrink-0 text-xs text-encre-pale">{heureOuJour(c.maj)}</span>}
                      </button>
                      <button
                        type="button"
                        onClick={() => (setMenuConv(menuConv === c.id ? null : c.id), setASupprimer(null))}
                        aria-label={t('Actions pour « {titre} »', { titre: c.titre })}
                        aria-expanded={menuConv === c.id}
                        className={clsx('absolute right-1 top-1/2 grid size-8 -translate-y-1/2 cursor-pointer place-items-center rounded-lg text-encre-doux hover:bg-white hover:text-encre', menuConv === c.id || c.id === courante || feuille ? 'opacity-100' : 'opacity-0 focus:opacity-100 group-hover:opacity-100')}
                      >
                        <MoreHorizontal className="size-4" aria-hidden />
                      </button>
                      {menuConv === c.id && (
                        <div className="absolute right-1 top-full z-10 mt-1 w-52 rounded-xl bg-white p-1 shadow-leve ring-1 ring-papier-ligne" role="menu">
                          {aSupprimer === c.id ? (
                            <div className="p-2 text-[13px]">
                              <p className="text-encre">{t('Supprimer cette discussion ?')}</p>
                              <div className="mt-2 flex gap-1.5">
                                <button type="button" role="menuitem" onClick={() => supprimer(c.id)} className="min-h-9 flex-1 cursor-pointer rounded-lg bg-stylo px-2 font-semibold text-white hover:bg-stylo-700">{t('Supprimer')}</button>
                                <button type="button" role="menuitem" onClick={() => setASupprimer(null)} className="min-h-9 flex-1 cursor-pointer rounded-lg bg-papier px-2 font-semibold text-encre">{t('Non')}</button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <button type="button" role="menuitem" onClick={() => (setRenomme({ id: c.id, titre: c.titre }), setMenuConv(null))} className="flex min-h-10 w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 text-[13.5px] font-medium text-encre hover:bg-papier"><Pencil className="size-4 text-encre-doux" aria-hidden />{t('Renommer')}</button>
                              <button type="button" role="menuitem" onClick={() => setASupprimer(c.id)} className="flex min-h-10 w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 text-[13.5px] font-medium text-stylo hover:bg-stylo-50"><Trash2 className="size-4" aria-hidden />{t('Supprimer')}</button>
                            </>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="rounded-xl bg-papier p-3 text-[12.5px] leading-relaxed text-encre-doux">
        <p className="flex items-center gap-1.5 font-semibold text-encre"><ShieldCheck className="size-3.5 text-valide" aria-hidden />{t('Vos données restent protégées')}</p>
        {t(p.confidentialite)}
      </div>
    </div>
  );

  const vide = !conv && !attente;
  const peutEcrire = !attente && reflechit === null;

  return (
    <>
      <section
        className={clsx(
          'flex h-[calc(100dvh-64px)] min-h-[480px] overflow-hidden bg-white lg:min-h-[560px] lg:rounded-[22px] lg:shadow-feuille',
          p.bord,
        )}
        style={hauteur ? { height: hauteur } : undefined}
      >
        <aside className="hidden w-[270px] shrink-0 border-r border-papier-ligne lg:block" aria-label={t('Mes discussions')}>{vueListe()}</aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center gap-2 border-b border-papier-ligne px-3 py-2.5 sm:px-5 lg:gap-2.5 lg:px-7 lg:py-3.5">
            <button type="button" onClick={() => setListe(true)} className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-[12px] ring-1 ring-papier-ligne hover:bg-papier lg:hidden" aria-label={t('Mes discussions')}><Menu className="size-4" aria-hidden /></button>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-semibold text-encre">{conv?.titre ?? t('Nouvelle discussion')}</p>
              <p className="truncate text-xs text-encre-pale lg:hidden">{conv ? t('{length} message{v2}', { length: messages.length, v2: messages.length > 1 ? 's' : '' }) : t('Assistant IA')}</p>
            </div>
            {p.compteur}
            <button type="button" onClick={nouvelle} className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-[12px] ring-1 ring-papier-ligne hover:bg-papier lg:hidden" aria-label={t('Nouvelle discussion')} title={t('Nouvelle discussion')}><SquarePen className="size-4" aria-hidden /></button>
          </div>

          <div className="relative flex min-h-0 flex-1 flex-col">
            <div ref={fil} onScroll={suivre} className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6" aria-live="polite">
              <div className={clsx('mx-auto w-full max-w-[560px] space-y-5 lg:max-w-[820px]', vide && 'flex min-h-full flex-col')}>
                {vide && (
                  <div className="flex min-h-full flex-col lg:mx-auto lg:max-w-[760px] lg:justify-center lg:pb-6">
                    <div className="lg:text-center">
                      <span className="grid size-[52px] place-items-center rounded-2xl bg-gradient-to-br from-brand-700 to-brand-500 text-white lg:mx-auto"><Sparkles className="size-6" aria-hidden /></span>
                      <p className="mt-4 font-display text-2xl font-semibold text-encre lg:text-[26px]">{t('Bonjour')} {t(p.prenom)}{t(', que voulez-vous préparer ?')}</p>
                      <p className="mt-1.5 text-[15px] leading-relaxed text-encre-doux">{t(p.texteAccueil)}</p>
                      {p.accueil}
                    </div>
                    {!p.bloque && (
                      <div className="mt-auto grid grid-cols-2 gap-2.5 pt-5 lg:mt-7 lg:gap-3" aria-label={t('Suggestions')}>
                        {p.suggestions.slice(0, 4).map((s) => {
                          const Ic = iconeSuggestion(`${s.categorie} ${s.question}`);
                          return (
                            <button key={s.question} type="button" onClick={() => envoyer(s.question)} className="flex min-h-[92px] cursor-pointer flex-col items-start gap-1.5 rounded-2xl bg-white p-3 text-left text-[13.5px] font-medium leading-snug text-encre ring-1 ring-papier-ligne transition-colors hover:bg-brand-50/50 hover:ring-brand-200 lg:min-h-0 lg:px-4 lg:py-3.5 lg:text-[14.5px]">
                              <span className="flex items-center gap-2 text-[11.5px] font-bold uppercase tracking-[0.05em] text-brand-700"><span className="grid size-6 place-items-center rounded-md bg-brand-50"><Ic className="size-3.5" aria-hidden /></span>{t(s.categorie)}</span>
                              {t(s.question)}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    <p className="mt-4 flex items-start gap-1.5 text-[12.5px] text-encre-pale lg:justify-center"><MessageSquare className="mt-0.5 size-3.5 shrink-0" aria-hidden />{t(p.noteDemo)}</p>
                  </div>
                )}

                {messages.map((m) =>
                  m.role === 'moi' ? (
                    <div key={m.id} className="flex justify-end">
                      <div className="flex max-w-[85%] flex-col items-end gap-2 lg:max-w-[70%]">
                        {m.fichiers?.map((f) => <CarteFichier key={f.nom} f={f} />)}
                        {m.texte && <p className="whitespace-pre-line rounded-[20px_20px_6px_20px] bg-brand-700 px-4 py-2.5 text-[15px] leading-relaxed text-white lg:rounded-[16px_16px_4px_16px] lg:text-[14.5px]">{t(m.texte)}</p>}
                      </div>
                    </div>
                  ) : (
                    m.reponse && <VueReponse key={m.id} r={m.reponse} titre={conv?.titre ?? t('tableau')} onQuestion={(s) => envoyer(s)} />
                  ),
                )}

                {attente && (
                  <>
                    <div className="flex justify-end">
                      <div className="flex max-w-[85%] flex-col items-end gap-2 opacity-70 lg:max-w-[70%]">
                        {attente.fichiers.map((f) => <CarteFichier key={f.nom} f={f} />)}
                        {attente.texte && <p className="whitespace-pre-line rounded-[20px_20px_6px_20px] bg-brand-700 px-4 py-2.5 text-[15px] text-white lg:rounded-[16px_16px_4px_16px] lg:text-[14.5px]">{t(attente.texte)}</p>}
                      </div>
                    </div>
                    <div className="flex flex-col gap-3 rounded-2xl bg-brand-50/60 p-3.5 ring-1 ring-brand-200 sm:flex-row sm:items-center sm:gap-4" role="group" aria-label={t('Confirmer la demande')}>
                      <p className="min-w-0 flex-1 text-[14px] leading-relaxed text-encre-doux">
                        {t('Je vais')} <b className="font-semibold text-encre">{attente.plan.map((x) => x.charAt(0).toLowerCase() + x.slice(1)).join(', puis ')}</b>. {p.cout}
                      </p>
                      <div className="grid shrink-0 grid-cols-2 gap-2 sm:flex">
                        <Button size="sm" onClick={confirmer} icon={Check}>{t('Confirmer')}</Button>
                        <Button size="sm" variant="secondary" onClick={annuler}>{t('Annuler')}</Button>
                      </div>
                    </div>
                  </>
                )}

                {reflechit !== null && reflechit === courante && (
                  <BulleIA>
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-papier px-3 py-2 text-[13px]" role="status">
                      {t('L’assistant réfléchit')}
                      <span className="flex gap-1" aria-hidden>{[0, 1, 2].map((i) => <span key={i} className="size-1.5 animate-pulse rounded-full bg-brand-600" style={{ animationDelay: `${i * 0.2}s` }} />)}</span>
                    </span>
                  </BulleIA>
                )}
              </div>
            </div>
            {loin && (
              <button type="button" onClick={() => fil.current?.scrollTo({ top: fil.current.scrollHeight, behavior: 'smooth' })} className="absolute bottom-2 left-1/2 inline-flex h-8 -translate-x-1/2 cursor-pointer items-center gap-1.5 rounded-full bg-white px-3.5 text-[12.5px] font-semibold text-encre-doux shadow-leve ring-1 ring-papier-ligne hover:text-encre lg:hidden">
                <ArrowDown className="size-3.5" aria-hidden />{t('Plus récent')}
              </button>
            )}
          </div>

          <div className="px-3 pb-3 pt-2 sm:px-5 lg:pb-3.5 lg:pt-2.5">
            <div className="mx-auto w-full max-w-[560px] lg:max-w-[820px]">
              {p.bloque ? (
                <p className="flex items-start gap-2 rounded-xl bg-papier px-3.5 py-3 text-[14px] text-encre-doux" role="status"><Lock className="mt-0.5 size-4 shrink-0" aria-hidden />{t(p.bloque)}</p>
              ) : (
                <>
                  {fichiers.length > 0 && <div className="mb-2 flex flex-wrap gap-2">{fichiers.map((f, i) => <CarteFichier key={f.nom + i} f={f} onRetirer={() => setFichiers((x) => x.filter((_, j) => j !== i))} />)}</div>}
                  <form
                    onSubmit={(e) => (e.preventDefault(), envoyer())}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => (e.preventDefault(), p.repondre || ajouterFichiers(e.dataTransfer.files))}
                    className="flex items-end gap-1.5 rounded-[24px] bg-white p-1.5 shadow-[0_2px_10px_rgb(14_21_51/0.06)] ring-1 ring-papier-ligne focus-within:ring-2 focus-within:ring-brand-500 lg:gap-2 lg:rounded-2xl lg:p-2 lg:shadow-none"
                  >
                    {!p.repondre && <>
                    <input ref={champFichier} type="file" multiple accept={FORMATS} className="hidden" onChange={(e) => (ajouterFichiers(e.target.files), (e.target.value = ''))} />
                    <button type="button" onClick={() => champFichier.current?.click()} disabled={!peutEcrire} className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-full bg-papier text-encre-doux hover:bg-papier-2 disabled:opacity-45 lg:rounded-[11px]" aria-label={t('Joindre un fichier')} title={t('Joindre un fichier')}>
                      <Plus className="size-5 lg:hidden" aria-hidden /><Paperclip className="hidden size-[18px] lg:block" aria-hidden />
                    </button>
                    </>}
                    <label className={clsx('min-w-0 flex-1', p.repondre && 'pl-2.5')}>
                      <span className="sr-only">{t('Votre question')}</span>
                      <textarea
                        ref={saisie}
                        rows={1}
                        value={texte}
                        disabled={!peutEcrire}
                        onChange={(e) => setTexte(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), envoyer())}
                        placeholder={attente ? t('Confirmez ou annulez ci-dessus') : t('Posez votre question…')}
                        className="block max-h-32 min-h-10 w-full resize-none bg-transparent px-1 py-2 text-base text-encre outline-none focus-visible:ring-0 focus-visible:ring-offset-0 placeholder:text-encre-pale lg:px-0 lg:text-[15px]"
                      />
                    </label>
                    <button type="submit" disabled={(!texte.trim() && !fichiers.length) || !peutEcrire} className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-full bg-brand-700 text-white transition-opacity hover:bg-brand-800 disabled:opacity-35 lg:rounded-[11px] lg:disabled:opacity-40" aria-label={t('Envoyer')}>
                      <ArrowUp className="size-5 lg:hidden" aria-hidden /><SendHorizontal className="hidden size-[18px] lg:block" aria-hidden />
                    </button>
                  </form>
                  <p className="mt-1.5 text-center text-[11.5px] text-encre-pale sm:hidden">{t('L’assistant peut se tromper. Vérifiez avant d’agir.')}</p>
                  <p className="mt-1.5 hidden text-center text-[11.5px] text-encre-pale sm:block">{p.repondre ? t('L’assistant peut se tromper. Vérifiez avant d’agir.') : t('L’assistant prépare, vous décidez. Fichiers : PDF, Word, Excel, image · 10 Mo · 3 au plus.')}</p>
                </>
              )}
            </div>
          </div>
        </div>
      </section>

      {liste && <Feuille titre={t('Mes discussions')} onClose={() => setListe(false)}>{vueListe(true)}</Feuille>}
    </>
  );
}
