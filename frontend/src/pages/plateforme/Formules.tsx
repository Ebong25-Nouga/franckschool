import clsx from 'clsx';
import { AlertTriangle, Check, Minus, Pencil, Plus, UserRound, Users } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Button, Modal, PageHeader, Panel, Pill, useToast } from '../../components/kit';
import { ErreurApi, MODE_API } from '../../lib/api';
import { FONCTIONS, ecrireTarifs, lireTarifs, prixDuree, tauxDuree, type FonctionId, type Formule, type Reductions, type Regles, type Tarifs } from '../../lib/formules';
import { chargerTarifs, enregistrerFormule, enregistrerReglages } from '../../lib/formulesServeur';
import { noterJournal } from '../../lib/journal';
import { listeEtablissements } from './Etablissements';

/*
 * Interface n° 6 du Super Administrateur : Formules et tarifs (cahier, section 5 ; décisions 040, 042, 090).
 * Formules (prix, limites, fonctions), prix par durée avec réductions, règles d'échéance.
 * Les écoles déjà abonnées gardent leur prix jusqu'à l'échéance. Chaque changement demande un motif et est noté au journal.
 * Mode serveur : lecture et écriture par l'API (le serveur écrit le journal). Démonstration : stockage navigateur.
 */

const DUREES = [1, 3, 6, 12] as const;
const fr = (n: number) => n.toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ');
const limite = (f: Formule) => (f.max === null ? `Plus de ${fr(f.min - 1)} personnes` : f.min <= 1 ? `Jusqu’à ${fr(f.max)} personnes` : `De ${fr(f.min)} à ${fr(f.max)} personnes`);
const nombre = (v: string) => Math.max(0, Math.round(Number(v.replace(/\s/g, '')) || 0));
const offerts = (n: number) => `${n} mois offert${n > 1 ? 's' : ''}`;
const MOTIF_MIN = 5;

/** Motif obligatoire, envoi en cours et refus du serveur, communs aux trois fenêtres. */
function useEnvoi() {
  const [motif, setMotif] = useState('');
  const [envoi, setEnvoi] = useState(false);
  const [refus, setRefus] = useState('');
  const lancer = async (action: (motif: string) => Promise<void>) => {
    setEnvoi(true);
    setRefus('');
    try {
      await action(motif.trim());
    } catch (e) {
      setRefus(e instanceof ErreurApi ? e.premier : 'Enregistrement impossible. Réessayez.');
      setEnvoi(false);
    }
  };
  return { motif, setMotif, envoi, refus, lancer, motifManquant: motif.trim().length < MOTIF_MIN };
}

function ChampMotif({ e }: { e: ReturnType<typeof useEnvoi> }) {
  return (
    <div className="mt-4">
      <Champ label="Motif du changement" note={`Obligatoire (${MOTIF_MIN} caractères au moins). Exemple : « prix trop élevé pour les petites écoles ».`}>
        <input className="field-input" value={e.motif} maxLength={255} onChange={(x) => e.setMotif(x.target.value)} />
      </Champ>
      {e.refus && <p role="alert" className="mt-3 text-sm font-semibold text-stylo-700">{e.refus}</p>}
    </div>
  );
}

export default function Formules() {
  const toast = useToast();
  const [t, setT] = useState<Tarifs>(lireTarifs);
  const [edite, setEdite] = useState<Formule | 'nouvelle' | null>(null);
  const [reduc, setReduc] = useState(false);
  const [regles, setRegles] = useState(false);
  const [chargement, setChargement] = useState<'en cours' | 'fini' | string>(MODE_API ? 'en cours' : 'fini');
  const ecoles = useMemo(() => listeEtablissements(), []);
  // Copie dans le navigateur : les écrans pas encore branchés (abonnements, site public) lisent les mêmes prix.
  // Mode serveur : seulement une fois les prix du serveur reçus, jamais les valeurs de départ.
  useEffect(() => { if (chargement === 'fini') ecrireTarifs(t); }, [t, chargement]);
  const charger = () => {
    setChargement('en cours');
    chargerTarifs()
      .then((x) => { setT(x); setChargement('fini'); })
      .catch((e: unknown) => setChargement(e instanceof ErreurApi ? e.premier : 'Chargement impossible. Réessayez.'));
  };
  useEffect(() => { if (MODE_API) charger(); }, []);

  const nbEcoles = (f: Formule) => ecoles.filter((e) => e.formule === f.nom).length;
  const journal = (action: string, detail: string) => noterJournal({ ecole: 'Plateforme', categorie: 'parametre', action, detail, sensible: true });

  const enregistrerReglagesPage = async (r: Reductions, g: Regles, motif: string) => {
    const garde = MODE_API ? await enregistrerReglages(r, g, motif) : { reductions: r, regles: g };
    setT((x) => ({ ...x, ...garde }));
  };

  const entete = (
    <>
      {!MODE_API && (
        <div className="mb-5 flex items-start gap-2.5 rounded-xl bg-feutre-50 px-4 py-2.5 text-[13.5px] font-semibold text-feutre-700">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          Démonstration — les prix sont gardés dans ce navigateur ; en production, ils sont enregistrés sur le serveur.
        </div>
      )}
      <PageHeader
        title="Formules et tarifs"
        lead="Ce que vous vendez : les formules, leurs prix, leurs durées et leurs règles. Les prix affichés sur le site viennent d’ici."
        actions={<Button icon={Plus} disabled={chargement !== 'fini'} onClick={() => setEdite('nouvelle')}>Nouvelle formule</Button>}
      />
    </>
  );
  if (chargement !== 'fini') {
    return (
      <>
        {entete}
        <Panel className="p-6 text-center">
          {chargement === 'en cours' ? (
            <p role="status" className="text-sm text-encre-doux">Chargement des formules…</p>
          ) : (
            <>
              <p role="alert" className="text-sm font-semibold text-stylo-700">{chargement}</p>
              <Button className="mt-3" variant="secondary" size="sm" onClick={charger}>Réessayer</Button>
            </>
          )}
        </Panel>
      </>
    );
  }

  return (
    <>
      {entete}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {t.formules.map((f) => {
          const n = nbEcoles(f);
          return (
            <Panel key={f.id} className={clsx('flex flex-col p-5 sm:p-6', f.id === 'etablissement' && f.active && 'ring-2 ring-brand-700', !f.active && 'opacity-70')}>
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-xl font-bold">{f.nom}</h2>
                <Pill tone={f.active ? 'valide' : 'neutre'} dot={false}>{f.active ? 'Active' : 'Désactivée'}</Pill>
              </div>
              <p className="mt-3 font-display text-[30px] font-extrabold leading-none tracking-[-0.03em] chiffres">{f.mensuel === null ? 'Sur devis' : fr(f.mensuel)}</p>
              <p className="mt-1.5 text-[12.5px] text-encre-doux">{f.mensuel === null ? `base interne : ${fr(f.baseInterne ?? 0)} FCFA / mois` : 'FCFA / mois'}</p>
              <ul className="mb-4 mt-4 space-y-1.5 text-[13.5px]">
                <li className="flex items-center gap-2"><Users className="size-4 shrink-0 text-encre-pale" aria-hidden />{limite(f)}</li>
                <li className="flex items-center gap-2"><UserRound className="size-4 shrink-0 text-encre-pale" aria-hidden />{f.fonctions.includes('secretaires') ? 'Plusieurs secrétaires' : '1 secrétaire'}{f.fonctions.includes('ia') ? ' + IA' : ''}</li>
              </ul>
              <div className="mt-auto flex items-center justify-between gap-3 border-t border-papier-ligne/70 pt-4">
                <span className="text-[13px] text-encre-doux"><b className="text-encre">{n}</b> école{n > 1 ? 's' : ''}</span>
                <Button variant="secondary" size="sm" icon={Pencil} onClick={() => setEdite(f)} aria-label={`Modifier la formule ${f.nom}`}>Modifier</Button>
              </div>
            </Panel>
          );
        })}
      </div>

      {/* Prix par durée */}
      <Panel className="mt-4 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 p-5 sm:px-6">
          <div>
            <h2 className="text-[17px] font-semibold">Prix selon la durée</h2>
            <p className="mt-1 text-[13px] text-encre-doux">Plus l’école paie longtemps à l’avance, moins elle paie. Total payé en une fois, en FCFA.</p>
          </div>
          <Button variant="secondary" size="sm" icon={Pencil} onClick={() => setReduc(true)}>Modifier les réductions</Button>
        </div>
        <ul className="divide-y divide-papier-ligne/70 border-t border-papier-ligne/70 lg:hidden">
          {t.formules.filter((f) => f.active).map((f) => (
            <li key={f.id} className="px-5 py-4">
              <p className="font-semibold">{f.nom}</p>
              <div className="mt-2.5 grid grid-cols-2 gap-2.5">
                {DUREES.map((m) => (
                  <div key={m} className="rounded-xl bg-papier px-3 py-2.5">
                    <p className="text-xs text-encre-doux">{m} mois</p>
                    <CellulePrix f={f} mois={m} r={t.reductions} />
                  </div>
                ))}
              </div>
            </li>
          ))}
        </ul>
        <div className="relative hidden overflow-x-auto lg:block">
          <table className="w-full min-w-[760px] text-left text-sm">
            <caption className="sr-only">Prix selon la durée</caption>
            <thead><tr className="border-y border-papier-ligne/80 bg-papier/60 text-xs text-encre-doux">
              <th scope="col" className="px-6 py-2.5 font-semibold">Formule</th>
              {DUREES.map((m) => <th key={m} scope="col" className="px-5 py-2.5 font-semibold">{m} mois</th>)}
            </tr></thead>
            <tbody className="divide-y divide-papier-ligne/70">
              {t.formules.filter((f) => f.active).map((f) => (
                <tr key={f.id}>
                  <th scope="row" className="px-6 py-3.5 text-left font-semibold">{f.nom}</th>
                  {DUREES.map((m) => <td key={m} className="px-5 py-3.5 align-top"><CellulePrix f={f} mois={m} r={t.reductions} /></td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <div className="mt-4 grid gap-4 xl:grid-cols-[1.3fr_1fr]">
        {/* Fonctions */}
        <Panel className="overflow-hidden">
          <h2 className="p-5 text-[17px] font-semibold sm:px-6">Ce que contient chaque formule</h2>
          <div className="relative overflow-x-auto">
            <table className="w-full text-left text-[13px] sm:text-sm">
              <caption className="sr-only">Fonctions incluses par formule</caption>
              <thead><tr className="border-y border-papier-ligne/80 bg-papier/60 text-xs text-encre-doux">
                <th scope="col" className="px-4 py-2.5 font-semibold sm:px-6">Fonction</th>
                {t.formules.filter((f) => f.active).map((f) => <th key={f.id} scope="col" className="px-2 py-2.5 text-center font-semibold sm:px-3">{f.nom}</th>)}
              </tr></thead>
              <tbody className="divide-y divide-papier-ligne/70">
                {FONCTIONS.map((fn) => (
                  <tr key={fn.id}>
                    <th scope="row" className="px-4 py-3 text-left font-normal sm:px-6">{fn.label}</th>
                    {t.formules.filter((f) => f.active).map((f) => (
                      <td key={f.id} className="px-2 py-3 text-center sm:px-3">
                        {f.fonctions.includes(fn.id) ? (
                          fn.id === 'ia' ? <span className="whitespace-nowrap text-xs font-semibold text-brand-700">15 / jour</span> : <Check className="mx-auto size-4 text-valide" aria-label="incluse" />
                        ) : (
                          <Minus className="mx-auto size-4 text-encre-pale/60" aria-label="non incluse" />
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        {/* Règles */}
        <Panel className="p-5 sm:p-6">
          <h2 className="text-[17px] font-semibold">Règles d’échéance</h2>
          <p className="mt-1 text-[13px] text-encre-doux">Pour toutes les formules</p>
          <dl className="mt-3">
            <Regle titre="Rappels, abonnement de 12 mois" detail="Dans la cloche, par e-mail et sur le téléphone de la direction" valeur={jours(t.regles.rappels)} />
            <Regle titre="Rappels, autres durées et essai" detail="6, 3 et 1 mois, essai gratuit" valeur={jours(t.regles.rappelsAutres)} />
            <Regle titre="Jours en plus après la fin" detail="Tout fonctionne, avec un bandeau « Abonnement à payer »" valeur={`12 mois : ${t.regles.grace} j · 6 mois : ${t.regles.grace6} j`} />
            <Regle titre="3 mois, 1 mois et essai" detail="Pas de jours en plus" valeur="Bloqué le lendemain" />
            <Regle titre="Après les jours en plus" detail="Aucune donnée n’est supprimée" valeur="Accès bloqué" />
            <Regle titre="Essai gratuit à l’inscription" detail="Formule choisie, sans paiement" valeur={`${t.regles.essai} jours`} />
          </dl>
          <div className="mt-4 flex justify-end"><Button variant="secondary" size="sm" icon={Pencil} onClick={() => setRegles(true)}>Modifier les règles</Button></div>
        </Panel>
      </div>

      {edite && (
        <ModalFormule
          f={edite === 'nouvelle' ? null : edite}
          nb={edite === 'nouvelle' ? 0 : nbEcoles(edite)}
          noms={t.formules.filter((x) => edite === 'nouvelle' || x.id !== edite.id).map((x) => x.nom.toLowerCase())}
          onClose={() => setEdite(null)}
          onValider={async (saisie, motif) => {
            const avant = t.formules.find((x) => x.id === saisie.id);
            const f = MODE_API ? await enregistrerFormule(saisie, motif) : saisie;
            setT((x) => ({ ...x, formules: avant ? x.formules.map((y) => (y.id === saisie.id ? f : y)) : [...x.formules, f] }));
            // Mode serveur : c'est le serveur qui écrit le journal.
            if (!MODE_API && !avant) journal('Formule créée', `${f.nom} · ${f.mensuel === null ? 'sur devis' : `${fr(f.mensuel)} FCFA / mois`} · ${limite(f)} · motif : ${motif}`);
            else if (!MODE_API && avant) {
              const ch: string[] = [];
              if (avant.nom !== f.nom) ch.push(`nom : ${avant.nom} → ${f.nom}`);
              if (avant.mensuel !== f.mensuel) ch.push(`prix : ${avant.mensuel === null ? 'devis' : fr(avant.mensuel)} → ${f.mensuel === null ? 'devis' : fr(f.mensuel)} FCFA`);
              if (avant.min !== f.min || avant.max !== f.max) ch.push(`limite : ${limite(f)}`);
              if (avant.fonctions.join() !== f.fonctions.join()) ch.push('fonctions modifiées');
              if (avant.active !== f.active) ch.push(f.active ? 'réactivée' : 'désactivée');
              if (ch.length) journal('Formule modifiée', `${f.nom} · ${ch.join(' · ')} · motif : ${motif}`);
            }
            setEdite(null);
            toast(avant ? `Formule ${f.nom} enregistrée.` : `Formule ${f.nom} créée.`);
          }}
        />
      )}
      {reduc && (
        <ModalReductions
          r={t.reductions}
          onClose={() => setReduc(false)}
          onValider={async (r, motif) => {
            await enregistrerReglagesPage(r, t.regles, motif);
            if (!MODE_API) journal('Réductions modifiées', `3 mois −${r.m3} % · 6 mois −${r.m6} % · 12 mois${r.moisOfferts12 ? ` : ${offerts(r.moisOfferts12)} puis` : ''} −${r.m12} % · motif : ${motif}`);
            setReduc(false);
            toast('Réductions enregistrées.');
          }}
        />
      )}
      {regles && (
        <ModalRegles
          r={t.regles}
          onClose={() => setRegles(false)}
          onValider={async (r, motif) => {
            await enregistrerReglagesPage(t.reductions, r, motif);
            if (!MODE_API) journal('Règles d’échéance modifiées', `Rappels 12 mois ${r.rappels.join(', ')} j · autres ${r.rappelsAutres.join(', ')} j · en plus ${r.grace} j (12 mois), ${r.grace6} j (6 mois) · essai ${r.essai} j · motif : ${motif}`);
            setRegles(false);
            toast('Règles enregistrées.');
          }}
        />
      )}
    </>
  );
}

function CellulePrix({ f, mois, r }: { f: Formule; mois: 1 | 3 | 6 | 12; r: Reductions }) {
  const taux = tauxDuree(mois, r);
  const offert = mois === 12 && r.moisOfferts12 > 0 ? `${offerts(r.moisOfferts12)} puis ` : '';
  return (
    <>
      <p className="font-display text-[15px] font-bold chiffres">{f.mensuel === null ? 'Devis' : fr(prixDuree(f.mensuel, mois, r))}</p>
      {taux ? (
        <span className="mt-1 inline-block rounded-full bg-valide-50 px-2 py-0.5 text-xs font-semibold text-valide-700">{offert}−{taux} %</span>
      ) : (
        <span className="mt-1 block text-xs text-encre-pale">prix de base</span>
      )}
    </>
  );
}

function Regle({ titre, detail, valeur }: { titre: string; detail: string; valeur: string }) {
  return (
    <div className="flex items-center justify-between gap-3 border-t border-papier-ligne/70 py-3">
      <div className="min-w-0"><dt className="font-semibold">{titre}</dt><dd className="mt-0.5 text-[12.5px] text-encre-doux">{detail}</dd></div>
      <span className="shrink-0 whitespace-nowrap rounded-[10px] px-3 py-1.5 text-[13.5px] font-semibold ring-1 ring-inset ring-papier-ligne">{valeur}</span>
    </div>
  );
}

function Champ({ label, children, note }: { label: string; children: ReactNode; note?: string }) {
  return (
    <label className="block min-w-0">
      <span className="field-label">{label}</span>
      {children}
      {note && <span className="mt-1.5 block text-[12.5px] text-encre-doux">{note}</span>}
    </label>
  );
}

function ModalFormule({ f, nb, noms, onClose, onValider }: { f: Formule | null; nb: number; noms: string[]; onClose: () => void; onValider: (f: Formule, motif: string) => Promise<void> }) {
  const e = useEnvoi();
  const [nom, setNom] = useState(f?.nom ?? '');
  const [devis, setDevis] = useState(f ? f.mensuel === null : false);
  const [prix, setPrix] = useState(String(f?.mensuel ?? f?.baseInterne ?? ''));
  const [min, setMin] = useState(String(f?.min ?? 1));
  const [max, setMax] = useState(f ? (f.max === null ? '' : String(f.max)) : '');
  const [fonctions, setFonctions] = useState<FonctionId[]>(f?.fonctions ?? ['base', 'caisse']);
  const [active, setActive] = useState(f?.active ?? true);
  const p = nombre(prix), mi = nombre(min), ma = max.trim() ? nombre(max) : null;
  const erreur =
    !nom.trim() ? 'Le nom est obligatoire.' :
    noms.includes(nom.trim().toLowerCase()) ? 'Une formule porte déjà ce nom.' :
    p < 1000 ? (devis ? 'La base du devis doit être d’au moins 1 000 FCFA.' : 'Le prix doit être d’au moins 1 000 FCFA.') :
    mi < 1 ? 'Le minimum doit être d’au moins 1 personne.' :
    ma !== null && ma < mi ? 'Le maximum doit être plus grand que le minimum.' : '';
  const basculer = (id: FonctionId) => setFonctions((l) => (l.includes(id) ? l.filter((x) => x !== id) : FONCTIONS.map((x) => x.id).filter((x) => l.includes(x) || x === id)));
  return (
    <Modal
      title={f ? `Modifier la formule ${f.nom}` : 'Nouvelle formule'}
      lead={f ? `${nb} école${nb > 1 ? 's ont' : ' a'} cette formule. Le nouveau prix s’applique à leur prochain renouvellement.` : 'Elle apparaîtra dans les tarifs et les abonnements.'}
      width="max-w-2xl"
      onClose={e.envoi ? () => undefined : onClose}
      footer={<><Button variant="secondary" disabled={e.envoi} onClick={onClose}>Annuler</Button><Button disabled={!!erreur || e.motifManquant || e.envoi} onClick={() => e.lancer((motif) => onValider({ id: f?.id ?? `f-${Date.now()}`, serveurId: f?.serveurId, nom: nom.trim(), mensuel: devis ? null : p, baseInterne: devis ? p : undefined, min: mi, max: ma, fonctions, active }, motif))}>{e.envoi ? 'Enregistrement…' : 'Enregistrer'}</Button></>}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Champ label="Nom"><input className="field-input" value={nom} onChange={(e) => setNom(e.target.value)} /></Champ>
        <Champ label={devis ? 'Base interne du devis (FCFA / mois)' : 'Prix par mois (FCFA)'}><input inputMode="numeric" className="field-input" value={prix} onChange={(e) => setPrix(e.target.value)} /></Champ>
        <Champ label="Personnes minimum"><input inputMode="numeric" className="field-input" value={min} onChange={(e) => setMin(e.target.value)} /></Champ>
        <Champ label="Personnes maximum" note="Laisser vide : sans limite."><input inputMode="numeric" className="field-input" value={max} onChange={(e) => setMax(e.target.value)} /></Champ>
      </div>
      <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm">
        <label className="flex cursor-pointer items-center gap-2.5"><input type="checkbox" checked={devis} onChange={(e) => setDevis(e.target.checked)} className="size-4 accent-[rgb(var(--brand-700))]" />Prix sur devis</label>
        <label className="flex cursor-pointer items-center gap-2.5"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="size-4 accent-[rgb(var(--brand-700))]" />Formule active (proposée aux écoles)</label>
      </div>
      <p className="mb-2 mt-5 text-sm font-semibold">Fonctions incluses</p>
      <div className="grid gap-x-5 gap-y-2 sm:grid-cols-2">
        {FONCTIONS.map((fn) => (
          <label key={fn.id} className="flex cursor-pointer items-center gap-2.5 text-[13.5px]">
            <input type="checkbox" checked={fonctions.includes(fn.id)} onChange={() => basculer(fn.id)} className="size-4 shrink-0 accent-[rgb(var(--brand-700))]" />{fn.label}
          </label>
        ))}
      </div>
      {erreur && <p role="alert" className="mt-4 text-sm font-semibold text-stylo-700">{erreur}</p>}
      <ChampMotif e={e} />
      <p className="mt-4 rounded-xl bg-feutre-50 px-4 py-3 text-[13px] text-feutre-700">Le changement est noté au journal. Les écoles en cours d’abonnement gardent leur prix jusqu’à l’échéance. Désactiver une formule ne retire rien aux écoles qui l’ont déjà.</p>
    </Modal>
  );
}

function ModalReductions({ r, onClose, onValider }: { r: Reductions; onClose: () => void; onValider: (r: Reductions, motif: string) => Promise<void> }) {
  const e = useEnvoi();
  const [v, setV] = useState({ m3: String(r.m3), m6: String(r.m6), m12: String(r.m12), mo: String(r.moisOfferts12) });
  const n = { m3: nombre(v.m3), m6: nombre(v.m6), m12: nombre(v.m12), mo: nombre(v.mo) };
  const erreur = [n.m3, n.m6, n.m12].some((x) => x > 50) ? 'Une réduction ne peut pas dépasser 50 %.' : n.mo > 3 ? 'Au plus 3 mois offerts.' : '';
  return (
    <Modal
      title="Modifier les réductions"
      lead="Les mêmes réductions s’appliquent à toutes les formules, y compris au montant d’un devis. Pour 12 mois, les mois offerts sont retirés d’abord, puis la réduction s’applique au reste."
      onClose={e.envoi ? () => undefined : onClose}
      footer={<><Button variant="secondary" disabled={e.envoi} onClick={onClose}>Annuler</Button><Button disabled={!!erreur || e.motifManquant || e.envoi} onClick={() => e.lancer((motif) => onValider({ m3: n.m3, m6: n.m6, m12: n.m12, moisOfferts12: n.mo }, motif))}>{e.envoi ? 'Enregistrement…' : 'Enregistrer'}</Button></>}
    >
      <div className="grid grid-cols-2 gap-4">
        <Champ label="3 mois (%)"><input inputMode="numeric" className="field-input" value={v.m3} onChange={(e) => setV({ ...v, m3: e.target.value })} /></Champ>
        <Champ label="6 mois (%)"><input inputMode="numeric" className="field-input" value={v.m6} onChange={(e) => setV({ ...v, m6: e.target.value })} /></Champ>
        <Champ label="12 mois (%)"><input inputMode="numeric" className="field-input" value={v.m12} onChange={(e) => setV({ ...v, m12: e.target.value })} /></Champ>
        <Champ label="Mois offerts pour 12 mois"><input inputMode="numeric" className="field-input" value={v.mo} onChange={(e) => setV({ ...v, mo: e.target.value })} /></Champ>
      </div>
      {erreur && <p role="alert" className="mt-4 text-sm font-semibold text-stylo-700">{erreur}</p>}
      <ChampMotif e={e} />
    </Modal>
  );
}

const jours = (l: number[]) => l.map((j) => `${j} j`).join(' · ');

/** « 15, 7, 1 » → [15, 7, 1] : sans doublon, du plus loin au plus proche. */
const lireRappels = (texte: string) => Array.from(new Set(texte.split(/[,;\s]+/).map((x) => nombre(x)).filter((x) => x > 0))).sort((a, b) => b - a);

function erreurRappels(liste: number[], quoi: string) {
  if (!liste.length) return `Indiquez au moins un rappel (${quoi}).`;
  if (liste.length > 5) return `Au plus 5 rappels (${quoi}).`;
  return liste[0] > 60 ? `Un rappel se fait au plus 60 jours avant (${quoi}).` : '';
}

function ModalRegles({ r, onClose, onValider }: { r: Regles; onClose: () => void; onValider: (r: Regles, motif: string) => Promise<void> }) {
  const e = useEnvoi();
  const [rappels, setRappels] = useState(r.rappels.join(', '));
  const [rappelsAutres, setRappelsAutres] = useState(r.rappelsAutres.join(', '));
  const [grace, setGrace] = useState(String(r.grace));
  const [grace6, setGrace6] = useState(String(r.grace6));
  const [essai, setEssai] = useState(String(r.essai));
  const liste = lireRappels(rappels);
  const listeAutres = lireRappels(rappelsAutres);
  const erreur =
    erreurRappels(liste, '12 mois') ||
    erreurRappels(listeAutres, 'autres durées') ||
    (nombre(grace) > 60 || nombre(grace6) > 60 ? 'Les jours en plus ne peuvent pas dépasser 60.' : nombre(essai) > 90 ? 'L’essai ne peut pas dépasser 90 jours.' : '');
  const regles = { rappels: liste, rappelsAutres: listeAutres, grace: nombre(grace), grace6: nombre(grace6), essai: nombre(essai) };
  return (
    <Modal
      title="Modifier les règles d’échéance"
      lead="Elles s’appliquent à toutes les formules. Aucune donnée n’est jamais supprimée."
      onClose={e.envoi ? () => undefined : onClose}
      footer={<><Button variant="secondary" disabled={e.envoi} onClick={onClose}>Annuler</Button><Button disabled={!!erreur || e.motifManquant || e.envoi} onClick={() => e.lancer((motif) => onValider(regles, motif))}>{e.envoi ? 'Enregistrement…' : 'Enregistrer'}</Button></>}
    >
      <div className="grid gap-4">
        <Champ label="Rappels, abonnement de 12 mois (jours avant la fin)" note="Séparés par des virgules, par exemple : 15, 7, 1"><input className="field-input" value={rappels} onChange={(e) => setRappels(e.target.value)} /></Champ>
        <Champ label="Rappels, autres durées et essai (jours avant la fin)" note="Par exemple : 7, 1"><input className="field-input" value={rappelsAutres} onChange={(e) => setRappelsAutres(e.target.value)} /></Champ>
        <div className="grid gap-4 sm:grid-cols-3">
          <Champ label="Jours en plus, 12 mois"><input inputMode="numeric" className="field-input" value={grace} onChange={(e) => setGrace(e.target.value)} /></Champ>
          <Champ label="Jours en plus, 6 mois"><input inputMode="numeric" className="field-input" value={grace6} onChange={(e) => setGrace6(e.target.value)} /></Champ>
          <Champ label="Essai à l’inscription (jours)"><input inputMode="numeric" className="field-input" value={essai} onChange={(e) => setEssai(e.target.value)} /></Champ>
        </div>
      </div>
      {erreur && <p role="alert" className="mt-4 text-sm font-semibold text-stylo-700">{erreur}</p>}
      <ChampMotif e={e} />
    </Modal>
  );
}
