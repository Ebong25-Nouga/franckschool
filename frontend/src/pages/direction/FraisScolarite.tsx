import { CalendarClock, History, Loader2, Pencil, Plus, Save, Trash2, Wand2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bloc, Titre } from '@/components/espace';
import { Button, EmptyState, IconButton, Modal, Pill, Table, Td, useToast } from '@/components/kit';
import { cn } from '@/lib/utils';
import { Champ, dateFr, dateHeureFr, montant, nombre, Note, Saisie } from '../secretariat/commun';
import { ErreurApi, MODE_API } from '@/lib/api';
import { sommeTranches, type FraisNiveau, type TrancheFrais } from '../secretariat/donnees';
import { useSecretariat, visibles } from '../secretariat/store';
import { useFrais, type NiveauFrais } from './useFrais';
import { t } from '@/lib/langue';

/**
 * Frais de scolarité (étape 5a, décision 084).
 * Seule l'administration de l'école fixe le prix de l'année d'un niveau et ses tranches.
 * Les tranches sont un repère avec des dates : le parent paie ce qu'il a, l'argent va à la tranche la plus ancienne.
 */

const COULEURS = ['bg-brand-700', 'bg-brand-400', 'bg-feutre', 'bg-valide', 'bg-stylo', 'bg-orange'];
const chiffres = (v: string) => Number(v.replace(/\D/g, '')) || 0;

/** Barre qui montre la part de chaque tranche dans le prix de l'année. */
function BarreTranches({ tranches }: { tranches: TrancheFrais[] }) {
  const total = sommeTranches(tranches) || 1;
  return (
    <div className="flex h-2 overflow-hidden rounded-full bg-papier-2" aria-hidden>
      {tranches.map((tv, i) => (
        <span key={i} className={cn('h-full border-r-2 border-white last:border-r-0', COULEURS[i % COULEURS.length])} style={{ width: `${(tv.montant / total) * 100}%` }} />
      ))}
    </div>
  );
}

function ListeTranches({ tranches }: { tranches: TrancheFrais[] }) {
  return (
    <ul className="mt-4 space-y-2.5">
      {tranches.map((tv, i) => (
        <li key={i} className="flex items-start gap-2.5 text-[14px]">
          <span className={cn('mt-[7px] size-2 shrink-0 rounded-full', COULEURS[i % COULEURS.length])} aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block font-medium leading-snug">{t(tv.libelle)}</span>
            <span className="block text-[12.5px] text-encre-doux">{t('avant le')} {dateFr(tv.limite)}</span>
          </span>
          <span className="shrink-0 text-right font-semibold chiffres">{nombre(tv.montant)}</span>
        </li>
      ))}
    </ul>
  );
}

function CarteNiveau({ n, onModifier }: { n: NiveauFrais; onModifier?: () => void }) {
  const { f, classes, eleves } = n;
  const dernier = f.historique[0];
  return (
    <article className="flex flex-col rounded-[22px] bg-white p-5 shadow-feuille sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-xl font-bold tracking-[-0.02em]">{t(f.niveau)}</h2>
          {classes !== null && eleves !== null && <p className="mt-0.5 text-[13px] text-encre-doux">{classes.length ? classes.join(', ') : t('Aucune classe')} · {eleves} {t('élève')}{eleves > 1 ? 's' : ''}</p>}
        </div>
        {onModifier && <Button size="sm" variant="ghost" icon={Pencil} onClick={onModifier} aria-label={t('{v1} les frais de {niveau}', { v1: n.aFixer ? 'Fixer' : 'Modifier', niveau: f.niveau })}>{n.aFixer ? t('Fixer') : t('Modifier')}</Button>}
      </div>
      {n.aFixer ? (
        <p className="mt-4 rounded-xl bg-papier px-4 py-3 text-[14px] text-encre-doux">{t('Prix pas encore fixé pour cette année.')}</p>
      ) : (
      <>
      <p className="mt-4 font-display text-[32px] font-extrabold leading-none tracking-[-0.04em] chiffres">
        {nombre(f.total)}
        <span className="ml-1.5 text-sm font-semibold tracking-normal text-encre-doux">{t('FCFA / an')}</span>
      </p>
      <div className="mt-4"><BarreTranches tranches={f.tranches} /></div>
      <ListeTranches tranches={f.tranches} />
      <p className={cn('mt-auto pt-4 text-[12.5px]', dernier ? 'font-semibold text-brand-700' : 'text-encre-doux')}>
        {dernier ? <>{t('Modifié le')} {dateHeureFr(dernier.quand)} {t('par')} {t(dernier.par)}</> : t('Prix de départ de l’année')}
      </p>
      </>
      )}
    </article>
  );
}

function ModifierFrais({ n, enregistrer: envoyer, onClose }: { n: NiveauFrais; enregistrer: ReturnType<typeof useFrais>['enregistrer']; onClose: () => void }) {
  const { f } = n;
  const { etat } = useSecretariat();
  const toast = useToast();
  const [envoi, setEnvoi] = useState(false);
  const [erreurServeur, setErreurServeur] = useState('');
  const [total, setTotal] = useState(f.total);
  const [tranches, setTranches] = useState<TrancheFrais[]>(f.tranches);
  const [motif, setMotif] = useState('');

  const somme = sommeTranches(tranches);
  const ecart = total - somme;
  const classes = n.classes ?? [];
  // Démonstration seulement : le serveur ne renvoie pas les élèves sur cette page.
  const elevesNiveau = MODE_API ? [] : visibles(etat.eleves).filter((e) => classes.includes(e.classe));
  const tropPaye = elevesNiveau.filter((e) => e.paye > total);
  const datesEnOrdre = tranches.every((tv, i) => i === 0 || tv.limite >= tranches[i - 1].limite);
  const erreur =
    total <= 0 ? 'Indiquez le prix de l’année.'
    : tranches.length === 0 ? 'Il faut au moins une tranche.'
    : tranches.some((tv) => !tv.libelle.trim()) ? 'Chaque tranche a besoin d’un nom.'
    : tranches.some((tv) => tv.montant <= 0) ? 'Chaque tranche a besoin d’un montant.'
    : tranches.some((tv) => !/^\d{4}-\d{2}-\d{2}$/.test(tv.limite)) ? 'Chaque tranche a besoin d’une date limite.'
    : !datesEnOrdre ? 'Les dates limites doivent aller de la plus proche à la plus lointaine.'
    : ecart > 0 ? `La somme des tranches ne fait pas le prix : il manque ${montant(ecart)}.`
    : ecart < 0 ? `La somme des tranches dépasse le prix de ${montant(-ecart)}.`
    : null;
  const change = total !== f.total || JSON.stringify(tranches) !== JSON.stringify(f.tranches);

  const maj = (i: number, patch: Partial<TrancheFrais>) => setTranches((l) => l.map((tv, j) => (j === i ? { ...tv, ...patch } : tv)));
  const ajuster = () => setTranches((l) => l.map((tv, j) => (j === l.length - 1 ? { ...tv, montant: Math.max(0, tv.montant + ecart) } : tv)));
  const enregistrer = async () => {
    if (erreur || !change || envoi) return;
    setEnvoi(true);
    setErreurServeur('');
    try {
      await envoyer(f, total, tranches.map((tv) => ({ ...tv, libelle: tv.libelle.trim() })), motif.trim());
      toast(MODE_API ? t('Frais de {niveau} enregistrés. Les parents voient le nouveau reste à payer.', { niveau: f.niveau }) : t('Frais de {niveau} enregistrés. Les parents sont prévenus.', { niveau: f.niveau }));
      onClose();
    } catch (e) {
      setErreurServeur(e instanceof ErreurApi ? e.premier : 'L’enregistrement a échoué. Réessayez.');
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <Modal
      title={t('Frais de {niveau}', { niveau: f.niveau })}
      lead="Le prix de l’année et les tranches. Les tranches sont un repère avec des dates : le parent paie ce qu’il a."
      onClose={onClose}
      width="max-w-2xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>{t('Annuler')}</Button>
          <Button icon={envoi ? Loader2 : Save} disabled={!!erreur || !change || envoi} onClick={() => void enregistrer()}>{envoi ? t('Enregistrement…') : t('Enregistrer')}</Button>
        </>
      }
    >
      <div className="space-y-5">
        <Champ label={t('Prix de l’année (FCFA)')} aide={total !== f.total ? t('Avant : {v1}', { v1: montant(f.total) }) : undefined}>
          <Saisie inputMode="numeric" value={total ? nombre(total) : ''} onChange={(e) => setTotal(chiffres(e.target.value))} className="font-display text-lg font-bold chiffres" />
        </Champ>

        <fieldset>
          <legend className="field-label">{t('Tranches')}</legend>
          <div className="mt-1 hidden grid-cols-[1fr_130px_150px_40px] gap-2 px-0.5 text-[12px] font-semibold text-encre-doux sm:grid" aria-hidden>
            <span>{t('Nom')}</span><span>{t('Montant')}</span><span>{t('Date limite')}</span><span />
          </div>
          <ul className="mt-1 space-y-3 sm:space-y-2">
            {tranches.map((tv, i) => (
              <li key={i} className="grid grid-cols-[1fr_1fr_40px] items-center gap-2 rounded-xl bg-papier/60 p-2.5 sm:grid-cols-[1fr_130px_150px_40px] sm:bg-transparent sm:p-0">
                <Saisie value={tv.libelle} onChange={(e) => maj(i, { libelle: e.target.value })} aria-label={t('Nom de la tranche {v1}', { v1: i + 1 })} className="col-span-3 sm:col-span-1" />
                <Saisie inputMode="numeric" value={tv.montant ? nombre(tv.montant) : ''} onChange={(e) => maj(i, { montant: chiffres(e.target.value) })} aria-label={t('Montant de la tranche {v1}', { v1: i + 1 })} className="chiffres" />
                <Saisie type="date" value={tv.limite} onChange={(e) => maj(i, { limite: e.target.value })} aria-label={t('Date limite de la tranche {v1}', { v1: i + 1 })} />
                {tranches.length > 1 ? <IconButton icon={Trash2} tone="stylo" label={t('Retirer la tranche {v1}', { v1: i + 1 })} onClick={() => setTranches((l) => l.filter((_, j) => j !== i))} /> : <span />}
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <button type="button" onClick={() => setTranches((l) => [...l, { libelle: `${l.length}e tranche`, montant: Math.max(0, ecart), limite: l.at(-1)?.limite ?? '' }])} className="flex cursor-pointer items-center gap-1.5 text-[13px] font-semibold text-brand-700 hover:underline">
              <Plus className="size-3.5" aria-hidden />{t('Ajouter une tranche')}
            </button>
            <p className={cn('text-[13px] font-semibold chiffres', ecart === 0 ? 'text-valide' : 'text-stylo')} aria-live="polite">
              {t('Somme des tranches :')} {montant(somme)}{ecart === 0 ? t(' · juste') : ''}
            </p>
          </div>
          {ecart !== 0 && tranches.length > 0 && (
            <button type="button" onClick={ajuster} className="mt-2 flex cursor-pointer items-center gap-1.5 text-[13px] font-semibold text-brand-700 hover:underline">
              <Wand2 className="size-3.5" aria-hidden />{t('Mettre la différence sur «')} {t(tranches.at(-1)!.libelle)} »
            </button>
          )}
        </fieldset>

        <Champ label={t('Raison du changement (facultatif)')} aide={t('Gardée dans l’historique. Exemple : « décision du conseil d’établissement du 10/12 »')}>
          <Saisie value={motif} onChange={(e) => setMotif(e.target.value)} maxLength={200} />
        </Champ>

        {erreur && change && <p className="rounded-xl bg-stylo-50 px-4 py-3 text-[13.5px] font-semibold text-stylo-700" role="alert">{t(erreur)}</p>}
        {erreurServeur && <p className="rounded-xl bg-stylo-50 px-4 py-3 text-[13.5px] font-semibold text-stylo-700" role="alert">{t(erreurServeur)}</p>}
        {change && !erreur && (
          <Note>
            {MODE_API
              ? t('Les parents des élèves de {niveau} voient le nouveau prix dans leur espace. Le changement est écrit dans le journal (qui, quand, avant et après).', { niveau: f.niveau })
              : t('Les parents de {v1} ({length} élève{v3}) recevront un avis.', { v1: classes.join(', ') || f.niveau, length: elevesNiveau.length, v3: elevesNiveau.length > 1 ? 's' : '' })}{' '}
            {t('L’argent déjà payé reste compté et les reçus restent valables : seul le reste à payer change.')}
          </Note>
        )}
        {change && tropPaye.length > 0 && (
          <Note ton="feutre">
            {tropPaye.length} {t('élève')}{tropPaye.length > 1 ? t('s ont') : ' a'} {t('déjà payé plus que ce nouveau prix :')} {tropPaye.slice(0, 3).map((e) => `${e.nom} ${e.prenom}`).join(', ')}{tropPaye.length > 3 ? '…' : ''}{t('. La différence pourra être remboursée.')}
          </Note>
        )}
      </div>
    </Modal>
  );
}

/** Historique de tous les changements de prix (le plus récent en haut). */
function HistoriqueFrais({ frais }: { frais: FraisNiveau[] }) {
  const lignes = frais.flatMap((f) => f.historique.map((h) => ({ ...h, niveau: f.niveau }))).sort((a, b) => b.quand.localeCompare(a.quand));
  return (
    <Bloc titre={t('Historique des changements')} icone={History} className="mt-6">
      {lignes.length === 0 ? (
        <EmptyState icon={History} title={t('Aucun changement')} text="Chaque changement de prix ou de tranches sera noté ici : qui, quand, l’ancien et le nouveau prix." />
      ) : (
        <Table caption="Historique des changements de frais" head={['Date', 'Niveau', 'Changement', 'Par']} minWidth={640}>
          {lignes.map((h, i) => (
            <tr key={i}>
              <Td className="whitespace-nowrap text-[13px]">{dateHeureFr(h.quand)}</Td>
              <Td className="font-semibold">{t(h.niveau)}</Td>
              <Td>
                {h.totalAvant !== h.totalApres ? (
                  <p className="chiffres"><span className="text-encre-doux line-through">{montant(h.totalAvant)}</span> → <b>{montant(h.totalApres)}</b></p>
                ) : (
                  <p>{t('Tranches changées, prix inchangé (')}{montant(h.totalApres)})</p>
                )}
                <p className="text-xs text-encre-doux">{h.tranchesAvant} → {h.tranchesApres} {t('tranche(s)')}{h.motif ? ` · ${h.motif}` : ''}</p>
              </Td>
              <Td className="text-[13px]">{t(h.par)}</Td>
            </tr>
          ))}
        </Table>
      )}
    </Bloc>
  );
}

/** Page de l'administration de l'école : seule elle peut changer les prix. */
function Etat({ chargement, erreur }: { chargement: boolean; erreur: string }) {
  if (chargement) return <p className="flex items-center gap-2 py-10 text-encre-doux" role="status"><Loader2 className="size-4 animate-spin" aria-hidden />{t('Chargement des frais…')}</p>;
  return erreur ? <p className="rounded-xl bg-stylo-50 px-4 py-3 font-semibold text-stylo-700" role="alert">{t(erreur)}</p> : null;
}

export default function FraisScolarite() {
  const { niveaux, annee, peutModifier, chargement, erreur, enregistrer } = useFrais();
  const [edition, setEdition] = useState<NiveauFrais | null>(null);
  return (
    <>
      <Titre
        kicker="Finances"
        titre={t('Frais de scolarité')}
        texte={t('Le prix de l’année{v1} de chaque niveau et ses tranches. Seule l’administration peut les changer ; le secrétariat et les parents voient les changements tout de suite.', { v1: annee ? ` ${annee}` : '' })}
      />
      <div className="mb-6">
        <Note>{t('Les tranches sont un repère avec des dates limites. Le parent peut payer le montant qu’il a : l’argent va d’abord à la tranche la plus ancienne. Exemple : 70 000 FCFA → la 1re tranche est complétée, le reste va sur la suivante.')}</Note>
      </div>
      <Etat chargement={chargement} erreur={erreur} />
      {!chargement && !erreur && MODE_API && !annee && <EmptyState icon={CalendarClock} title={t('Aucune année active')} text="Activez l’année scolaire dans les paramètres pour fixer ses frais." />}
      <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {niveaux.map((n) => (
          <CarteNiveau key={n.f.id} n={n} onModifier={peutModifier ? () => setEdition(n) : undefined} />
        ))}
      </div>
      {!chargement && <HistoriqueFrais frais={niveaux.map((n) => n.f)} />}
      {edition && <ModifierFrais n={edition} enregistrer={enregistrer} onClose={() => setEdition(null)} />}
    </>
  );
}

/** Vue du secrétariat : les prix fixés par l'administration, sans pouvoir les changer. */
export function FraisLecture({ direction }: { direction?: boolean }) {
  const { niveaux, chargement, erreur } = useFrais();
  const jour = new Date().toISOString().slice(0, 10);
  if (chargement || erreur) return <Etat chargement={chargement} erreur={erreur} />;
  return (
    <section className="rounded-[22px] bg-white shadow-feuille">
      <div className="flex flex-wrap items-center justify-between gap-3 p-5 sm:p-6">
        <p className="max-w-2xl text-[14px] text-encre-doux">{t('Prix fixés par l’administration de l’école.')}{direction ? '' : t(' Vous ne pouvez pas les changer ; en cas d’erreur, prévenez l’administration.')}</p>
        {direction ? <Link to="/direction/frais" className="text-[13px] font-semibold text-brand-700 hover:underline">{t('Modifier les frais')}</Link> : <Pill tone="neutre">{t('Lecture seule')}</Pill>}
      </div>
      <Table caption="Frais de scolarité de l’année" head={['Niveau', { label: 'Prix de l’année', align: 'right' }, 'Tranches', 'Prochaine date limite']} minWidth={720}>
        {niveaux.map(({ f, classes, aFixer }) => {
          const p = f.tranches.find((tv) => tv.limite >= jour);
          return (
            <tr key={f.id}>
              <Td><p className="font-semibold">{t(f.niveau)}</p>{classes && <p className="text-xs text-encre-doux">{classes.join(', ')}</p>}</Td>
              <Td className="whitespace-nowrap text-right font-semibold chiffres">{aFixer ? <span className="font-normal text-encre-doux">{t('Pas encore fixé')}</span> : montant(f.total)}</Td>
              <Td className="text-[13px]">{f.tranches.map((tv) => `${tv.libelle} ${nombre(tv.montant)}`).join(' · ') || '—'}</Td>
              <Td className="whitespace-nowrap text-[13px]">{p ? <span className="flex items-center gap-1.5"><CalendarClock className="size-3.5 text-encre-doux" aria-hidden />{t(p.libelle)}, {dateFr(p.limite)}</span> : '—'}</Td>
            </tr>
          );
        })}
      </Table>
    </section>
  );
}
