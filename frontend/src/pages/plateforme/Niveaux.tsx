import clsx from 'clsx';
import { AlertTriangle, ArrowDown, ArrowUp, Eye, EyeOff, Info, Pencil, Plus } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Button, IconButton, Modal, PageHeader, Panel, Pill, Segmented, useToast } from '../../components/kit';
import { api, ErreurApi, MODE_API } from '../../lib/api';
import { noterJournal } from '../../lib/journal';
import { useServeur } from '../../lib/serveur';
import {
  CYCLES, ENSEIGNEMENTS, SOUS_SYSTEMES, deplacer, ecrireCatalogue, erreurLibelle, estSecondaire, lireCatalogue, niveauxDe, seriesDe,
  type Catalogue, type Cycle, type Enseignement, type Niveau, type Serie, type SousSysteme,
} from '../../lib/niveaux';
import { t } from '@/lib/langue';

/*
 * Super Admin : Niveaux et séries (décision 067).
 * Liste commune à toutes les écoles : chaque école ne voit que sa section (les deux si bilingue)
 * et son enseignement. On ajoute, on renomme, on range, on désactive ; on ne supprime jamais.
 */

type Edition =
  | { type: 'niveau'; enseignement: Enseignement; niveau: Niveau | null }
  | { type: 'serie'; enseignement: Enseignement; serie: Serie | null };

const libelleEnseignement = (e: Enseignement) => ENSEIGNEMENTS.find((x) => x.value === e)?.label ?? e;

export default function Niveaux() {
  const toast = useToast();
  const [local, setLocal] = useState<Catalogue>(lireCatalogue);
  const serveur = useServeur<CatalogueApi>(MODE_API ? '/plateforme/niveaux-et-series' : null);
  const c = MODE_API ? depuisServeur(serveur.donnees) : local;
  const [section, setSection] = useState<SousSysteme>('francophone');
  const [edition, setEdition] = useState<Edition | null>(null);
  useEffect(() => { if (!MODE_API) ecrireCatalogue(local); }, [local]);

  // Démonstration : le catalogue change dans ce navigateur. Serveur : chaque différence est envoyée, puis la liste est relue.
  // Serveur : une seule modification à la fois, calculée sur la liste relue (sinon deux clics rapides s'écrasent).
  const [envoiSur, setEnvoiSur] = useState<CatalogueApi | null>(null);
  const occupe = MODE_API && (serveur.donnees === null || envoiSur === serveur.donnees);
  const setC = (f: (x: Catalogue) => Catalogue) => {
    if (!MODE_API) return setLocal(f);
    if (occupe) return toast(t('Patientez : la modification précédente est en cours d’enregistrement.'));
    setEnvoiSur(serveur.donnees);
    envoyerDifferences(c, f(c)).catch((e) => toast(e instanceof ErreurApi ? t(e.premier) : t('Le changement n’a pas pu être enregistré.'))).finally(serveur.recharger);
  };
  const journal = (action: string, detail: string) => { if (!MODE_API) noterJournal({ ecole: 'Plateforme', categorie: 'parametre', action, detail, sensible: true }); };
  const nomSection = SOUS_SYSTEMES.find((s) => s.value === section)?.label ?? section;

  const basculerNiveau = (n: Niveau) => {
    setC((x) => ({ ...x, niveaux: x.niveaux.map((y) => (y.id === n.id ? { ...y, actif: !y.actif } : y)) }));
    journal(n.actif ? 'Niveau désactivé' : 'Niveau réactivé', `${n.libelle} · ${nomSection} · ${libelleEnseignement(n.enseignement)}`);
    toast(n.actif ? t('« {libelle} » n’est plus proposé aux nouvelles classes.', { libelle: n.libelle }) : t('« {libelle} » est de nouveau proposé.', { libelle: n.libelle }));
  };

  return (
    <>
      {!MODE_API && (
        <div className="mb-5 flex items-start gap-2.5 rounded-xl bg-feutre-50 px-4 py-2.5 text-[13.5px] font-semibold text-feutre-700">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          {t('Démonstration — les changements sont gardés dans ce navigateur ; en production, ils seront enregistrés sur le serveur.')}
        </div>
      )}
      {MODE_API && serveur.erreur && <p role="alert" className="mb-5 text-sm font-semibold text-stylo-700">{t(serveur.erreur)}</p>}
      <PageHeader
        title={t('Niveaux et séries')}
        lead="Les classes que les écoles peuvent créer. Chaque école ne voit que sa section et son enseignement : un collège francophone voit 6e à Tle, une école bilingue voit les deux sections."
      />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <Segmented
          label={t('Section')}
          value={section}
          onChange={setSection}
          options={SOUS_SYSTEMES.map((s) => ({ ...s, count: c.niveaux.filter((n) => n.sousSysteme === s.value && n.actif).length }))}
        />
        <p className="flex items-center gap-2 text-[13px] text-encre-doux">
          <Info className="size-4 shrink-0 text-encre-pale" aria-hidden />
          {t('Aucune suppression : un niveau déjà utilisé par des classes se désactive.')}
        </p>
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        {ENSEIGNEMENTS.map(({ value: en, label }) => {
          const niveaux = niveauxDe(c, section, en);
          const series = seriesDe(c, section, en);
          return (
            <Panel key={en} className="flex flex-col overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 pb-3 pt-5 sm:px-6">
                <div className="min-w-0">
                  <h2 className="text-[17px] font-semibold">{t(label)}</h2>
                  <p className="mt-0.5 text-[13px] text-encre-doux">
                    {niveaux.filter((n) => n.actif).length} {t('niveau')}{niveaux.filter((n) => n.actif).length > 1 ? 'x' : ''} {t('proposé')}{niveaux.filter((n) => n.actif).length > 1 ? 's' : ''}
                  </p>
                </div>
                <Button variant="secondary" size="sm" icon={Plus} onClick={() => setEdition({ type: 'niveau', enseignement: en, niveau: null })}>
                  {t('Ajouter un niveau')}
                </Button>
              </div>

              <ol className="border-t border-papier-ligne/70" aria-label={t('Niveaux {label}, dans l’ordre', { label })}>
                {niveaux.map((n, i) => {
                  const nouveauCycle = n.cycle && n.cycle !== niveaux[i - 1]?.cycle;
                  return (
                    <li key={n.id}>
                      {nouveauCycle && (
                        <p className="bg-papier/60 px-4 py-1.5 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-encre-doux sm:px-6">{t(CYCLES[n.cycle as Cycle])}</p>
                      )}
                      <div className={clsx('flex items-center gap-2 border-b border-papier-ligne/60 px-4 py-2 sm:gap-3 sm:px-6 sm:py-2.5', !n.actif && 'bg-papier/40')}>
                        <span className={clsx('hidden size-7 shrink-0 place-items-center min-[400px]:grid rounded-lg text-[12.5px] font-bold chiffres', n.actif ? 'bg-brand-50 text-brand-800' : 'bg-papier-2 text-encre-pale')}>
                          {i + 1}
                        </span>
                        <span className={clsx('min-w-0 flex-1 break-words font-semibold leading-snug', !n.actif && 'text-encre-pale line-through decoration-encre-pale/50')}>{t(n.libelle)}</span>
                        {!n.actif && <Pill tone="neutre" dot={false}>{t('Désactivé')}</Pill>}
                        <div className="flex shrink-0 items-center gap-0.5">
                          <IconButton icon={ArrowUp} label={t('Monter {libelle}', { libelle: n.libelle })} onClick={i === 0 ? undefined : () => setC((x) => deplacer(x, n.id, -1))} className={i === 0 ? 'invisible' : undefined} />
                          <IconButton icon={ArrowDown} label={t('Descendre {libelle}', { libelle: n.libelle })} onClick={i === niveaux.length - 1 ? undefined : () => setC((x) => deplacer(x, n.id, 1))} className={i === niveaux.length - 1 ? 'invisible' : undefined} />
                          <IconButton icon={Pencil} label={t('Renommer {libelle}', { libelle: n.libelle })} onClick={() => setEdition({ type: 'niveau', enseignement: en, niveau: n })} />
                          <IconButton icon={n.actif ? EyeOff : Eye} label={n.actif ? t('Désactiver {libelle}', { libelle: n.libelle }) : t('Réactiver {libelle}', { libelle: n.libelle })} onClick={() => basculerNiveau(n)} />
                        </div>
                      </div>
                    </li>
                  );
                })}
                {!niveaux.length && <li className="px-4 py-6 text-center text-[13.5px] text-encre-doux sm:px-6">{t('Aucun niveau pour l’instant.')}</li>}
              </ol>

              {estSecondaire(en) && (
                <div className="mt-auto px-4 py-4 sm:px-6">
                  <div className="mb-2.5 flex items-center justify-between gap-3">
                    <p className="text-[13.5px] font-semibold">{t('Séries')}</p>
                    <button type="button" onClick={() => setEdition({ type: 'serie', enseignement: en, serie: null })} className="inline-flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-[13px] font-semibold text-brand-700 hover:bg-brand-50">
                      <Plus className="size-3.5" aria-hidden />{t('Ajouter une série')}
                    </button>
                  </div>
                  <ul className="flex flex-wrap gap-2" aria-label={t('Séries {label}', { label })}>
                    {series.map((s) => (
                      <li key={s.id}>
                        <button
                          type="button"
                          onClick={() => setEdition({ type: 'serie', enseignement: en, serie: s })}
                          aria-label={t('Modifier la série {libelle}{v2}', { libelle: s.libelle, v2: s.actif ? '' : ' (désactivée)' })}
                          className={clsx(
                            'inline-flex min-h-9 cursor-pointer items-center rounded-[10px] px-3.5 text-[13.5px] font-semibold ring-1 ring-inset transition-colors',
                            s.actif ? 'bg-white text-encre ring-papier-ligne hover:ring-brand-300' : 'bg-papier text-encre-pale line-through ring-papier-ligne/60',
                          )}
                        >
                          {t(s.libelle)}
                        </button>
                      </li>
                    ))}
                    {!series.length && <li className="text-[13px] text-encre-doux">{t('Aucune série. Les écoles créeront leurs classes sans série.')}</li>}
                  </ul>
                </div>
              )}
            </Panel>
          );
        })}
      </div>

      {edition?.type === 'niveau' && (
        <ModalNiveau
          niveau={edition.niveau}
          titreListe={`${nomSection} · ${libelleEnseignement(edition.enseignement)}`}
          avecCycle={estSecondaire(edition.enseignement)}
          existants={niveauxDe(c, section, edition.enseignement)}
          onClose={() => setEdition(null)}
          onValider={(v) => {
            const avant = edition.niveau;
            if (avant) {
              setC((x) => ({ ...x, niveaux: x.niveaux.map((y) => (y.id === avant.id ? { ...y, ...v } : y)) }));
              journal('Niveau modifié', `${avant.libelle} → ${v.libelle} · ${nomSection} · ${libelleEnseignement(edition.enseignement)}`);
            } else {
              setC((x) => {
                const liste = niveauxDe(x, section, edition.enseignement);
                const id = Math.max(0, ...x.niveaux.map((y) => y.id)) + 1;
                const ordre = Math.max(0, ...liste.map((y) => y.ordre)) + 1;
                return { ...x, niveaux: [...x.niveaux, { id, sousSysteme: section, enseignement: edition.enseignement, ordre, ...v }] };
              });
              journal('Niveau ajouté', `${v.libelle} · ${nomSection} · ${libelleEnseignement(edition.enseignement)}`);
            }
            setEdition(null);
            toast(avant ? t('Niveau enregistré.') : t('« {libelle} » ajouté à la fin de la liste.', { libelle: v.libelle }));
          }}
        />
      )}
      {edition?.type === 'serie' && (
        <ModalSerie
          serie={edition.serie}
          titreListe={`${nomSection} · ${libelleEnseignement(edition.enseignement)}`}
          existants={seriesDe(c, section, edition.enseignement)}
          onClose={() => setEdition(null)}
          onValider={(v) => {
            const avant = edition.serie;
            if (avant) {
              setC((x) => ({ ...x, series: x.series.map((y) => (y.id === avant.id ? { ...y, ...v } : y)) }));
              journal('Série modifiée', `${avant.libelle} → ${v.libelle}${v.actif ? '' : ' (désactivée)'} · ${nomSection} · ${libelleEnseignement(edition.enseignement)}`);
            } else {
              setC((x) => ({ ...x, series: [...x.series, { id: Math.max(0, ...x.series.map((y) => y.id)) + 1, sousSysteme: section, enseignement: edition.enseignement, ...v }] }));
              journal('Série ajoutée', `${v.libelle} · ${nomSection} · ${libelleEnseignement(edition.enseignement)}`);
            }
            setEdition(null);
            toast(avant ? t('Série enregistrée.') : t('Série « {libelle} » ajoutée.', { libelle: v.libelle }));
          }}
        />
      )}
    </>
  );
}

/* ---------- Mode serveur (GET/POST/PUT /plateforme/niveaux-et-series, niveaux, series) ---------- */
interface NiveauApi { id: number; sous_systeme: SousSysteme; enseignement: Enseignement; libelle: string; cycle: Cycle | null; ordre: number; actif: boolean }
interface SerieApi { id: number; sous_systeme: SousSysteme; enseignement: Enseignement; libelle: string; actif: boolean }
interface CatalogueApi { niveaux: NiveauApi[]; series: SerieApi[] }

function depuisServeur(d: CatalogueApi | null): Catalogue {
  return {
    v: 1,
    niveaux: (d?.niveaux ?? []).map(({ sous_systeme, ...n }) => ({ ...n, sousSysteme: sous_systeme, actif: !!n.actif })),
    series: (d?.series ?? []).map(({ sous_systeme, ...x }) => ({ ...x, sousSysteme: sous_systeme, actif: !!x.actif })),
  };
}

/** Envoie au serveur ce qui a changé entre deux catalogues : un nouvel élément est créé, un élément modifié est mis à jour. */
async function envoyerDifferences(avant: Catalogue, apres: Catalogue): Promise<void> {
  for (const n of apres.niveaux) {
    const a = avant.niveaux.find((x) => x.id === n.id);
    if (!a) {
      const cree = await api<{ data: { id: number } }>('/plateforme/niveaux', 'POST', { sous_systeme: n.sousSysteme, enseignement: n.enseignement, libelle: n.libelle, cycle: n.cycle, ordre: n.ordre });
      if (!n.actif) await api(`/plateforme/niveaux/${cree.data.id}`, 'PUT', { actif: false });
    } else if (a.libelle !== n.libelle || a.cycle !== n.cycle || a.ordre !== n.ordre || a.actif !== n.actif) {
      await api(`/plateforme/niveaux/${n.id}`, 'PUT', { libelle: n.libelle, cycle: n.cycle, ordre: n.ordre, actif: n.actif });
    }
  }
  for (const x of apres.series) {
    const a = avant.series.find((y) => y.id === x.id);
    if (!a) {
      const cree = await api<{ data: { id: number } }>('/plateforme/series', 'POST', { sous_systeme: x.sousSysteme, enseignement: x.enseignement, libelle: x.libelle });
      if (!x.actif) await api(`/plateforme/series/${cree.data.id}`, 'PUT', { actif: false });
    } else if (a.libelle !== x.libelle || a.actif !== x.actif) await api(`/plateforme/series/${x.id}`, 'PUT', { libelle: x.libelle, actif: x.actif });
  }
}

function Champ({ label, children, note }: { label: string; children: ReactNode; note?: string }) {
  return (
    <label className="block min-w-0">
      <span className="field-label">{t(label)}</span>
      {children}
      {note && <span className="mt-1.5 block text-[12.5px] text-encre-doux">{t(note)}</span>}
    </label>
  );
}

function CaseActif({ actif, onChange, texte }: { actif: boolean; onChange: (v: boolean) => void; texte: string }) {
  return (
    <label className="mt-4 flex cursor-pointer items-center gap-2.5 text-sm">
      <input type="checkbox" checked={actif} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-[rgb(var(--brand-700))]" />
      {t(texte)}
    </label>
  );
}

function ModalNiveau({ niveau, titreListe, avecCycle, existants, onClose, onValider }: {
  niveau: Niveau | null;
  titreListe: string;
  avecCycle: boolean;
  existants: Niveau[];
  onClose: () => void;
  onValider: (v: { libelle: string; cycle: Cycle | null; actif: boolean }) => void;
}) {
  const [libelle, setLibelle] = useState(niveau?.libelle ?? '');
  const [cycle, setCycle] = useState<Cycle>(niveau?.cycle ?? 'premier');
  const [actif, setActif] = useState(niveau?.actif ?? true);
  const erreur = erreurLibelle(libelle, existants, niveau?.id);
  return (
    <Modal
      title={niveau ? t('Modifier « {libelle} »', { libelle: niveau.libelle }) : t('Ajouter un niveau')}
      lead={niveau ? `${titreListe}. Les classes qui ont déjà ce niveau prennent le nouveau nom.` : `${titreListe}. Il sera placé à la fin ; rangez-le ensuite avec les flèches.`}
      onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>{t('Annuler')}</Button><Button disabled={!!erreur} onClick={() => onValider({ libelle: libelle.trim(), cycle: avecCycle ? cycle : null, actif })}>{t('Enregistrer')}</Button></>}
    >
      <div className={clsx('grid gap-4', avecCycle && 'sm:grid-cols-2')}>
        <Champ label={t('Nom du niveau')} note="Exemple : 4e, Form 1, CM2"><input className="field-input" value={libelle} maxLength={30} onChange={(e) => setLibelle(e.target.value)} autoFocus /></Champ>
        {avecCycle && (
          <Champ label={t('Cycle')}>
            <select className="field-input" value={cycle} onChange={(e) => setCycle(e.target.value as Cycle)}>
              {(Object.keys(CYCLES) as Cycle[]).map((k) => <option key={k} value={k}>{t(CYCLES[k])}</option>)}
            </select>
          </Champ>
        )}
      </div>
      <CaseActif actif={actif} onChange={setActif} texte={t('Proposé aux écoles pour leurs nouvelles classes')} />
      {libelle && erreur && <p role="alert" className="mt-4 text-sm font-semibold text-stylo-700">{t(erreur)}</p>}
    </Modal>
  );
}

function ModalSerie({ serie, titreListe, existants, onClose, onValider }: {
  serie: Serie | null;
  titreListe: string;
  existants: Serie[];
  onClose: () => void;
  onValider: (v: { libelle: string; actif: boolean }) => void;
}) {
  const [libelle, setLibelle] = useState(serie?.libelle ?? '');
  const [actif, setActif] = useState(serie?.actif ?? true);
  const erreur = erreurLibelle(libelle, existants, serie?.id);
  return (
    <Modal
      title={serie ? t('Modifier la série « {libelle} »', { libelle: serie.libelle }) : t('Ajouter une série')}
      lead={`${titreListe}. Les écoles concernées la voient aussitôt en créant une classe.`}
      onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>{t('Annuler')}</Button><Button disabled={!!erreur} onClick={() => onValider({ libelle: libelle.trim(), actif })}>{t('Enregistrer')}</Button></>}
    >
      <Champ label={t('Nom de la série')} note="Exemple : D, TI, Science, F4"><input className="field-input" value={libelle} maxLength={30} onChange={(e) => setLibelle(e.target.value)} autoFocus /></Champ>
      <CaseActif actif={actif} onChange={setActif} texte={t('Proposée aux écoles pour leurs nouvelles classes')} />
      {libelle && erreur && <p role="alert" className="mt-4 text-sm font-semibold text-stylo-700">{t(erreur)}</p>}
    </Modal>
  );
}
