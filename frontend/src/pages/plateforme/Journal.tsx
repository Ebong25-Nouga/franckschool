import { localeDates } from '../../lib/langue';
import clsx from 'clsx';
import { AlertTriangle, ChevronLeft, ChevronRight, Download, FileText, History, Lock, Search, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button, Drawer, EmptyState, PageHeader, Panel, Select, useToast } from '../../components/kit';
import { MODE_API } from '../../lib/api';
import { maintenant } from '../../lib/horloge';
import { evenementsJournal, type Categorie, type Evenement } from '../../lib/journal';
import { useJournalServeur, versEvenement } from '../../lib/journalServeur';
import { t } from '@/lib/langue';

/*
 * Interface n° 12 du Super Administrateur : Journaux d'activité et traçabilité (cahier, section 9).
 * Recherche et filtres multicritères, détail d'un événement, export CSV (PDF par le serveur).
 * Rien ne s'efface ; aucun mot de passe, clé ou jeton n'est enregistré.
 */

const CATEGORIES: Record<Categorie, { label: string; filtre: string; cls: string }> = {
  connexion: { label: 'Connexion', filtre: 'Connexions', cls: 'bg-brand-50 text-brand-800' },
  etablissement: { label: 'Établissement', filtre: 'Établissements', cls: 'bg-[#F1ECFD] text-[#6D28D9]' },
  utilisateur: { label: 'Utilisateur', filtre: 'Utilisateurs et rôles', cls: 'bg-[#E6F4F5] text-[#0E7490]' },
  demande: { label: 'Demande', filtre: 'Demandes', cls: 'bg-orange-50 text-orange' },
  paiement: { label: 'Paiement', filtre: 'Abonnements et paiements', cls: 'bg-valide-50 text-valide-700' },
  securite: { label: 'Sécurité', filtre: 'Sécurité', cls: 'bg-stylo-50 text-stylo-700' },
  ia: { label: 'IA', filtre: 'IA', cls: 'bg-brand-50 text-brand-800' },
  parametre: { label: 'Paramètre', filtre: 'Paramètres', cls: 'bg-papier-2 text-encre-doux' },
};
const PERIODES = ['Aujourd’hui', '7 derniers jours', '30 derniers jours', 'Tout'] as const;
const PAR_PAGE = 12;

const heure = (iso: string) => new Date(iso).toLocaleTimeString(localeDates(), { hour: '2-digit', minute: '2-digit' });
const complet = (iso: string) => `${new Date(iso).toLocaleDateString(localeDates())} ${new Date(iso).toLocaleTimeString(localeDates())}`;
function libelleJour(iso: string) {
  const d = new Date(iso);
  const auj = maintenant();
  const debut = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const ecart = Math.round((debut(auj) - debut(d)) / 86400000);
  const date = d.toLocaleDateString(localeDates(), { weekday: 'long', day: 'numeric', month: 'long' });
  return ecart === 0 ? `Aujourd’hui · ${date}` : ecart === 1 ? `Hier · ${date}` : date[0].toUpperCase() + date.slice(1);
}

function Categ({ e }: { e: Evenement }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      {e.sensible && <span className="size-2 rounded-full bg-stylo" title={t('Action sensible')} aria-label={t('Action sensible')} />}
      <span className={clsx('rounded-full px-2.5 py-1 text-xs font-semibold leading-none', CATEGORIES[e.categorie].cls)}>{t(CATEGORIES[e.categorie].label)}</span>
    </span>
  );
}

export default function Journal() {
  const toast = useToast();
  // Mode serveur : toutes les écoles, lues dans MySQL (table journal_activites).
  const serveur = useJournalServeur('/plateforme/journal', MODE_API);
  const tous = useMemo(() => (MODE_API ? serveur.lignes.map(versEvenement) : evenementsJournal()), [serveur.lignes]);
  const [params] = useSearchParams();
  const [q, setQ] = useState(() => params.get('q') ?? '');
  const [periode, setPeriode] = useState<(typeof PERIODES)[number]>('7 derniers jours');
  const [ecole, setEcole] = useState('Toutes les écoles');
  const [role, setRole] = useState('Tous les rôles');
  const [cat, setCat] = useState<Categorie | 'tout'>('tout');
  const [sensibles, setSensibles] = useState(false);
  const [page, setPage] = useState(0);
  const [ouvert, setOuvert] = useState<Evenement | null>(null);

  const ecoles = ['Toutes les écoles', ...Array.from(new Set(tous.map((e) => e.ecole))).sort()];
  const roles = ['Tous les rôles', ...Array.from(new Set(tous.map((e) => e.role))).sort()];
  const limite = useMemo(() => {
    const d = maintenant();
    d.setHours(0, 0, 0, 0);
    if (periode === '7 derniers jours') d.setDate(d.getDate() - 6);
    if (periode === '30 derniers jours') d.setDate(d.getDate() - 29);
    return periode === 'Tout' ? 0 : d.getTime();
  }, [periode]);

  const tv = q.trim().toLowerCase();
  const liste = tous
    .filter((e) => new Date(e.quand).getTime() >= limite)
    .filter((e) => ecole === 'Toutes les écoles' || e.ecole === ecole)
    .filter((e) => role === 'Tous les rôles' || e.role === role)
    .filter((e) => cat === 'tout' || e.categorie === cat)
    .filter((e) => !sensibles || e.sensible)
    .filter((e) => !tv || [e.auteur, e.ecole, e.action, e.detail, e.id].some((x) => x.toLowerCase().includes(tv)));
  const pages = Math.max(1, Math.ceil(liste.length / PAR_PAGE));
  const p = Math.min(page, pages - 1);
  const visibles = liste.slice(p * PAR_PAGE, (p + 1) * PAR_PAGE);
  const groupes: [string, Evenement[]][] = [];
  for (const e of visibles) {
    const j = libelleJour(e.quand);
    const g = groupes.find((x) => x[0] === j);
    if (g) g[1].push(e);
    else groupes.push([j, [e]]);
  }
  const reinit = () => setPage(0);

  const debutJour = (() => { const d = maintenant(); d.setHours(0, 0, 0, 0); return d.getTime(); })();
  const duJour = tous.filter((e) => new Date(e.quand).getTime() >= debutJour);

  const exporter = () => {
    const lignes = [['Numéro', 'Date', 'Auteur', 'Rôle', 'École', 'Catégorie', 'Action', 'Détail', 'Sensible'], ...liste.map((e) => [e.id, complet(e.quand), e.auteur, e.role, e.ecole, CATEGORIES[e.categorie].label, e.action, e.detail, e.sensible ? 'oui' : 'non'])];
    const csv = '\ufeff' + lignes.map((l) => l.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'franck-school-journal.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast(t('{length} événement{v2} exporté{v3} en CSV.', { length: liste.length, v2: liste.length > 1 ? 's' : '', v3: liste.length > 1 ? 's' : '' }));
  };

  return (
    <>
      {MODE_API ? (
        (serveur.chargement || serveur.erreur || serveur.tronque) && (
          <p role={serveur.erreur ? 'alert' : 'status'} className={clsx('mb-5 rounded-xl px-4 py-2.5 text-[13.5px] font-semibold', serveur.erreur ? 'bg-stylo-50 text-stylo-700' : 'bg-papier-2 text-encre-doux')}>
            {t(serveur.erreur) || (serveur.chargement ? t('Chargement du journal…') : t(serveur.tronque))}
          </p>
        )
      ) : (
        <div className="mb-5 flex items-start gap-2.5 rounded-xl bg-feutre-50 px-4 py-2.5 text-[13.5px] font-semibold text-feutre-700">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t('Démonstration — exemples fictifs, avec les vraies actions que vous faites dans les autres pages.')}
        </div>
      )}
      <PageHeader
        title={t('Journal d’activités')}
        lead="Qui a fait quoi, sur quoi, dans quelle école et à quel moment. Rien ne s’efface de ce journal."
        actions={
          <>
            <Button variant="secondary" icon={Download} onClick={exporter}>{t('Exporter CSV')}</Button>
            {!MODE_API && <Button icon={FileText} onClick={() => toast(t('Démonstration : le PDF du journal sera généré par le serveur.'))}>{t('Exporter PDF')}</Button>}
          </>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ['Événements aujourd’hui', duJour.length, 'text-encre'],
          ['Connexions', duJour.filter((e) => e.categorie === 'connexion').length, 'text-encre'],
          ['Actions sensibles', duJour.filter((e) => e.sensible).length, 'text-stylo-700'],
          ['Échecs de connexion', duJour.filter((e) => e.action.startsWith('Échecs')).length, 'text-orange'],
        ].map(([l, v, c]) => (
          <Panel key={l as string} className="p-4 sm:p-5">
            <p className="text-[13px] font-medium text-encre-doux">{l}</p>
            <p className={clsx('mt-1.5 font-display text-[26px] font-extrabold leading-none chiffres', c as string)}>{v}</p>
          </Panel>
        ))}
      </div>

      <Panel className="mt-4 overflow-hidden">
        <div className="grid grid-cols-1 gap-3 p-4 sm:p-5">
          <div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2 xl:flex xl:flex-wrap">
            <label className="relative block md:col-span-2 xl:min-w-72 xl:flex-1">
              <span className="sr-only">{t('Chercher dans le journal')}</span>
              <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-encre-pale" aria-hidden />
              <input type="search" value={q} onChange={(e) => { setQ(e.target.value); reinit(); }} placeholder={t('Personne, objet, numéro, détail…')} className="field-input pl-10" />
            </label>
            <Select label={t('Période')} hideLabel value={periode} onChange={(v) => { setPeriode(v as typeof periode); reinit(); }} options={[...PERIODES]} className="xl:w-48" />
            <Select label={t('École')} hideLabel value={ecole} onChange={(v) => { setEcole(v); reinit(); }} options={ecoles} className="xl:w-60" />
            <Select label={t('Rôle')} hideLabel value={role} onChange={(v) => { setRole(v); reinit(); }} options={roles} className="xl:w-48" />
            <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-[10px] px-3.5 text-sm font-medium ring-1 ring-inset ring-papier-ligne">
              <input type="checkbox" checked={sensibles} onChange={(e) => { setSensibles(e.target.checked); reinit(); }} className="size-4 cursor-pointer accent-[rgb(var(--brand-700))]" />
              {t('Actions sensibles seulement')}
            </label>
          </div>
          <div className="-mx-1 flex min-w-0 gap-1.5 overflow-x-auto px-1 pb-1" role="group" aria-label={t('Catégorie')}>
            {([['tout', 'Tout'], ...Object.entries(CATEGORIES).map(([k, v]) => [k, v.filtre])] as [Categorie | 'tout', string][]).map(([k, l]) => (
              <button
                key={k}
                aria-pressed={cat === k}
                onClick={() => { setCat(k); reinit(); }}
                className={clsx('min-h-9 shrink-0 cursor-pointer whitespace-nowrap rounded-full px-3.5 text-[13px] font-semibold transition-colors', cat === k ? 'bg-encre text-white' : 'bg-papier-2 text-encre-doux hover:text-encre')}
              >
                {t(l)}
              </button>
            ))}
          </div>
        </div>

        {!liste.length ? (
          <div className="border-t border-papier-ligne/70"><EmptyState icon={History} title={t('Aucun événement')} text="Aucun événement ne correspond à ces filtres. Essayez une période plus longue." /></div>
        ) : (
          <>
            {/* Téléphone et tablette : cartes */}
            <div className="lg:hidden">
              {groupes.map(([jour, evts]) => (
                <section key={jour}>
                  <h3 className="border-t border-papier-ligne/70 bg-papier/70 px-4 py-2 text-[12.5px] font-bold text-encre-doux sm:px-5">{t(jour)}</h3>
                  <ul className="divide-y divide-papier-ligne/70 border-t border-papier-ligne/70">
                    {evts.map((e) => (
                      <li key={e.id}>
                        <button onClick={() => setOuvert(e)} className="w-full cursor-pointer px-4 py-3.5 text-left hover:bg-papier/60 sm:px-5">
                          <span className="flex items-center justify-between gap-3"><span className="font-mono text-xs text-encre-doux">{heure(e.quand)}</span><Categ e={e} /></span>
                          <span className="mt-1.5 block font-semibold">{t(e.action)}</span>
                          <span className="mt-0.5 block break-words text-[13px] text-encre-doux">{t(e.detail)}</span>
                          <span className="mt-1.5 block text-[12.5px] text-encre-doux">{t(e.auteur)} · {t(e.ecole)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
            {/* Ordinateur : tableau */}
            <div className="relative hidden overflow-x-auto lg:block">
              <table className="w-full min-w-[980px] text-left text-sm">
                <caption className="sr-only">{t('Journal d’activités')}</caption>
                <thead>
                  <tr className="border-y border-papier-ligne/80 bg-papier/60 text-xs text-encre-doux">
                    {['Heure', 'Auteur', 'École', 'Catégorie', 'Action', 'Objet et détail'].map((h) => <th key={h} scope="col" className="whitespace-nowrap px-4 py-2.5 font-semibold first:pl-6">{t(h)}</th>)}
                    <th scope="col" className="pr-6"><span className="sr-only">{t('Détails')}</span></th>
                  </tr>
                </thead>
                {groupes.map(([jour, evts]) => (
                  <tbody key={jour} className="divide-y divide-papier-ligne/70 border-b border-papier-ligne/70">
                    <tr><th colSpan={7} scope="colgroup" className="bg-papier/70 px-6 py-2 text-left text-[12.5px] font-bold text-encre-doux">{t(jour)}</th></tr>
                    {evts.map((e) => (
                      <tr key={e.id} className="cursor-pointer hover:bg-papier/60" onClick={() => setOuvert(e)}>
                        <td className="whitespace-nowrap px-4 py-3 pl-6 font-mono text-xs text-encre-doux">{heure(e.quand)}</td>
                        <td className="px-4 py-3"><p className="font-semibold">{t(e.auteur)}</p><p className="text-xs text-encre-doux">{t(e.role)}</p></td>
                        <td className="max-w-[220px] px-4 py-3">{t(e.ecole)}</td>
                        <td className="px-4 py-3"><Categ e={e} /></td>
                        <td className="whitespace-nowrap px-4 py-3 font-semibold">{t(e.action)}</td>
                        <td className="px-4 py-3 text-encre-doux">{t(e.detail)}</td>
                        <td className="whitespace-nowrap px-4 py-3 pr-6 text-right">
                          <button onClick={(ev) => { ev.stopPropagation(); setOuvert(e); }} className="cursor-pointer font-semibold text-brand-700 hover:underline" aria-label={t('Détails : {action}, {v2}', { action: e.action, v2: heure(e.quand) })}>{t('Détails')}</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                ))}
              </table>
            </div>
          </>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-papier-ligne/70 px-4 py-3.5 text-[13px] text-encre-doux sm:px-6">
          <span>
            {liste.length ? t('{v1} à {v2} sur {length} événement{v4}', { v1: p * PAR_PAGE + 1, v2: Math.min((p + 1) * PAR_PAGE, liste.length), length: liste.length, v4: liste.length > 1 ? 's' : '' }) : t('0 événement')}
            <span className="ml-2 inline-flex items-center gap-1"><span className="size-2 rounded-full bg-stylo" aria-hidden />{t('action sensible')}</span>
          </span>
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" icon={ChevronLeft} disabled={p === 0} onClick={() => setPage(p - 1)}>{t('Précédent')}</Button>
            <Button variant="secondary" size="sm" iconRight={ChevronRight} disabled={p >= pages - 1} onClick={() => setPage(p + 1)}>{t('Suivant')}</Button>
          </div>
        </div>
      </Panel>

      {ouvert && <Detail e={ouvert} onClose={() => setOuvert(null)} />}
    </>
  );
}

function Detail({ e, onClose }: { e: Evenement; onClose: () => void }) {
  const lignes: [string, string][] = [['Auteur', `${e.auteur} (${e.role})`], ['École', e.ecole], ['Action', e.action], ['Détail', e.detail], ...(e.infos ?? [])];
  return (
    <Drawer onClose={onClose} label={t('Événement {id}', { id: e.id })}>
      <div className="seyes relative bg-brand-950 px-6 pb-6 pt-5 text-white">
        <div className="flex items-start justify-between gap-3">
          <Categ e={e} />
          <button onClick={onClose} className="grid size-10 cursor-pointer place-items-center rounded-lg text-brand-200 hover:bg-white/10" aria-label={t('Fermer le détail')} autoFocus>
            <X className="size-5" />
          </button>
        </div>
        <h2 className="mt-2 font-display text-[22px] font-bold leading-tight tracking-[-0.02em]">{t(e.action)}</h2>
        <p className="mt-1 font-mono text-[13px] text-brand-200">{t(e.id)} · {complet(e.quand)}</p>
      </div>
      <div className="flex-1 overflow-y-auto px-6 py-5 text-sm">
        <h3 className="mb-1 text-[15px] font-bold">{t('Qui, quoi, où')}</h3>
        <dl>
          {lignes.map(([k, v]) => (
            <div key={k} className="grid grid-cols-[120px_1fr] gap-3 border-t border-papier-ligne/70 py-2.5">
              <dt className="text-encre-doux">{t(k)}</dt>
              <dd className={clsx('break-words font-medium', k === 'Résultat' && 'font-semibold text-stylo-700')}>{t(v)}</dd>
            </div>
          ))}
        </dl>
        {e.lies && (
          <>
            <h3 className="mb-2 mt-5 text-[15px] font-bold">{t('Événements liés')}</h3>
            <ol className="space-y-2">{e.lies.map((l) => <li key={l} className="border-l-2 border-brand-200 py-1 pl-3 font-medium">{t(l)}</li>)}</ol>
          </>
        )}
        <p className="mt-6 flex items-start gap-2 rounded-xl bg-papier px-4 py-3 text-[13px] text-encre-doux">
          <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />{t('Les mots de passe, clés et jetons ne sont jamais enregistrés dans le journal. Cet événement ne peut être ni modifié ni supprimé.')}
        </p>
      </div>
    </Drawer>
  );
}
