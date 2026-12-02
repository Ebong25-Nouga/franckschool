import clsx from 'clsx';
import { Bot, Check, Copy, FileSpreadsheet, FileText, Image as ImageIcon, Lock, Menu, MessageSquare, Paperclip, Plus, Search, SendHorizontal, ShieldCheck, Sparkles, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Titre } from '@/components/espace';
import { Button, Drawer, useToast } from '@/components/kit';
import { ecole, etablissements } from '@/data/demo';
import { accesIA, compterDemandeIA } from '../plateforme/IA';
import { montant, nomEleve } from './commun';
import type { Etat } from './donnees';
import { aujourdhui, useSecretariat, visibles } from './store';

/*
 * Assistant IA des secrétaires (décisions 041, 044 et 046).
 * - Seules les secrétaires l'utilisent ; quota partagé par l'école, réglé par le Super Admin.
 * - Avant chaque demande, l'assistant dit ce qu'il va faire et combien de demandes il restera ;
 *   une demande annulée n'est pas décomptée.
 * - Il prépare, la secrétaire décide : aucun envoi, encaissement ou modification n'est fait par l'IA.
 * - Les noms des élèves et des parents sont remplacés par des codes avant l'envoi au fournisseur.
 *
 * Démonstration : les réponses sont calculées dans le navigateur à partir des données de l'école
 * (les fichiers joints ne sont pas lus). En production : le serveur Laravel appelle DeepSeek.
 */

interface Fichier { nom: string; taille: number }
interface Tableau { colonnes: string[]; lignes: string[][]; total?: string }
interface Reponse { intro: string; tableau?: Tableau; brouillon?: string; fin?: string; sources: string; suite?: string }
interface Message { id: number; role: 'moi' | 'ia'; texte?: string; fichiers?: Fichier[]; reponse?: Reponse; quand: string }
interface Conversation { id: number; titre: string; maj: string; messages: Message[] }
interface Stock { v: number; conversations: Conversation[] }
interface Attente { texte: string; fichiers: Fichier[]; plan: string[]; reponse: Reponse }

const CLE = 'fs.assistant';
const VERSION = 1;
const ECOLE_ID = etablissements.find((e) => e.nom === ecole.nom)?.id ?? 1;
const COUT_DEMANDE = 2; // FCFA, estimation pour le modèle léger
const TAILLE_MAX = 10 * 1024 * 1024;
const FORMATS = '.pdf,.doc,.docx,.xls,.xlsx,.csv,.png,.jpg,.jpeg';
const SUGGESTIONS = ['Quels élèves ont encore un reste à payer ?', 'Résume les absences non justifiées par classe', 'Combien la caisse a-t-elle encaissé ce mois ?', 'Rédige un rappel de paiement pour les parents'];

const heure = () => new Date().toISOString();
const quandCourt = (iso: string) => {
  const d = new Date(iso);
  const j = iso.slice(0, 10) === aujourdhui() ? 'Aujourd’hui' : d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
  return `${j} · ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
};
const taille = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} Ko` : `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`);

function exemples(): Stock {
  const hier = new Date(Date.now() - 86400000).toISOString();
  const avant = new Date(Date.now() - 4 * 86400000).toISOString();
  return {
    v: VERSION,
    conversations: [
      {
        id: 2, titre: 'Message pour la réunion des parents', maj: hier,
        messages: [
          { id: 1, role: 'moi', texte: 'Rédige un message pour inviter les parents à la réunion du samedi 6 décembre à 9 h.', quand: hier },
          { id: 2, role: 'ia', quand: hier, reponse: { intro: 'Voici une proposition. Relisez-la avant de la publier dans **Annonces**.', brouillon: `Chers parents,\n\nLa direction du ${ecole.nom} vous invite à la réunion des parents d’élèves le samedi 6 décembre à 9 h, dans la grande salle.\n\nOrdre du jour : résultats de la séquence 2, organisation des examens et questions diverses.\n\nVotre présence est importante.\n\nLe secrétariat`, sources: 'Aucune donnée d’élève utilisée' } },
        ],
      },
      {
        id: 1, titre: 'Corriger l’annonce du conseil de classe', maj: avant,
        messages: [
          { id: 1, role: 'moi', texte: 'Corrige l’orthographe : « Le conseil de classe aura lieux mardi, les parent sont prier d’être présent. »', quand: avant },
          { id: 2, role: 'ia', quand: avant, reponse: { intro: 'Texte corrigé :', brouillon: 'Le conseil de classe aura lieu mardi. Les parents sont priés d’être présents.', fin: '4 corrections : « lieu », « parents », « priés », « présents ».', sources: 'Aucune donnée d’élève utilisée' } },
        ],
      },
    ],
  };
}

function lire(): Stock {
  try {
    const v = JSON.parse(localStorage.getItem(CLE) ?? 'null');
    if (v && v.v === VERSION) return v;
  } catch {
    /* stockage indisponible */
  }
  return exemples();
}

/* ---------------------------------------------------------
 * Réponses de démonstration, calculées sur les données de l'école
 * ------------------------------------------------------- */
function preparer(texte: string, fichiers: Fichier[], etat: Etat): { plan: string[]; reponse: Reponse } {
  const t = texte.toLowerCase();
  const cle = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/(\d)(eme|ere|re|e)\b/g, '$1').replace(/terminale/g, 'tle').replace(/\s+/g, '');
  const classe = visibles(etat.classes).find((c) => cle(texte).includes(cle(c.nom)))?.nom;
  const dans = classe ? ` de ${classe}` : '';
  const eleves = visibles(etat.eleves).filter((e) => e.situation === 'inscrit' && (!classe || e.classe === classe));

  if (fichiers.length) {
    return {
      plan: [`Lire ${fichiers.length > 1 ? `les ${fichiers.length} fichiers` : 'le fichier'} : ${fichiers.map((f) => f.nom).join(', ')}`, 'Répondre à votre question à partir de leur contenu'],
      reponse: {
        intro: `J’ai bien reçu ${fichiers.map((f) => `**${f.nom}**`).join(', ')}${texte ? ` avec votre demande : « ${texte} »` : ''}.`,
        fin: 'Dans cette démonstration, le contenu des fichiers n’est pas lu. Avec le serveur, l’assistant pourra résumer un document, comparer un relevé MoMo avec la caisse ou classer une liste.',
        sources: 'Fichiers joints',
      },
    };
  }

  if (/rédige|redige|écris|ecris|message|rappel|invitation|corrige|annonce/.test(t)) {
    const paiement = /paie|scolarit|reste|solde|rappel/.test(t);
    return {
      plan: ['Rédiger un brouillon de message', 'Aucune donnée d’élève ne sera envoyée'],
      reponse: {
        intro: 'Voici une proposition. **Rien n’est envoyé** : relisez, modifiez, puis publiez-la vous-même.',
        brouillon: paiement
          ? `Chers parents,\n\nNous vous rappelons que le solde de la scolarité de votre enfant doit être réglé avant le 15 décembre. Vous pouvez payer à la caisse de l’école, par MTN MoMo ou par Orange Money.\n\nSi vous avez déjà payé, merci de ne pas tenir compte de ce message.\n\nLe secrétariat du ${ecole.nom}`
          : `Chers parents,\n\n${texte.replace(/^(rédige|redige|écris|ecris)\s+/i, '').replace(/^./, (c) => c.toUpperCase())}\n\nPour toute question, le secrétariat reste à votre disposition au ${ecole.telephone}.\n\nLe secrétariat du ${ecole.nom}`,
        sources: 'Aucune donnée d’élève utilisée',
        suite: 'Ouvrir Annonces',
      },
    };
  }

  if (/impay|reste|solde|doi[tv]|paiement|payé|paye|retard de paiement/.test(t)) {
    const l = eleves.map((e) => ({ e, reste: e.du - e.paye })).filter((x) => x.reste > 0).sort((a, b) => b.reste - a.reste);
    const total = l.reduce((s, x) => s + x.reste, 0);
    return {
      plan: [`Lire les soldes des élèves${dans} (${eleves.length} élèves)`, 'Classer les restes à payer du plus grand au plus petit', 'Les noms sont remplacés par des codes avant l’envoi'],
      reponse: {
        intro: l.length ? `**${l.length} élève${l.length > 1 ? 's' : ''}**${dans} ${l.length > 1 ? 'ont' : 'a'} encore un reste à payer, pour un total de **${montant(total)}**. Les plus importants :` : `Aucun élève${dans} n’a de reste à payer. 🎉`,
        tableau: l.length ? { colonnes: ['Élève', 'Classe', 'Reste à payer'], lignes: l.slice(0, 8).map((x) => [nomEleve(x.e), x.e.classe, montant(x.reste)]), total: l.length > 8 ? `et ${l.length - 8} autre${l.length - 8 > 1 ? 's' : ''}` : undefined } : undefined,
        fin: l.length ? 'Je peux rédiger un rappel de paiement pour leurs parents : vous l’enverrez vous-même.' : undefined,
        sources: 'Élèves, Caisse',
        suite: l.length ? 'Rédige un rappel de paiement pour les parents' : undefined,
      },
    };
  }

  if (/absen|retard|présen|presen/.test(t)) {
    const ids = new Map(eleves.map((e) => [e.id, e.classe]));
    const l = visibles(etat.absences).filter((a) => a.statut !== 'justifiee' && ids.has(a.eleveId));
    const par = new Map<string, { a: number; r: number }>();
    l.forEach((a) => { const c = ids.get(a.eleveId)!; const x = par.get(c) ?? { a: 0, r: 0 }; if (a.type === 'absence') x.a++; else x.r++; par.set(c, x); });
    const lignes = [...par].sort((a, b) => b[1].a + b[1].r - (a[1].a + a[1].r)).map(([c, x]) => [c, String(x.a), String(x.r)]);
    return {
      plan: [`Lire les absences et retards non justifiés${dans}`, 'Les regrouper par classe'],
      reponse: {
        intro: l.length ? `**${l.length}** absence${l.length > 1 ? 's' : ''} ou retard${l.length > 1 ? 's' : ''} attendent un justificatif${dans} :` : `Aucune absence non justifiée${dans}.`,
        tableau: l.length ? { colonnes: ['Classe', 'Absences', 'Retards'], lignes } : undefined,
        fin: l.length ? `La classe la plus concernée est **${lignes[0][0]}**.` : undefined,
        sources: 'Absences et retards',
      },
    };
  }

  if (/caisse|encaiss|recette|dépense|depense|argent|momo|orange/.test(t)) {
    const mois = aujourdhui().slice(0, 7);
    const ops = etat.operations.filter((o) => o.type === 'recette' && !o.annulee && o.date.slice(0, 7) === mois);
    const par = new Map<string, { n: number; m: number }>();
    ops.forEach((o) => { const x = par.get(o.mode) ?? { n: 0, m: 0 }; x.n++; x.m += o.montant; par.set(o.mode, x); });
    const total = ops.reduce((s, o) => s + o.montant, 0);
    return {
      plan: ['Lire les encaissements du mois en cours', 'Les regrouper par moyen de paiement'],
      reponse: {
        intro: ops.length ? `Ce mois-ci, la caisse a encaissé **${montant(total)}** en **${ops.length}** opération${ops.length > 1 ? 's' : ''} :` : 'Aucun encaissement ce mois-ci pour le moment.',
        tableau: ops.length ? { colonnes: ['Moyen', 'Opérations', 'Montant'], lignes: [...par].sort((a, b) => b[1].m - a[1].m).map(([mo, x]) => [mo, String(x.n), montant(x.m)]) } : undefined,
        sources: 'Caisse',
      },
    };
  }

  return {
    plan: ['Comprendre votre question', 'Répondre sans utiliser de données d’élève'],
    reponse: {
      intro: 'Je peux vous aider pour :',
      brouillon: '• les restes à payer, par classe ou pour toute l’école ;\n• les absences et retards non justifiés ;\n• les encaissements de la caisse ;\n• rédiger ou corriger un message aux parents ;\n• lire un fichier que vous joignez (PDF, Word, Excel, image).',
      fin: 'Essayez par exemple : « Quels élèves de 6e A ont un reste à payer ? »',
      sources: 'Aucune donnée d’élève utilisée',
    },
  };
}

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
      <span className="min-w-0"><span className="block truncate text-[13.5px] font-semibold text-encre">{f.nom}</span><span className="text-xs text-encre-doux">{taille(f.taille)}</span></span>
      {onRetirer && <button type="button" onClick={onRetirer} aria-label={`Retirer ${f.nom}`} className="ml-1 grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-encre-doux hover:bg-papier"><X className="size-4" aria-hidden /></button>}
    </div>
  );
}

function BulleIA({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-2.5 sm:gap-3">
      <span className="grid size-8 shrink-0 place-items-center rounded-[10px] bg-gradient-to-br from-brand-700 to-brand-500 text-white"><Bot className="size-4" aria-hidden /></span>
      <div className="min-w-0 flex-1 text-[14.5px] leading-relaxed text-encre-doux lg:max-w-[85%]">{children}</div>
    </div>
  );
}

function VueReponse({ r, onSuite }: { r: Reponse; onSuite: (s: string) => void }) {
  const toast = useToast();
  const [copie, setCopie] = useState(false);
  const texteCopie = [r.intro, r.tableau && [r.tableau.colonnes.join(' · '), ...r.tableau.lignes.map((l) => l.join(' · '))].join('\n'), r.brouillon, r.fin].filter(Boolean).join('\n\n').replace(/\*\*/g, '');
  const copier = async () => {
    try {
      await navigator.clipboard.writeText(texteCopie);
      setCopie(true);
      setTimeout(() => setCopie(false), 1500);
    } catch {
      toast('Copie impossible sur cet appareil. Sélectionnez le texte à la main.');
    }
  };
  return (
    <BulleIA>
      <p className="text-encre">{riche(r.intro)}</p>
      {r.tableau && (
        <div className="mt-2.5 overflow-hidden rounded-xl ring-1 ring-papier-ligne">
          <table className="hidden w-full text-left text-[13.5px] sm:table">
            <thead className="bg-papier text-xs text-encre-doux"><tr>{r.tableau.colonnes.map((c, i) => <th key={c} className={clsx('px-3 py-2 font-semibold', i > 0 && i === r.tableau!.colonnes.length - 1 && 'text-right')}>{c}</th>)}</tr></thead>
            <tbody>{r.tableau.lignes.map((l, i) => <tr key={i} className="border-t border-papier-ligne">{l.map((c, j) => <td key={j} className={clsx('px-3 py-2', j === 0 ? 'font-semibold text-encre' : 'chiffres', j > 0 && j === l.length - 1 && 'whitespace-nowrap text-right')}>{c}</td>)}</tr>)}</tbody>
          </table>
          <ul className="divide-y divide-papier-ligne sm:hidden">{r.tableau.lignes.map((l, i) => <li key={i} className="flex items-baseline justify-between gap-3 px-3 py-2.5"><span className="min-w-0"><span className="block font-semibold text-encre">{l[0]}</span>{l.length > 2 && <span className="text-[13px]">{r.tableau!.colonnes[1]} : {l[1]}</span>}</span><span className="shrink-0 font-semibold text-encre chiffres">{l[l.length - 1]}</span></li>)}</ul>
          {r.tableau.total && <p className="border-t border-papier-ligne bg-papier px-3 py-2 text-[13px]">{r.tableau.total}</p>}
        </div>
      )}
      {r.brouillon && <div className="mt-2.5 whitespace-pre-line rounded-xl bg-papier px-3.5 py-3 text-[14px] text-encre ring-1 ring-papier-ligne">{r.brouillon}</div>}
      {r.fin && <p className="mt-2.5">{riche(r.fin)}</p>}
      <p className="mt-2 text-xs text-encre-pale">Sources : {r.sources}</p>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        <Button size="sm" variant="secondary" icon={copie ? Check : Copy} onClick={copier}>{copie ? 'Copié' : 'Copier'}</Button>
        {r.suite && <Button size="sm" variant="secondary" icon={Sparkles} onClick={() => onSuite(r.suite!)}>{r.suite === 'Ouvrir Annonces' ? 'Ouvrir Annonces' : 'Rédiger le rappel'}</Button>}
      </div>
    </BulleIA>
  );
}

export default function Assistant() {
  const { etat, utilisateur, journaliser } = useSecretariat();
  const toast = useToast();
  const nav = useNavigate();
  const [stock, setStock] = useState<Stock>(lire);
  const [courante, setCourante] = useState<number | null>(() => lire().conversations[0]?.id ?? null);
  const [texte, setTexte] = useState('');
  const [fichiers, setFichiers] = useState<Fichier[]>([]);
  const [attente, setAttente] = useState<Attente | null>(null);
  const [reflechit, setReflechit] = useState(false);
  const [liste, setListe] = useState(false);
  const [q, setQ] = useState('');
  const [ia, setIa] = useState(() => accesIA(ECOLE_ID));
  const fil = useRef<HTMLDivElement>(null);
  const champFichier = useRef<HTMLInputElement>(null);
  const saisie = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    try {
      localStorage.setItem(CLE, JSON.stringify(stock));
    } catch {
      /* rien */
    }
  }, [stock]);

  const conv = stock.conversations.find((c) => c.id === courante) ?? null;
  const messages = useMemo(() => conv?.messages ?? [], [conv]);
  useEffect(() => {
    fil.current?.scrollTo({ top: fil.current.scrollHeight, behavior: 'smooth' });
  }, [messages.length, attente, reflechit]);

  const quota = ia.acces?.quota ?? 0;
  const restant = Math.max(0, quota - (ia.acces?.utilise ?? 0));
  const periode = ia.acces?.periode === 'semaine' ? 'cette semaine' : 'aujourd’hui';
  const bloque = !ia.actif ? 'L’assistant est momentanément coupé par Franck School.' : !ia.acces ? 'L’assistant IA n’est pas inclus dans la formule de votre école.' : restant === 0 ? `Quota atteint : plus aucune demande ${periode}. De nouveau disponible ${ia.acces.periode === 'semaine' ? 'lundi' : 'demain'}.` : null;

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
      if (f.size > TAILLE_MAX) toast(`« ${f.name} » dépasse 10 Mo.`);
      else if (!new RegExp(`\\.(${FORMATS.replace(/\./g, '').replace(/,/g, '|')})$`, 'i').test(f.name)) toast(`« ${f.name} » : format non accepté.`);
      else ok.push({ nom: f.name, taille: f.size });
    }
    setFichiers((x) => {
      const tous = [...x, ...ok];
      if (tous.length > 3) toast('3 fichiers au maximum par demande.');
      return tous.slice(0, 3);
    });
  };

  const envoyer = (question = texte) => {
    const t = question.trim();
    if ((!t && !fichiers.length) || bloque || attente || reflechit) return;
    const { plan, reponse } = preparer(t, fichiers, etat);
    setAttente({ texte: t, fichiers, plan, reponse });
    setTexte('');
    setFichiers([]);
  };

  const confirmer = () => {
    if (!attente) return;
    const a = attente;
    const maintenantIso = heure();
    const existe = courante !== null && stock.conversations.some((c) => c.id === courante);
    const id = existe ? courante! : stock.conversations.reduce((m, c) => Math.max(m, c.id), 0) + 1;
    const moi: Message = { id: 0, role: 'moi', texte: a.texte || undefined, fichiers: a.fichiers.length ? a.fichiers : undefined, quand: maintenantIso };
    setStock((s) => {
      if (!existe) {
        const titre = (a.texte || a.fichiers[0]?.nom || 'Nouvelle discussion').replace(/\s+/g, ' ').slice(0, 60);
        return { ...s, conversations: [{ id, titre, maj: maintenantIso, messages: [{ ...moi, id: 1 }] }, ...s.conversations] };
      }
      return { ...s, conversations: s.conversations.map((c) => (c.id === id ? { ...c, maj: maintenantIso, messages: [...c.messages, { ...moi, id: c.messages.length + 1 }] } : c)) };
    });
    setCourante(id);
    setAttente(null);
    setReflechit(true);
    compterDemandeIA(ECOLE_ID, COUT_DEMANDE);
    setIa(accesIA(ECOLE_ID));
    journaliser({ operation: 'Demande à l’assistant IA', module: 'Assistant IA', element: (a.texte || a.fichiers.map((f) => f.nom).join(', ')).slice(0, 120) });
    setTimeout(() => {
      setStock((s) => ({ ...s, conversations: s.conversations.map((c) => (c.id === id ? { ...c, maj: heure(), messages: [...c.messages, { id: c.messages.length + 1, role: 'ia' as const, reponse: a.reponse, quand: heure() }] } : c)).sort((x, y) => y.maj.localeCompare(x.maj)) }));
      setReflechit(false);
    }, 1100);
  };

  const annuler = () => {
    if (!attente) return;
    setTexte(attente.texte);
    setFichiers(attente.fichiers);
    setAttente(null);
    toast('Demande annulée : elle n’est pas décomptée.');
  };

  const suite = (s: string) => {
    if (s === 'Ouvrir Annonces') nav('/secretariat/annonces');
    else envoyer(s);
  };

  const t = q.trim().toLowerCase();
  const convs = stock.conversations.filter((c) => !t || c.titre.toLowerCase().includes(t));

  const Liste = (
    <div className="flex h-full min-h-0 flex-col gap-3 p-3.5">
      <Button icon={Plus} onClick={nouvelle}>Nouvelle discussion</Button>
      <label className="relative block">
        <span className="sr-only">Chercher une discussion</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-encre-pale" aria-hidden />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher" className="field-input min-h-10 pl-9 text-[14px]" />
      </label>
      <ul className="-mx-1 min-h-0 flex-1 space-y-0.5 overflow-y-auto px-1">
        {convs.length === 0 && <li className="px-2 py-6 text-center text-[13px] text-encre-doux">Aucune discussion.</li>}
        {convs.map((c) => (
          <li key={c.id}>
            <button type="button" onClick={() => (setCourante(c.id), setAttente(null), setListe(false))} aria-current={c.id === courante} className={clsx('w-full cursor-pointer rounded-[10px] px-3 py-2.5 text-left', c.id === courante ? 'bg-brand-50' : 'hover:bg-papier')}>
              <span className={clsx('block truncate text-[13.5px] font-semibold', c.id === courante ? 'text-brand-800' : 'text-encre')}>{c.titre}</span>
              <span className="text-xs text-encre-pale">{quandCourt(c.maj)}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="rounded-xl bg-papier p-3 text-[12.5px] leading-relaxed text-encre-doux">
        <p className="flex items-center gap-1.5 font-semibold text-encre"><ShieldCheck className="size-3.5 text-valide" aria-hidden />Vos données restent protégées</p>
        Les noms des élèves et des parents sont remplacés par des codes avant l’envoi.
      </div>
    </div>
  );

  return (
    <>
      <Titre titre="Assistant IA" texte="Posez une question sur l’école ou joignez un fichier. L’assistant prépare, vous décidez : il n’envoie, n’encaisse et ne modifie rien." />

      <section className="flex h-[calc(100dvh-210px)] min-h-[560px] overflow-hidden rounded-[22px] bg-white shadow-feuille lg:h-[calc(100dvh-240px)] lg:max-h-[820px]">
        <aside className="hidden w-[270px] shrink-0 border-r border-papier-ligne lg:block" aria-label="Mes discussions">{Liste}</aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center gap-2.5 border-b border-papier-ligne px-3.5 py-3 sm:px-5">
            <button type="button" onClick={() => setListe(true)} className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-[10px] ring-1 ring-papier-ligne hover:bg-papier lg:hidden" aria-label="Mes discussions"><Menu className="size-4" aria-hidden /></button>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-semibold text-encre">{conv?.titre ?? 'Nouvelle discussion'}</p>
              <p className="truncate text-xs text-encre-pale">{conv ? `${messages.length} message${messages.length > 1 ? 's' : ''}` : 'Posez votre première question'}</p>
            </div>
            {ia.acces && (
              <span className={clsx('shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold chiffres', restant === 0 ? 'bg-stylo-50 text-stylo-700' : restant <= 3 ? 'bg-orange-50 text-orange' : 'bg-brand-50 text-brand-800')} title={`Demandes restantes ${periode} pour toute l’école`}>
                {restant} / {quota}<span className="hidden sm:inline"> {periode}</span>
              </span>
            )}
          </div>

          <div ref={fil} className="min-h-0 flex-1 space-y-5 overflow-y-auto px-3.5 py-5 sm:px-6" aria-live="polite">
            {!conv && !attente && (
              <div className="mx-auto max-w-md pt-4 text-center">
                <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-gradient-to-br from-brand-700 to-brand-500 text-white"><Bot className="size-6" aria-hidden /></span>
                <p className="mt-4 font-display text-xl font-semibold text-encre">Bonjour {utilisateur.split(' ')[0]} 👋</p>
                <p className="mt-1.5 text-[14.5px] text-encre-doux">Je lis les données de l’école auxquelles vous avez droit. Avant chaque demande, je vous dis ce que je vais faire et vous confirmez.</p>
                {ia.acces?.type === 'essai' && ia.acces.finEssai && <p className="mt-3 inline-block rounded-full bg-feutre-50 px-3 py-1 text-[12.5px] font-semibold text-encre">Essai gratuit jusqu’au {new Date(ia.acces.finEssai).toLocaleDateString('fr-FR')}</p>}
              </div>
            )}

            {messages.map((m) =>
              m.role === 'moi' ? (
                <div key={m.id} className="flex justify-end">
                  <div className="flex max-w-[88%] flex-col items-end gap-2 lg:max-w-[70%]">
                    {m.fichiers?.map((f) => <CarteFichier key={f.nom} f={f} />)}
                    {m.texte && <p className="whitespace-pre-line rounded-[16px_16px_4px_16px] bg-brand-700 px-4 py-2.5 text-[14.5px] leading-relaxed text-white">{m.texte}</p>}
                  </div>
                </div>
              ) : (
                m.reponse && <VueReponse key={m.id} r={m.reponse} onSuite={suite} />
              ),
            )}

            {attente && (
              <>
                <div className="flex justify-end">
                  <div className="flex max-w-[88%] flex-col items-end gap-2 opacity-70 lg:max-w-[70%]">
                    {attente.fichiers.map((f) => <CarteFichier key={f.nom} f={f} />)}
                    {attente.texte && <p className="whitespace-pre-line rounded-[16px_16px_4px_16px] bg-brand-700 px-4 py-2.5 text-[14.5px] text-white">{attente.texte}</p>}
                  </div>
                </div>
                <BulleIA>
                  <div className="rounded-2xl bg-brand-50/70 p-4 ring-1 ring-brand-200" role="group" aria-label="Confirmer la demande">
                    <p className="font-semibold text-encre">Voici ce que je vais faire :</p>
                    <ul className="mt-1.5 space-y-1">{attente.plan.map((p) => <li key={p} className="flex gap-2"><Check className="mt-1 size-3.5 shrink-0 text-brand-700" aria-hidden />{p}</li>)}</ul>
                    <p className="mt-2.5 text-[13.5px]">Cela utilisera <b className="text-encre">1 demande</b>. Il en restera <b className="text-encre">{restant - 1}</b> {periode} pour l’école.</p>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Button onClick={confirmer} icon={Check}>Confirmer</Button>
                      <Button variant="secondary" onClick={annuler}>Annuler</Button>
                    </div>
                  </div>
                </BulleIA>
              </>
            )}

            {reflechit && (
              <BulleIA>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-papier px-3 py-2 text-[13px]" role="status">
                  L’assistant réfléchit
                  <span className="flex gap-1" aria-hidden>{[0, 1, 2].map((i) => <span key={i} className="size-1.5 animate-pulse rounded-full bg-brand-600" style={{ animationDelay: `${i * 0.2}s` }} />)}</span>
                </span>
              </BulleIA>
            )}
          </div>

          {!bloque && !attente && !reflechit && (
            <div className="flex gap-1.5 overflow-x-auto px-3.5 pb-2 sm:px-6" aria-label="Suggestions">
              {SUGGESTIONS.map((s) => <button key={s} type="button" onClick={() => envoyer(s)} className="shrink-0 cursor-pointer whitespace-nowrap rounded-full bg-brand-50 px-3 py-1.5 text-[12.5px] font-semibold text-brand-800 hover:bg-brand-100">{s}</button>)}
            </div>
          )}

          <div className="border-t border-papier-ligne px-3 pb-3 pt-2.5 sm:px-5">
            {bloque ? (
              <p className="flex items-start gap-2 rounded-xl bg-papier px-3.5 py-3 text-[14px] text-encre-doux" role="status"><Lock className="mt-0.5 size-4 shrink-0" aria-hidden />{bloque}</p>
            ) : (
              <>
                {fichiers.length > 0 && <div className="mb-2 flex flex-wrap gap-2">{fichiers.map((f, i) => <CarteFichier key={f.nom + i} f={f} onRetirer={() => setFichiers((x) => x.filter((_, j) => j !== i))} />)}</div>}
                <form
                  onSubmit={(e) => (e.preventDefault(), envoyer())}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => (e.preventDefault(), ajouterFichiers(e.dataTransfer.files))}
                  className="flex items-end gap-2 rounded-2xl p-2 ring-1 ring-papier-ligne focus-within:ring-2 focus-within:ring-brand-500"
                >
                  <input ref={champFichier} type="file" multiple accept={FORMATS} className="hidden" onChange={(e) => (ajouterFichiers(e.target.files), (e.target.value = ''))} />
                  <button type="button" onClick={() => champFichier.current?.click()} disabled={!!attente || reflechit} className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-[11px] bg-papier text-encre-doux hover:bg-papier-2 disabled:opacity-45" aria-label="Joindre un fichier" title="Joindre un fichier"><Paperclip className="size-[18px]" aria-hidden /></button>
                  <label className="min-w-0 flex-1">
                    <span className="sr-only">Votre question</span>
                    <textarea
                      ref={saisie}
                      rows={1}
                      value={texte}
                      disabled={!!attente || reflechit}
                      onChange={(e) => setTexte(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && (e.preventDefault(), envoyer())}
                      placeholder={attente ? 'Confirmez ou annulez ci-dessus' : 'Posez votre question…'}
                      className="block max-h-32 min-h-10 w-full resize-none bg-transparent py-2 text-[15px] text-encre outline-none placeholder:text-encre-pale"
                    />
                  </label>
                  <button type="submit" disabled={(!texte.trim() && !fichiers.length) || !!attente || reflechit} className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-[11px] bg-brand-700 text-white hover:bg-brand-800 disabled:opacity-40" aria-label="Envoyer"><SendHorizontal className="size-[18px]" aria-hidden /></button>
                </form>
                <p className="mt-1.5 text-center text-[11.5px] text-encre-pale">📎 ou glisser-déposer : PDF, Word, Excel, CSV, image · 10 Mo · 3 fichiers max</p>
              </>
            )}
          </div>
        </div>
      </section>

      <p className="mt-3 flex items-center gap-1.5 text-[12.5px] text-encre-doux"><MessageSquare className="size-3.5" aria-hidden />Démonstration : les réponses sont calculées sur les données de l’école, les fichiers ne sont pas lus.</p>

      {liste && <Drawer label="Mes discussions" onClose={() => setListe(false)}>
        <div className="flex items-center justify-between border-b border-papier-ligne px-4 py-3">
          <p className="font-display text-lg font-semibold text-encre">Mes discussions</p>
          <button type="button" onClick={() => setListe(false)} className="grid size-10 cursor-pointer place-items-center rounded-lg text-encre-doux hover:bg-papier" aria-label="Fermer"><X className="size-5" aria-hidden /></button>
        </div>
        <div className="min-h-0 flex-1">{Liste}</div>
      </Drawer>}
    </>
  );
}
