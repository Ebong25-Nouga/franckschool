import clsx from 'clsx';
import { AlertTriangle, ArrowRight, ChevronRight, Download, RefreshCw, Repeat, Search, Send, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Drawer, EmptyState, Modal, PageHeader, Panel, Pill, Segmented, Select, useToast, type PillTone } from '../../components/kit';
import { aujourdhui, ecrireAbonnements, finPeriode, joursAvant, lireAbonnements, type Abonnement, type Duree } from '../../lib/abonnements';
import { lireTarifs, prixDuree, tauxDuree } from '../../lib/formules';
import { maintenant } from '../../lib/horloge';
import { noterJournal } from '../../lib/journal';
import { listeEtablissements, majEtablissement, type Ecole } from './Etablissements';

/*
 * Interface n° 7 du Super Administrateur : Abonnements (cahier, section 5 ; décision 045).
 * Le contrat de chaque école : formule, durée, période, échéance, état ; renouveler, convertir un essai,
 * changer de formule, relancer, historique. Un renouvellement reste « en attente de paiement »
 * jusqu'à la confirmation du paiement (page Paiements et revenus). L'expiration ne supprime rien.
 */

type Etat = 'actif' | 'echeance' | 'essai' | 'grace' | 'expire' | 'suspendu' | 'cloture';
const ETATS: Record<Etat, { label: string; ton: PillTone }> = {
  actif: { label: 'Actif', ton: 'valide' },
  echeance: { label: 'À échéance', ton: 'orange' },
  essai: { label: 'En essai', ton: 'encre' },
  grace: { label: 'Délai de grâce', ton: 'stylo' },
  expire: { label: 'Expiré', ton: 'stylo' },
  suspendu: { label: 'Suspendu', ton: 'neutre' },
  cloture: { label: 'Clôturé', ton: 'neutre' },
};
const fr = (n: number) => n.toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ');
const jj = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
const libDuree = (d: Duree) => (d === 'essai' ? 'Essai 30 j' : `${d} mois`);

interface Ligne { e: Ecole; a: Abonnement; etat: Etat; j: number; personnes: number; max: number | null }

export default function Abonnements() {
  const toast = useToast();
  const nav = useNavigate();
  const tarifs = useMemo(() => lireTarifs(), []);
  const grace = tarifs.regles.grace;
  const [abos, setAbos] = useState<Record<number, Abonnement>>(lireAbonnements);
  const [ecoles, setEcoles] = useState<Ecole[]>(listeEtablissements);
  const [q, setQ] = useState('');
  const [filtre, setFiltre] = useState<'tous' | 'echeance' | 'essai' | 'grace' | 'suspendu'>('tous');
  const [details, setDetails] = useState<number | null>(null);
  const [renouveler, setRenouveler] = useState<number | null>(null);
  const [changer, setChanger] = useState<number | null>(null);
  useEffect(() => ecrireAbonnements(abos), [abos]);

  const lignes: Ligne[] = ecoles.map((e) => {
    const a = abos[e.id] ?? { ecoleId: e.id, duree: e.statut === 'essai' ? 'essai' : 1, debut: e.inscription, montant: null, historique: [] };
    const j = joursAvant(e.echeance);
    const etat: Etat =
      e.statut === 'suspendu' ? 'suspendu' : e.statut === 'cloture' ? 'cloture' : e.statut === 'essai' ? 'essai' :
      j < 0 ? (-j <= grace ? 'grace' : 'expire') : j <= 30 ? 'echeance' : 'actif';
    const f = tarifs.formules.find((x) => x.nom === e.formule);
    return { e, a, etat, j, personnes: e.eleves + e.utilisateurs, max: f?.max ?? null };
  });
  const parId = (id: number | null) => lignes.find((l) => l.e.id === id) ?? null;

  const t = q.trim().toLowerCase();
  const visibles = lignes
    .filter((l) => filtre === 'tous' || l.etat === filtre || (filtre === 'grace' && l.etat === 'expire'))
    .filter((l) => !t || l.e.nom.toLowerCase().includes(t) || l.e.identifiant.toLowerCase().includes(t))
    .sort((a, b) => a.j - b.j);
  const n = (...et: Etat[]) => lignes.filter((l) => et.includes(l.etat)).length;
  const revenu = lignes
    .filter((l) => ['actif', 'echeance', 'grace'].includes(l.etat) && l.a.montant && l.a.duree !== 'essai')
    .reduce((s, l) => s + (l.a.montant as number) / (l.a.duree as number), 0);
  const prochainEssai = lignes.filter((l) => l.etat === 'essai').sort((a, b) => a.j - b.j)[0];
  const prochaineGrace = lignes.filter((l) => l.etat === 'grace').sort((a, b) => a.j - b.j)[0];

  const ajouterHistorique = (id: number, texte: string, patch: Partial<Abonnement> = {}) =>
    setAbos((x) => {
      const a = x[id] ?? parId(id)!.a;
      return { ...x, [id]: { ...a, ...patch, historique: [{ quand: aujourdhui(), texte }, ...a.historique] } };
    });

  const relancer = (l: Ligne) => {
    ajouterHistorique(l.e.id, 'Relance envoyée (e-mail et SMS)');
    noterJournal({ ecole: l.e.nom, categorie: 'paiement', action: 'Relance d’abonnement', detail: `Échéance ${jj(l.e.echeance)} · e-mail et SMS au responsable` });
    toast(`Relance envoyée à ${l.e.nom}.`);
  };

  // Alertes « à faire » : les plus urgentes d'abord
  const alertes = [
    ...lignes.filter((l) => l.etat === 'grace').map((l) => ({ l, ton: 'stylo', t: `${l.e.nom} : échue le ${jj(l.e.echeance)}.`, d: `Accès bloqué dans ${grace + l.j} jour${grace + l.j > 1 ? 's' : ''} sans paiement.`, act: 'Relancer', go: () => relancer(l) })),
    ...lignes.filter((l) => l.personnes > (l.max ?? Infinity) && l.etat !== 'suspendu').map((l) => ({ l, ton: 'stylo', t: `${l.e.nom} : ${fr(l.personnes)} personnes.`, d: `Dépasse la limite de la formule ${l.e.formule} (${fr(l.max!)}).`, act: 'Changer de formule', go: () => setChanger(l.e.id) })),
    ...lignes.filter((l) => l.etat === 'echeance' && !l.a.enAttente).sort((a, b) => a.j - b.j).slice(0, 2).map((l) => ({ l, ton: 'orange', t: `${l.e.nom} : échéance dans ${l.j} jour${l.j > 1 ? 's' : ''}.`, d: l.a.historique.find((h) => h.texte.startsWith('Rappel') || h.texte.startsWith('Relance'))?.texte ?? 'Aucun rappel envoyé.', act: 'Renouveler', go: () => setRenouveler(l.e.id) })),
    ...lignes.filter((l) => l.etat === 'essai').map((l) => ({ l, ton: 'encre', t: `${l.e.nom} : essai fini le ${jj(l.e.echeance)}.`, d: `Proposer la formule ${l.e.formule}.`, act: 'Convertir', go: () => setRenouveler(l.e.id) })),
    ...lignes.filter((l) => l.etat === 'suspendu').map((l) => ({ l, ton: 'neutre', t: `${l.e.nom} : suspendue.`, d: 'Données conservées.', act: 'Voir', go: () => setDetails(l.e.id) })),
  ].slice(0, 4);
  const tonsAlerte: Record<string, string> = { stylo: 'bg-stylo-50 text-stylo-700', orange: 'bg-orange-50 text-orange', encre: 'bg-brand-50 text-brand-800', neutre: 'bg-papier-2 text-encre-doux' };

  const exporter = () => {
    const l = [['École', 'Identifiant', 'Formule', 'Durée', 'Début', 'Échéance', 'Jours restants', 'État', 'Montant (FCFA)', 'Renouvellement en attente'], ...visibles.map((x) => [x.e.nom, x.e.identifiant, x.e.formule, libDuree(x.a.duree), jj(x.a.debut), jj(x.e.echeance), x.j, ETATS[x.etat].label, x.a.montant ?? 0, x.a.enAttente ? `${x.a.enAttente.duree} mois · ${x.a.enAttente.montant}` : ''])];
    const csv = '\ufeff' + l.map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'franck-school-abonnements.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('Fichier CSV préparé.');
  };

  const actionPrincipale = (l: Ligne) => (l.etat === 'essai' ? 'Convertir' : 'Renouveler');
  const reste = (l: Ligne) =>
    l.j >= 0 ? `${l.j} jour${l.j > 1 ? 's' : ''}` : l.etat === 'grace' ? `Échu · ${grace + l.j} j de grâce` : `Échu depuis ${-l.j} j`;
  const couleurReste = (l: Ligne) => (l.etat === 'actif' ? 'text-encre-doux' : ['echeance', 'essai'].includes(l.etat) ? 'text-orange' : 'text-stylo-700');
  const montant = (l: Ligne) => (l.a.montant === null ? 'Gratuit' : `${fr(l.a.montant)} FCFA`);

  return (
    <>
      <div className="mb-5 flex items-start gap-2.5 rounded-xl bg-feutre-50 px-4 py-2.5 text-[13.5px] font-semibold text-feutre-700">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />Démonstration — données fictives.
      </div>
      <PageHeader
        title="Abonnements"
        lead="Le contrat de chaque école : sa formule, sa durée, son échéance. Une échéance dépassée bloque l’accès après le délai de grâce, sans rien supprimer."
        actions={<Button variant="secondary" icon={Download} onClick={exporter}>Exporter CSV</Button>}
      />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Chiffre label="Actifs" valeur={n('actif', 'echeance')} detail={`dont ${n('echeance')} à échéance`} />
        <Chiffre label="En essai" valeur={n('essai')} detail={prochainEssai ? `fin le ${jj(prochainEssai.e.echeance).slice(0, 5)}` : 'aucun'} />
        <Chiffre label="À échéance sous 30 j" valeur={n('echeance')} detail="rappels automatiques" ton="text-orange" />
        <Chiffre label="Délai de grâce" valeur={n('grace')} detail={prochaineGrace ? `accès bloqué dans ${grace + prochaineGrace.j} j` : 'aucun'} ton="text-stylo-700" />
        <Chiffre label="Suspendus ou expirés" valeur={n('suspendu', 'expire')} detail="données conservées" />
        <Chiffre label="Revenu mensuel prévu" valeur={fr(Math.round(revenu))} detail="FCFA / mois" />
      </div>

      {alertes.length > 0 && (
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {alertes.map((a, i) => (
            <div key={i} className={clsx('rounded-2xl px-4 py-3.5 text-[13.5px] font-semibold leading-snug', tonsAlerte[a.ton])}>
              {a.t}
              <span className="block font-medium opacity-90">{a.d}</span>
              <button onClick={a.go} className="mt-1.5 inline-flex cursor-pointer items-center gap-1 underline underline-offset-2">{a.act}<ArrowRight className="size-3.5" aria-hidden /></button>
            </div>
          ))}
        </div>
      )}

      <Panel className="mt-4 overflow-hidden">
        <div className="grid grid-cols-1 gap-3 p-4 sm:p-5 lg:flex lg:flex-wrap lg:items-center">
          <label className="relative block w-full lg:w-72">
            <span className="sr-only">Chercher une école</span>
            <Search className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-encre-pale" aria-hidden />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Chercher une école" className="field-input pl-10" />
          </label>
          <Segmented
            label="Filtrer les abonnements"
            value={filtre}
            onChange={setFiltre}
            options={[
              { value: 'tous', label: 'Tous', count: lignes.length },
              { value: 'echeance', label: 'À échéance', count: n('echeance') },
              { value: 'essai', label: 'En essai', count: n('essai') },
              { value: 'grace', label: 'Grâce ou expirés', count: n('grace', 'expire') },
              { value: 'suspendu', label: 'Suspendus', count: n('suspendu') },
            ]}
          />
        </div>
        {!visibles.length ? (
          <div className="border-t border-papier-ligne/70"><EmptyState icon={RefreshCw} title="Aucun abonnement" text="Aucun abonnement ne correspond." /></div>
        ) : (
          <>
            <ul className="divide-y divide-papier-ligne/70 border-t border-papier-ligne/70 xl:hidden">
              {visibles.map((l) => (
                <li key={l.e.id} className="px-4 py-4 sm:px-5">
                  <button onClick={() => setDetails(l.e.id)} className="flex w-full cursor-pointer items-start justify-between gap-3 text-left">
                    <span className="min-w-0"><b className="block">{l.e.nom}</b><span className="mt-0.5 block text-[13px] text-encre-doux">{l.e.formule} · {libDuree(l.a.duree)} · {montant(l)}</span></span>
                    <Pill tone={ETATS[l.etat].ton} dot={false}>{ETATS[l.etat].label}</Pill>
                  </button>
                  {l.a.enAttente && <p className="mt-2 text-[12.5px] font-semibold text-brand-700">Renouvellement en attente de paiement · {fr(l.a.enAttente.montant)} FCFA</p>}
                  <div className="mt-2.5 flex items-center justify-between gap-3">
                    <span className="text-[13px] text-encre-doux">Échéance <b className="text-encre">{jj(l.e.echeance)}</b><span className={clsx('block font-medium', couleurReste(l))}>{reste(l)}</span></span>
                    <div className="flex shrink-0 gap-2">
                      <Button size="sm" variant={l.etat === 'essai' ? 'primary' : 'secondary'} onClick={() => setRenouveler(l.e.id)} disabled={!!l.a.enAttente || l.etat === 'cloture'}>{actionPrincipale(l)}</Button>
                      <Button size="sm" variant="ghost" iconRight={ChevronRight} onClick={() => setDetails(l.e.id)} aria-label={`Détails de l’abonnement de ${l.e.nom}`}>Détails</Button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            <div className="relative hidden overflow-x-auto xl:block">
              <table className="w-full min-w-[880px] text-left text-sm">
                <caption className="sr-only">Abonnements des écoles</caption>
                <thead><tr className="border-y border-papier-ligne/80 bg-papier/60 text-xs text-encre-doux">
                  {['École', 'Formule et durée', 'Échéance', 'État', 'Montant'].map((h) => <th key={h} scope="col" className="whitespace-nowrap px-3.5 py-2.5 font-semibold first:pl-6">{h}</th>)}
                  <th scope="col" className="pr-6"><span className="sr-only">Actions</span></th>
                </tr></thead>
                <tbody className="divide-y divide-papier-ligne/70">
                  {visibles.map((l) => (
                    <tr key={l.e.id} className="hover:bg-papier/60">
                      <td className="px-3.5 py-3 pl-6">
                        <b>{l.e.nom}</b>
                        {l.a.enAttente && <span className="block text-xs font-semibold text-brand-700">Renouvellement en attente de paiement</span>}
                        {l.a.formuleSuivante && <span className="block text-xs text-encre-doux">Passe en {l.a.formuleSuivante} à l’échéance</span>}
                      </td>
                      <td className="whitespace-nowrap px-3.5 py-3">{l.e.formule}<span className="block text-xs text-encre-doux">{libDuree(l.a.duree)}</span></td>
                      <td className="whitespace-nowrap px-3.5 py-3"><b className="chiffres">{jj(l.e.echeance)}</b><span className={clsx('block text-xs font-semibold', couleurReste(l))}>{reste(l)}</span></td>
                      <td className="px-3.5 py-3"><Pill tone={ETATS[l.etat].ton} dot={false}>{ETATS[l.etat].label}</Pill></td>
                      <td className="whitespace-nowrap px-3.5 py-3 chiffres">{montant(l)}</td>
                      <td className="whitespace-nowrap px-3.5 py-3 pr-6 text-right">
                        <button onClick={() => setRenouveler(l.e.id)} disabled={!!l.a.enAttente || l.etat === 'cloture'} className="cursor-pointer font-semibold text-brand-700 hover:underline disabled:cursor-default disabled:text-encre-pale disabled:no-underline" aria-label={`${actionPrincipale(l)} l’abonnement de ${l.e.nom}`}>{actionPrincipale(l)}</button>
                        <span className="mx-2 text-encre-pale" aria-hidden>·</span>
                        <button onClick={() => setDetails(l.e.id)} className="cursor-pointer font-semibold text-brand-700 hover:underline" aria-label={`Détails de l’abonnement de ${l.e.nom}`}>Détails</button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Panel>

      {parId(details) && (
        <Details
          l={parId(details)!}
          grace={grace}
          onClose={() => setDetails(null)}
          onRenouveler={() => setRenouveler(details)}
          onChanger={() => setChanger(details)}
          onRelancer={() => relancer(parId(details)!)}
          onEcole={() => nav(`/plateforme/etablissements?fiche=${details}`)}
          onConfirmer={() => {
            const l = parId(details)!;
            const p = l.a.enAttente!;
            const texte = `Paiement confirmé · ${p.duree} mois${p.offerts ? ` (+${p.offerts} offert)` : ''} · ${fr(p.montant)} FCFA · jusqu’au ${jj(p.fin)}`;
            ajouterHistorique(l.e.id, texte, { duree: p.duree, debut: p.debut, montant: p.montant, enAttente: undefined, formuleSuivante: undefined });
            majEtablissement(l.e.id, { formule: p.formule, echeance: p.fin, statut: 'actif', motifSuspension: undefined }, `Abonnement renouvelé · ${p.formule} · jusqu’au ${jj(p.fin)}`);
            setEcoles(listeEtablissements());
            noterJournal({ ecole: l.e.nom, categorie: 'paiement', action: 'Abonnement renouvelé', detail: `${p.formule} · ${p.duree} mois · ${fr(p.montant)} FCFA · jusqu’au ${jj(p.fin)}`, sensible: true });
            toast(`Paiement confirmé : ${l.e.nom} est abonnée jusqu’au ${jj(p.fin)}.`);
          }}
        />
      )}
      {parId(renouveler) && (
        <ModalRenouveler
          l={parId(renouveler)!}
          onClose={() => setRenouveler(null)}
          onValider={(p) => {
            const l = parId(renouveler)!;
            const quoi = l.etat === 'essai' ? 'Conversion de l’essai' : 'Renouvellement';
            ajouterHistorique(l.e.id, `${quoi} demandé · ${p.formule} · ${p.duree} mois${p.offerts ? ` (+${p.offerts} offert)` : ''} · ${fr(p.montant)} FCFA · en attente de paiement`, { enAttente: p });
            noterJournal({ ecole: l.e.nom, categorie: 'paiement', action: `${quoi} demandé`, detail: `${p.formule} · ${p.duree} mois · ${fr(p.montant)} FCFA · du ${jj(p.debut)} au ${jj(p.fin)} · en attente de paiement` });
            setRenouveler(null);
            toast(`${quoi} enregistré pour ${l.e.nom}, en attente de paiement.`);
          }}
        />
      )}
      {parId(changer) && (
        <ModalChanger
          l={parId(changer)!}
          onClose={() => setChanger(null)}
          onValider={(formule, maintenantChoisi) => {
            const l = parId(changer)!;
            if (maintenantChoisi) {
              majEtablissement(l.e.id, { formule }, `Formule changée · ${l.e.formule} → ${formule}`);
              setEcoles(listeEtablissements());
              ajouterHistorique(l.e.id, `Formule changée tout de suite · ${l.e.formule} → ${formule}`, { formuleSuivante: undefined });
            } else {
              ajouterHistorique(l.e.id, `Changement prévu à l’échéance du ${jj(l.e.echeance)} · ${l.e.formule} → ${formule}`, { formuleSuivante: formule });
            }
            noterJournal({ ecole: l.e.nom, categorie: 'paiement', action: 'Formule changée', detail: `${l.e.formule} → ${formule} · ${maintenantChoisi ? 'tout de suite' : `à l’échéance du ${jj(l.e.echeance)}`}`, sensible: true });
            setChanger(null);
            toast(maintenantChoisi ? `${l.e.nom} passe en formule ${formule}.` : `${l.e.nom} passera en formule ${formule} à l’échéance.`);
          }}
        />
      )}
    </>
  );
}

function Chiffre({ label, valeur, detail, ton = 'text-encre' }: { label: string; valeur: number | string; detail: string; ton?: string }) {
  return (
    <Panel className="min-w-0 p-4">
      <p className="text-[13px] font-medium text-encre-doux">{label}</p>
      <p className={clsx('mt-1.5 font-display text-[26px] font-extrabold leading-none chiffres', ton)}>{valeur}</p>
      <p className="mt-1.5 text-xs text-encre-doux">{detail}</p>
    </Panel>
  );
}

function Details({ l, grace, onClose, onRenouveler, onChanger, onRelancer, onEcole, onConfirmer }: { l: Ligne; grace: number; onClose: () => void; onRenouveler: () => void; onChanger: () => void; onRelancer: () => void; onEcole: () => void; onConfirmer: () => void }) {
  const p = l.a.enAttente;
  return (
    <Drawer onClose={onClose} label={`Abonnement de ${l.e.nom}`}>
      <div className="seyes relative bg-brand-950 px-6 pb-6 pt-5 text-white">
        <div className="flex items-start justify-between gap-3">
          <Pill tone={ETATS[l.etat].ton} dot={false}>{ETATS[l.etat].label}</Pill>
          <button onClick={onClose} className="grid size-10 cursor-pointer place-items-center rounded-lg text-brand-200 hover:bg-white/10" aria-label="Fermer" autoFocus><X className="size-5" /></button>
        </div>
        <h2 className="mt-2 font-display text-[22px] font-bold leading-tight tracking-[-0.02em]">{l.e.nom}</h2>
        <p className="mt-1 font-mono text-[13px] text-brand-200">{l.e.identifiant}</p>
      </div>
      <div className="flex-1 overflow-y-auto px-6 py-5 text-sm">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3.5">
          {[
            ['Formule', l.e.formule],
            ['Durée', libDuree(l.a.duree)],
            ['Période', `${jj(l.a.debut)} → ${jj(l.e.echeance)}`],
            ['Montant', l.a.montant === null ? 'Gratuit' : `${fr(l.a.montant)} FCFA`],
            ['Personnes', `${fr(l.personnes)}${l.max ? ` / ${fr(l.max)}` : ''}`],
            ['Délai de grâce', `${grace} jours après l’échéance`],
          ].map(([k, v]) => <div key={k}><dt className="text-encre-doux">{k}</dt><dd className="mt-0.5 font-semibold">{v}</dd></div>)}
        </dl>
        {p && (
          <div className="mt-5 rounded-xl bg-brand-50 p-4 text-brand-900">
            <p className="font-semibold">Renouvellement en attente de paiement</p>
            <p className="mt-1 text-[13px]">{p.formule} · {p.duree} mois{p.offerts ? ` + ${p.offerts} offert` : ''} · {fr(p.montant)} FCFA · du {jj(p.debut)} au {jj(p.fin)}</p>
            <p className="mt-2 text-[12.5px] text-brand-800">Normalement confirmé dans « Paiements et revenus » (page à venir). En démonstration, vous pouvez le confirmer ici.</p>
            <Button size="sm" variant="success" className="mt-3" onClick={onConfirmer}>Confirmer le paiement</Button>
          </div>
        )}
        {l.a.formuleSuivante && <p className="mt-4 rounded-xl bg-papier px-4 py-3 text-[13px]">Passe en formule <b>{l.a.formuleSuivante}</b> à l’échéance du {jj(l.e.echeance)}.</p>}
        <h3 className="mb-2 mt-6 text-[15px] font-bold">Historique</h3>
        {l.a.historique.length ? (
          <ol className="space-y-2.5">
            {l.a.historique.map((h, i) => <li key={i} className="border-l-2 border-brand-200 pl-3"><p className="font-mono text-xs text-encre-doux">{h.quand}</p><p className="font-medium">{h.texte}</p></li>)}
          </ol>
        ) : <p className="text-encre-doux">Aucun événement.</p>}
      </div>
      <div className="flex flex-wrap justify-end gap-2 border-t border-papier-ligne/70 bg-papier/60 px-6 py-4">
        <Button variant="ghost" size="sm" onClick={onEcole}>Fiche de l’école</Button>
        {['echeance', 'grace', 'expire', 'suspendu'].includes(l.etat) && <Button variant="secondary" size="sm" icon={Send} onClick={onRelancer}>Relancer</Button>}
        <Button variant="secondary" size="sm" icon={Repeat} onClick={onChanger} disabled={l.etat === 'cloture'}>Changer de formule</Button>
        <Button size="sm" icon={RefreshCw} onClick={onRenouveler} disabled={!!p || l.etat === 'cloture'}>{l.etat === 'essai' ? 'Convertir' : 'Renouveler'}</Button>
      </div>
    </Drawer>
  );
}

function ModalRenouveler({ l, onClose, onValider }: { l: Ligne; onClose: () => void; onValider: (p: NonNullable<Abonnement['enAttente']>) => void }) {
  const t = useMemo(() => lireTarifs(), []);
  const actives = t.formules.filter((f) => f.active);
  const [formule, setFormule] = useState(l.a.formuleSuivante ?? l.e.formule);
  const [duree, setDuree] = useState<1 | 3 | 6 | 12>(l.a.duree === 'essai' ? 1 : l.a.duree);
  const f = actives.find((x) => x.nom === formule) ?? actives[0];
  const devisInitial = l.a.montant && l.a.duree !== 'essai' && l.e.formule === f.nom ? Math.round(l.a.montant / l.a.duree / (1 - tauxDuree(l.a.duree, t.reductions) / 100)) : f.baseInterne ?? 0;
  const [devis, setDevis] = useState(String(devisInitial));
  const mensuel = f.mensuel ?? (Number(devis.replace(/\s/g, '')) || 0);
  const offerts = duree === 12 ? t.reductions.moisOfferts12 : 0;
  const aujourd = maintenant();
  aujourd.setHours(12, 0, 0, 0);
  const finActuelle = new Date(l.e.echeance);
  const debut = l.etat === 'essai' || finActuelle < aujourd ? aujourd : new Date(finActuelle.getTime() + 86400000);
  const fin = finPeriode(debut, duree + offerts);
  const total = prixDuree(mensuel, duree, t.reductions);
  const trop = f.max !== null && l.personnes > f.max;
  const essai = l.etat === 'essai';
  return (
    <Modal
      title={essai ? 'Convertir l’essai en abonnement' : 'Renouveler l’abonnement'}
      lead={`${l.e.nom} · formule ${l.e.formule} · ${essai ? `essai jusqu’au ${jj(l.e.echeance)}` : `échéance actuelle le ${jj(l.e.echeance)}`}`}
      onClose={onClose}
      width="max-w-2xl"
      footer={<><Button variant="secondary" onClick={onClose}>Annuler</Button><Button disabled={trop || mensuel < 1000} onClick={() => onValider({ formule: f.nom, duree, montant: total, debut: debut.toISOString(), fin: fin.toISOString(), offerts })}>{essai ? 'Convertir' : 'Renouveler'}</Button></>}
    >
      <fieldset>
        <legend className="field-label">Durée</legend>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {([1, 3, 6, 12] as const).map((m) => {
            const taux = tauxDuree(m, t.reductions);
            return (
              <label key={m} className={clsx('cursor-pointer rounded-xl px-2 py-3 text-center ring-1 ring-inset transition-colors', duree === m ? 'bg-brand-50 ring-2 ring-brand-700' : 'ring-papier-ligne hover:bg-papier')}>
                <input type="radio" name="duree" className="sr-only" checked={duree === m} onChange={() => setDuree(m)} />
                <span className="block text-[13px] font-semibold text-encre-doux">{m} mois</span>
                <span className="mt-1 block font-display text-base font-extrabold chiffres">{fr(prixDuree(mensuel, m, t.reductions))}</span>
                {taux > 0 && <span className="mt-0.5 block text-[11px] font-semibold text-valide-700">−{taux} %{m === 12 && t.reductions.moisOfferts12 ? ` + ${t.reductions.moisOfferts12} mois` : ''}</span>}
              </label>
            );
          })}
        </div>
      </fieldset>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <Select label="Formule" value={f.nom} onChange={setFormule} options={actives.map((x) => x.nom)} />
        {f.mensuel === null && (
          <label className="block">
            <span className="field-label">Devis : prix par mois (FCFA)</span>
            <input inputMode="numeric" className="field-input" value={devis} onChange={(e) => setDevis(e.target.value)} />
          </label>
        )}
      </div>
      {trop && <p role="alert" className="mt-3 text-sm font-semibold text-stylo-700">{fr(l.personnes)} personnes : la formule {f.nom} est limitée à {fr(f.max!)}.</p>}
      <dl className="mt-4 space-y-1.5 rounded-xl bg-papier p-4 text-sm">
        <div className="flex justify-between gap-3"><dt className="text-encre-doux">Nouvelle période</dt><dd className="font-semibold chiffres">{jj(debut.toISOString())} → {jj(fin.toISOString())}</dd></div>
        <div className="flex justify-between gap-3"><dt className="text-encre-doux">Mois payés{offerts ? ' + offerts' : ''}</dt><dd className="font-semibold">{duree}{offerts ? ` + ${offerts}` : ''}</dd></div>
        <div className="flex justify-between gap-3"><dt className="text-encre-doux">À payer</dt><dd className="font-display text-lg font-extrabold chiffres">{fr(total)} FCFA</dd></div>
      </dl>
      <p className="mt-3 text-[12.5px] text-encre-doux">Enregistré « en attente de paiement ». Il devient actif quand le paiement est confirmé. Noté au journal.</p>
    </Modal>
  );
}

function ModalChanger({ l, onClose, onValider }: { l: Ligne; onClose: () => void; onValider: (formule: string, tout: boolean) => void }) {
  const t = useMemo(() => lireTarifs(), []);
  const autres = t.formules.filter((f) => f.active && f.nom !== l.e.formule);
  const [formule, setFormule] = useState(autres.find((f) => f.max === null || l.personnes <= f.max)?.nom ?? autres[0]?.nom ?? '');
  const [quand, setQuand] = useState<'maintenant' | 'echeance'>('maintenant');
  const f = autres.find((x) => x.nom === formule);
  const trop = !!f && f.max !== null && l.personnes > f.max;
  return (
    <Modal
      title="Changer de formule"
      lead={`${l.e.nom} · actuellement ${l.e.formule} · ${fr(l.personnes)} personnes`}
      onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>Annuler</Button><Button disabled={!f || trop} onClick={() => onValider(formule, quand === 'maintenant')}>Changer</Button></>}
    >
      {!autres.length ? <p className="text-sm text-encre-doux">Aucune autre formule active.</p> : (
        <div className="grid gap-4">
          <Select label="Nouvelle formule" value={formule} onChange={setFormule} options={autres.map((x) => x.nom)} />
          {trop && <p role="alert" className="-mt-2 text-sm font-semibold text-stylo-700">{fr(l.personnes)} personnes : cette formule est limitée à {fr(f!.max!)}.</p>}
          <fieldset>
            <legend className="field-label">Quand ?</legend>
            {([['maintenant', 'Tout de suite', 'Les fonctions changent aujourd’hui ; le prix change au prochain renouvellement.'], ['echeance', `À l’échéance du ${jj(l.e.echeance)}`, 'La formule actuelle reste jusqu’à la fin de la période payée.']] as const).map(([v, titre, aide]) => (
              <label key={v} className="mt-2 flex cursor-pointer items-start gap-3 rounded-xl p-3 ring-1 ring-inset ring-papier-ligne has-[:checked]:bg-brand-50 has-[:checked]:ring-brand-700">
                <input type="radio" name="quand" checked={quand === v} onChange={() => setQuand(v)} className="mt-0.5 size-4 accent-[rgb(var(--brand-700))]" />
                <span><b className="block text-sm">{titre}</b><span className="text-[12.5px] text-encre-doux">{aide}</span></span>
              </label>
            ))}
          </fieldset>
          <p className="text-[12.5px] text-encre-doux">Aucune donnée n’est perdue en changeant de formule ; les fonctions non incluses sont seulement masquées. Noté au journal.</p>
        </div>
      )}
    </Modal>
  );
}
