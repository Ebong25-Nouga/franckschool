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
      {tranches.map((t, i) => (
        <span key={i} className={cn('h-full border-r-2 border-white last:border-r-0', COULEURS[i % COULEURS.length])} style={{ width: `${(t.montant / total) * 100}%` }} />
      ))}
    </div>
  );
}

function ListeTranches({ tranches }: { tranches: TrancheFrais[] }) {
  return (
    <ul className="mt-4 space-y-2.5">
      {tranches.map((t, i) => (
        <li key={i} className="flex items-start gap-2.5 text-[14px]">
          <span className={cn('mt-[7px] size-2 shrink-0 rounded-full', COULEURS[i % COULEURS.length])} aria-hidden />
          <span className="min-w-0 flex-1">
            <span className="block font-medium leading-snug">{t.libelle}</span>
            <span className="block text-[12.5px] text-encre-doux">avant le {dateFr(t.limite)}</span>
          </span>
          <span className="shrink-0 text-right font-semibold chiffres">{nombre(t.montant)}</span>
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
          <h2 className="font-display text-xl font-bold tracking-[-0.02em]">{f.niveau}</h2>
          {classes !== null && eleves !== null && <p className="mt-0.5 text-[13px] text-encre-doux">{classes.length ? classes.join(', ') : 'Aucune classe'} · {eleves} élève{eleves > 1 ? 's' : ''}</p>}
        </div>
        {onModifier && <Button size="sm" variant="ghost" icon={Pencil} onClick={onModifier} aria-label={`${n.aFixer ? 'Fixer' : 'Modifier'} les frais de ${f.niveau}`}>{n.aFixer ? 'Fixer' : 'Modifier'}</Button>}
      </div>
      {n.aFixer ? (
        <p className="mt-4 rounded-xl bg-papier px-4 py-3 text-[14px] text-encre-doux">Prix pas encore fixé pour cette année.</p>
      ) : (
      <>
      <p className="mt-4 font-display text-[32px] font-extrabold leading-none tracking-[-0.04em] chiffres">
        {nombre(f.total)}
        <span className="ml-1.5 text-sm font-semibold tracking-normal text-encre-doux">FCFA / an</span>
      </p>
      <div className="mt-4"><BarreTranches tranches={f.tranches} /></div>
      <ListeTranches tranches={f.tranches} />
      <p className={cn('mt-auto pt-4 text-[12.5px]', dernier ? 'font-semibold text-brand-700' : 'text-encre-doux')}>
        {dernier ? <>Modifié le {dateHeureFr(dernier.quand)} par {dernier.par}</> : 'Prix de départ de l’année'}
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
  const datesEnOrdre = tranches.every((t, i) => i === 0 || t.limite >= tranches[i - 1].limite);
  const erreur =
    total <= 0 ? 'Indiquez le prix de l’année.'
    : tranches.length === 0 ? 'Il faut au moins une tranche.'
    : tranches.some((t) => !t.libelle.trim()) ? 'Chaque tranche a besoin d’un nom.'
    : tranches.some((t) => t.montant <= 0) ? 'Chaque tranche a besoin d’un montant.'
    : tranches.some((t) => !/^\d{4}-\d{2}-\d{2}$/.test(t.limite)) ? 'Chaque tranche a besoin d’une date limite.'
    : !datesEnOrdre ? 'Les dates limites doivent aller de la plus proche à la plus lointaine.'
    : ecart > 0 ? `La somme des tranches ne fait pas le prix : il manque ${montant(ecart)}.`
    : ecart < 0 ? `La somme des tranches dépasse le prix de ${montant(-ecart)}.`
    : null;
  const change = total !== f.total || JSON.stringify(tranches) !== JSON.stringify(f.tranches);

  const maj = (i: number, patch: Partial<TrancheFrais>) => setTranches((l) => l.map((t, j) => (j === i ? { ...t, ...patch } : t)));
  const ajuster = () => setTranches((l) => l.map((t, j) => (j === l.length - 1 ? { ...t, montant: Math.max(0, t.montant + ecart) } : t)));
  const enregistrer = async () => {
    if (erreur || !change || envoi) return;
    setEnvoi(true);
    setErreurServeur('');
    try {
      await envoyer(f, total, tranches.map((t) => ({ ...t, libelle: t.libelle.trim() })), motif.trim());
      toast(MODE_API ? `Frais de ${f.niveau} enregistrés. Les parents voient le nouveau reste à payer.` : `Frais de ${f.niveau} enregistrés. Les parents sont prévenus.`);
      onClose();
    } catch (e) {
      setErreurServeur(e instanceof ErreurApi ? e.premier : 'L’enregistrement a échoué. Réessayez.');
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <Modal
      title={`Frais de ${f.niveau}`}
      lead="Le prix de l’année et les tranches. Les tranches sont un repère avec des dates : le parent paie ce qu’il a."
      onClose={onClose}
      width="max-w-2xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Annuler</Button>
          <Button icon={envoi ? Loader2 : Save} disabled={!!erreur || !change || envoi} onClick={() => void enregistrer()}>{envoi ? 'Enregistrement…' : 'Enregistrer'}</Button>
        </>
      }
    >
      <div className="space-y-5">
        <Champ label="Prix de l’année (FCFA)" aide={total !== f.total ? `Avant : ${montant(f.total)}` : undefined}>
          <Saisie inputMode="numeric" value={total ? nombre(total) : ''} onChange={(e) => setTotal(chiffres(e.target.value))} className="font-display text-lg font-bold chiffres" />
        </Champ>

        <fieldset>
          <legend className="field-label">Tranches</legend>
          <div className="mt-1 hidden grid-cols-[1fr_130px_150px_40px] gap-2 px-0.5 text-[12px] font-semibold text-encre-doux sm:grid" aria-hidden>
            <span>Nom</span><span>Montant</span><span>Date limite</span><span />
          </div>
          <ul className="mt-1 space-y-3 sm:space-y-2">
            {tranches.map((t, i) => (
              <li key={i} className="grid grid-cols-[1fr_1fr_40px] items-center gap-2 rounded-xl bg-papier/60 p-2.5 sm:grid-cols-[1fr_130px_150px_40px] sm:bg-transparent sm:p-0">
                <Saisie value={t.libelle} onChange={(e) => maj(i, { libelle: e.target.value })} aria-label={`Nom de la tranche ${i + 1}`} className="col-span-3 sm:col-span-1" />
                <Saisie inputMode="numeric" value={t.montant ? nombre(t.montant) : ''} onChange={(e) => maj(i, { montant: chiffres(e.target.value) })} aria-label={`Montant de la tranche ${i + 1}`} className="chiffres" />
                <Saisie type="date" value={t.limite} onChange={(e) => maj(i, { limite: e.target.value })} aria-label={`Date limite de la tranche ${i + 1}`} />
                {tranches.length > 1 ? <IconButton icon={Trash2} tone="stylo" label={`Retirer la tranche ${i + 1}`} onClick={() => setTranches((l) => l.filter((_, j) => j !== i))} /> : <span />}
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <button type="button" onClick={() => setTranches((l) => [...l, { libelle: `${l.length}e tranche`, montant: Math.max(0, ecart), limite: l.at(-1)?.limite ?? '' }])} className="flex cursor-pointer items-center gap-1.5 text-[13px] font-semibold text-brand-700 hover:underline">
              <Plus className="size-3.5" aria-hidden />Ajouter une tranche
            </button>
            <p className={cn('text-[13px] font-semibold chiffres', ecart === 0 ? 'text-valide' : 'text-stylo')} aria-live="polite">
              Somme des tranches : {montant(somme)}{ecart === 0 ? ' · juste' : ''}
            </p>
          </div>
          {ecart !== 0 && tranches.length > 0 && (
            <button type="button" onClick={ajuster} className="mt-2 flex cursor-pointer items-center gap-1.5 text-[13px] font-semibold text-brand-700 hover:underline">
              <Wand2 className="size-3.5" aria-hidden />Mettre la différence sur « {tranches.at(-1)!.libelle} »
            </button>
          )}
        </fieldset>

        <Champ label="Raison du changement (facultatif)" aide="Gardée dans l’historique. Exemple : « décision du conseil d’établissement du 10/12 »">
          <Saisie value={motif} onChange={(e) => setMotif(e.target.value)} maxLength={200} />
        </Champ>

        {erreur && change && <p className="rounded-xl bg-stylo-50 px-4 py-3 text-[13.5px] font-semibold text-stylo-700" role="alert">{erreur}</p>}
        {erreurServeur && <p className="rounded-xl bg-stylo-50 px-4 py-3 text-[13.5px] font-semibold text-stylo-700" role="alert">{erreurServeur}</p>}
        {change && !erreur && (
          <Note>
            {MODE_API
              ? `Les parents des élèves de ${f.niveau} voient le nouveau prix dans leur espace. Le changement est écrit dans le journal (qui, quand, avant et après).`
              : `Les parents de ${classes.join(', ') || f.niveau} (${elevesNiveau.length} élève${elevesNiveau.length > 1 ? 's' : ''}) recevront un avis.`}{' '}
            L’argent déjà payé reste compté et les reçus restent valables : seul le reste à payer change.
          </Note>
        )}
        {change && tropPaye.length > 0 && (
          <Note ton="feutre">
            {tropPaye.length} élève{tropPaye.length > 1 ? 's ont' : ' a'} déjà payé plus que ce nouveau prix : {tropPaye.slice(0, 3).map((e) => `${e.nom} ${e.prenom}`).join(', ')}{tropPaye.length > 3 ? '…' : ''}. La différence pourra être remboursée.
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
    <Bloc titre="Historique des changements" icone={History} className="mt-6">
      {lignes.length === 0 ? (
        <EmptyState icon={History} title="Aucun changement" text="Chaque changement de prix ou de tranches sera noté ici : qui, quand, l’ancien et le nouveau prix." />
      ) : (
        <Table caption="Historique des changements de frais" head={['Date', 'Niveau', 'Changement', 'Par']} minWidth={640}>
          {lignes.map((h, i) => (
            <tr key={i}>
              <Td className="whitespace-nowrap text-[13px]">{dateHeureFr(h.quand)}</Td>
              <Td className="font-semibold">{h.niveau}</Td>
              <Td>
                {h.totalAvant !== h.totalApres ? (
                  <p className="chiffres"><span className="text-encre-doux line-through">{montant(h.totalAvant)}</span> → <b>{montant(h.totalApres)}</b></p>
                ) : (
                  <p>Tranches changées, prix inchangé ({montant(h.totalApres)})</p>
                )}
                <p className="text-xs text-encre-doux">{h.tranchesAvant} → {h.tranchesApres} tranche(s){h.motif ? ` · ${h.motif}` : ''}</p>
              </Td>
              <Td className="text-[13px]">{h.par}</Td>
            </tr>
          ))}
        </Table>
      )}
    </Bloc>
  );
}

/** Page de l'administration de l'école : seule elle peut changer les prix. */
function Etat({ chargement, erreur }: { chargement: boolean; erreur: string }) {
  if (chargement) return <p className="flex items-center gap-2 py-10 text-encre-doux" role="status"><Loader2 className="size-4 animate-spin" aria-hidden />Chargement des frais…</p>;
  return erreur ? <p className="rounded-xl bg-stylo-50 px-4 py-3 font-semibold text-stylo-700" role="alert">{erreur}</p> : null;
}

export default function FraisScolarite() {
  const { niveaux, annee, peutModifier, chargement, erreur, enregistrer } = useFrais();
  const [edition, setEdition] = useState<NiveauFrais | null>(null);
  return (
    <>
      <Titre
        kicker="Finances"
        titre="Frais de scolarité"
        texte={`Le prix de l’année${annee ? ` ${annee}` : ''} de chaque niveau et ses tranches. Seule l’administration peut les changer ; le secrétariat et les parents voient les changements tout de suite.`}
      />
      <div className="mb-6">
        <Note>Les tranches sont un repère avec des dates limites. Le parent peut payer le montant qu’il a : l’argent va d’abord à la tranche la plus ancienne. Exemple : 70 000 FCFA → la 1re tranche est complétée, le reste va sur la suivante.</Note>
      </div>
      <Etat chargement={chargement} erreur={erreur} />
      {!chargement && !erreur && MODE_API && !annee && <EmptyState icon={CalendarClock} title="Aucune année active" text="Activez l’année scolaire dans les paramètres pour fixer ses frais." />}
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
        <p className="max-w-2xl text-[14px] text-encre-doux">Prix fixés par l’administration de l’école.{direction ? '' : ' Vous ne pouvez pas les changer ; en cas d’erreur, prévenez l’administration.'}</p>
        {direction ? <Link to="/direction/frais" className="text-[13px] font-semibold text-brand-700 hover:underline">Modifier les frais</Link> : <Pill tone="neutre">Lecture seule</Pill>}
      </div>
      <Table caption="Frais de scolarité de l’année" head={['Niveau', { label: 'Prix de l’année', align: 'right' }, 'Tranches', 'Prochaine date limite']} minWidth={720}>
        {niveaux.map(({ f, classes, aFixer }) => {
          const p = f.tranches.find((t) => t.limite >= jour);
          return (
            <tr key={f.id}>
              <Td><p className="font-semibold">{f.niveau}</p>{classes && <p className="text-xs text-encre-doux">{classes.join(', ')}</p>}</Td>
              <Td className="whitespace-nowrap text-right font-semibold chiffres">{aFixer ? <span className="font-normal text-encre-doux">Pas encore fixé</span> : montant(f.total)}</Td>
              <Td className="text-[13px]">{f.tranches.map((t) => `${t.libelle} ${nombre(t.montant)}`).join(' · ') || '—'}</Td>
              <Td className="whitespace-nowrap text-[13px]">{p ? <span className="flex items-center gap-1.5"><CalendarClock className="size-3.5 text-encre-doux" aria-hidden />{p.libelle}, {dateFr(p.limite)}</span> : '—'}</Td>
            </tr>
          );
        })}
      </Table>
    </section>
  );
}
