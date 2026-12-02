import clsx from 'clsx';
import { Bot, Check, Copy, FileSpreadsheet, FileText, Image as ImageIcon, Lock, Menu, MessageSquare, Paperclip, Plus, Search, SendHorizontal, ShieldCheck, Sparkles, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Drawer, useToast } from '@/components/kit';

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
  sources: string;
  /** Question proposée pour continuer, envoyée telle quelle */
  suite?: { label: string; question: string };
  /** Page à ouvrir */
  lien?: { label: string; to: string };
}
export interface Message { id: number; role: 'moi' | 'ia'; texte?: string; fichiers?: Fichier[]; reponse?: Reponse; quand: string }
export interface Conversation { id: number; titre: string; maj: string; messages: Message[] }
export interface Preparation { plan: string[]; reponse: Reponse }

interface Stock { v: number; conversations: Conversation[] }
interface Attente extends Preparation { texte: string; fichiers: Fichier[] }

const TAILLE_MAX = 10 * 1024 * 1024;
const FORMATS = '.pdf,.doc,.docx,.xls,.xlsx,.csv,.png,.jpg,.jpeg';

const heure = () => new Date().toISOString();
const quandCourt = (iso: string) => {
  const d = new Date(iso);
  const j = d.toDateString() === new Date().toDateString() ? 'Aujourd’hui' : d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
  return `${j} · ${d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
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

function VueReponse({ r, onQuestion }: { r: Reponse; onQuestion: (q: string) => void }) {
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
          <ul className="divide-y divide-papier-ligne sm:hidden">{r.tableau.lignes.map((l, i) => <li key={i} className="px-3 py-2.5"><span className="block font-semibold text-encre">{l[0]}</span><span className="mt-0.5 flex flex-wrap items-baseline justify-between gap-x-3 text-[13px]"><span className="min-w-0">{l.slice(1, -1).join(' · ')}</span><b className="font-semibold text-encre chiffres">{l[l.length - 1]}</b></span></li>)}</ul>
          {r.tableau.total && <p className="border-t border-papier-ligne bg-papier px-3 py-2 text-[13px]">{r.tableau.total}</p>}
        </div>
      )}
      {r.brouillon && <div className="mt-2.5 whitespace-pre-line rounded-xl bg-papier px-3.5 py-3 text-[14px] text-encre ring-1 ring-papier-ligne">{r.brouillon}</div>}
      {r.fin && <p className="mt-2.5">{riche(r.fin)}</p>}
      <p className="mt-2 text-xs text-encre-pale">Sources : {r.sources}</p>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        <Button size="sm" variant="secondary" icon={copie ? Check : Copy} onClick={copier}>{copie ? 'Copié' : 'Copier'}</Button>
        {r.suite && <Button size="sm" variant="secondary" icon={Sparkles} onClick={() => onQuestion(r.suite!.question)}>{r.suite.label}</Button>}
        {r.lien && <Button size="sm" variant="secondary" onClick={() => nav(r.lien!.to)}>{r.lien.label}</Button>}
      </div>
    </BulleIA>
  );
}

export interface DiscussionProps {
  cle: string;
  version: number;
  exemples: () => Conversation[];
  prenom: string;
  texteAccueil: string;
  accueil?: ReactNode;
  suggestions: string[];
  preparer: (texte: string, fichiers: Fichier[]) => Preparation;
  /** Raison pour laquelle on ne peut pas poser de question (quota, IA coupée…) */
  bloque: string | null;
  /** Pastille en haut à droite (demandes restantes, crédit…) */
  compteur?: ReactNode;
  /** Phrase affichée dans la carte de confirmation (coût, demandes restantes) */
  cout: ReactNode;
  /** Demande confirmée : décompte et journal */
  onConfirmer: (texte: string, fichiers: Fichier[]) => void;
  confidentialite: string;
  noteDemo: string;
}

export function Discussion(p: DiscussionProps) {
  const toast = useToast();
  const lire = (): Stock => {
    try {
      const v = JSON.parse(localStorage.getItem(p.cle) ?? 'null');
      if (v && v.v === p.version) return v;
    } catch {
      /* stockage indisponible */
    }
    return { v: p.version, conversations: p.exemples() };
  };
  const [stock, setStock] = useState<Stock>(lire);
  const [courante, setCourante] = useState<number | null>(() => stock.conversations[0]?.id ?? null);
  const [texte, setTexte] = useState('');
  const [fichiers, setFichiers] = useState<Fichier[]>([]);
  const [attente, setAttente] = useState<Attente | null>(null);
  const [reflechit, setReflechit] = useState(false);
  const [liste, setListe] = useState(false);
  const [q, setQ] = useState('');
  const fil = useRef<HTMLDivElement>(null);
  const champFichier = useRef<HTMLInputElement>(null);
  const saisie = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    try {
      localStorage.setItem(p.cle, JSON.stringify(stock));
    } catch {
      /* rien */
    }
  }, [stock, p.cle]);

  const conv = stock.conversations.find((c) => c.id === courante) ?? null;
  const messages = useMemo(() => conv?.messages ?? [], [conv]);
  useEffect(() => {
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
    if ((!t && !fichiers.length) || p.bloque || attente || reflechit) return;
    setAttente({ texte: t, fichiers, ...p.preparer(t, fichiers) });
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
    setReflechit(true);
    p.onConfirmer(a.texte, a.fichiers);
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
        {p.confidentialite}
      </div>
    </div>
  );

  return (
    <>
      <section className="flex h-[calc(100dvh-210px)] min-h-[560px] overflow-hidden rounded-[22px] bg-white shadow-feuille lg:h-[calc(100dvh-240px)] lg:max-h-[820px]">
        <aside className="hidden w-[270px] shrink-0 border-r border-papier-ligne lg:block" aria-label="Mes discussions">{Liste}</aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex items-center gap-2.5 border-b border-papier-ligne px-3.5 py-3 sm:px-5">
            <button type="button" onClick={() => setListe(true)} className="grid size-10 shrink-0 cursor-pointer place-items-center rounded-[10px] ring-1 ring-papier-ligne hover:bg-papier lg:hidden" aria-label="Mes discussions"><Menu className="size-4" aria-hidden /></button>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[15px] font-semibold text-encre">{conv?.titre ?? 'Nouvelle discussion'}</p>
              <p className="truncate text-xs text-encre-pale">{conv ? `${messages.length} message${messages.length > 1 ? 's' : ''}` : 'Posez votre première question'}</p>
            </div>
            {p.compteur}
          </div>

          <div ref={fil} className="min-h-0 flex-1 space-y-5 overflow-y-auto px-3.5 py-5 sm:px-6" aria-live="polite">
            {!conv && !attente && (
              <div className="mx-auto max-w-md pt-4 text-center">
                <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-gradient-to-br from-brand-700 to-brand-500 text-white"><Bot className="size-6" aria-hidden /></span>
                <p className="mt-4 font-display text-xl font-semibold text-encre">Bonjour {p.prenom} 👋</p>
                <p className="mt-1.5 text-[14.5px] text-encre-doux">{p.texteAccueil}</p>
                {p.accueil}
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
                m.reponse && <VueReponse key={m.id} r={m.reponse} onQuestion={(s) => envoyer(s)} />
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
                    <ul className="mt-1.5 space-y-1">{attente.plan.map((x) => <li key={x} className="flex gap-2"><Check className="mt-1 size-3.5 shrink-0 text-brand-700" aria-hidden />{x}</li>)}</ul>
                    <p className="mt-2.5 text-[13.5px]">{p.cout}</p>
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

          {!p.bloque && !attente && !reflechit && (
            <div className="flex gap-1.5 overflow-x-auto px-3.5 pb-2 sm:px-6" aria-label="Suggestions">
              {p.suggestions.map((s) => <button key={s} type="button" onClick={() => envoyer(s)} className="shrink-0 cursor-pointer whitespace-nowrap rounded-full bg-brand-50 px-3 py-1.5 text-[12.5px] font-semibold text-brand-800 hover:bg-brand-100">{s}</button>)}
            </div>
          )}

          <div className="border-t border-papier-ligne px-3 pb-3 pt-2.5 sm:px-5">
            {p.bloque ? (
              <p className="flex items-start gap-2 rounded-xl bg-papier px-3.5 py-3 text-[14px] text-encre-doux" role="status"><Lock className="mt-0.5 size-4 shrink-0" aria-hidden />{p.bloque}</p>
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

      <p className="mt-3 flex items-center gap-1.5 text-[12.5px] text-encre-doux"><MessageSquare className="size-3.5" aria-hidden />{p.noteDemo}</p>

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
