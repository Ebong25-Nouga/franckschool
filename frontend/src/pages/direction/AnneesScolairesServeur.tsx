import { Archive, CalendarClock, CalendarPlus, CalendarRange, Check, Lock, Save } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bloc, Titre } from '@/components/espace';
import { Button, Modal, Pill, Segmented, Table, Td, useToast } from '@/components/kit';
import { api, ecole, ErreurApi } from '@/lib/api';
import { AttenteServeur, useServeur } from '@/lib/serveur';
import type { AnneeServeur, Periode } from '@/lib/structureServeur';
import { dateFr, Note, Saisie } from '../secretariat/commun';
import { aujourdhui } from '../secretariat/store';

type Dates = { debut: string; fin: string };
const message = (x: unknown) => (x instanceof ErreurApi ? x.premier : 'Action impossible. Vérifiez la connexion internet.');
const nomTrimestre = (t: number) => `${t}${t === 1 ? 'er' : 'e'} trimestre`;
// Le 29 février devient le 28 si l'année suivante n'est pas bissextile.
const plus1 = (d: string) => {
  const an = Number(d.slice(0, 4)) + 1;
  const jour = Math.min(Number(d.slice(8, 10)), new Date(an, Number(d.slice(5, 7)), 0).getDate());
  return `${an}${d.slice(4, 8)}${String(jour).padStart(2, '0')}`;
};

/** Lot 9e : « Années scolaires » de la direction, lues et écrites sur le serveur. */
export function AnneesScolairesServeur() {
  const lecture = useServeur<AnneeServeur[]>(ecole('/annees'));
  return (
    <>
      <Titre titre="Années scolaires" texte="Fixez les dates des séquences, préparez l’année suivante et consultez les années passées. Changer d’année ne supprime jamais les données précédentes." />
      <AttenteServeur {...lecture}>{(annees) => <Contenu annees={annees} recharger={lecture.recharger} />}</AttenteServeur>
    </>
  );
}

function Contenu({ annees, recharger }: { annees: AnneeServeur[]; recharger: () => void }) {
  const toast = useToast();
  const active = annees.find((a) => a.statut === 'active');
  const preparation = annees.find((a) => a.statut === 'preparation');
  const archivees = annees.filter((a) => a.statut === 'archivee');
  const [nouvelle, setNouvelle] = useState(false);
  const [activer, setActiver] = useState(false);
  const [envoi, setEnvoi] = useState(false);

  if (!active) return <Note>Aucune année active pour le moment.</Note>;
  const terminee = aujourdhui() > active.date_fin;

  const agir = async (action: () => Promise<unknown>, succes: string, fermer: () => void) => {
    setEnvoi(true);
    try {
      await action();
      toast(succes);
      fermer();
      recharger();
    } catch (x) {
      toast(message(x));
    } finally {
      setEnvoi(false);
    }
  };
  const suivante = active.libelle.split('-').map((x) => Number(x) + 1).join('-');

  return (
    <>
      {!preparation && <div className="mb-5 flex justify-end"><Button icon={CalendarPlus} onClick={() => setNouvelle(true)}>Préparer l’année suivante</Button></div>}
      <DatesSequences key={`${active.id}-${active.sequences.map((s) => s.date_debut + s.date_fin).join()}`} annee={active} recharger={recharger} />
      <DatesSaisieServeur key={`saisie-${active.id}`} annee={active} />

      {preparation && (
        <Bloc titre={`Année en préparation · ${preparation.libelle}`} icone={CalendarPlus} className="mt-6" action={<Pill tone="feutre">En préparation</Pill>}>
          <p className="text-sm text-encre-doux">Rentrée prévue le {dateFr(preparation.sequences[0]?.date_debut ?? preparation.date_debut)}. Les réinscriptions se feront dans cette année.</p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button disabled={!terminee} onClick={() => setActiver(true)}>Définir comme année active</Button>
            {!terminee && <p className="text-[13px] text-encre-doux">Possible après la fin de l’année en cours ({dateFr(active.date_fin)}).</p>}
          </div>
        </Bloc>
      )}

      <Bloc titre="Années passées" icone={Archive} className="mt-6">
        {archivees.length === 0 ? <p className="text-sm text-encre-doux">Aucune année passée pour le moment.</p> : (
          <ul className="divide-y divide-papier-ligne/70">
            {archivees.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-3 py-3">
                <p className="min-w-0 flex-1 font-semibold">{a.libelle} <Pill tone="neutre"><Lock className="size-3" aria-hidden /> Archivée</Pill></p>
                <Link to="/direction/annees"><Button size="sm" variant="secondary">Consulter classes, élèves et résultats</Button></Link>
              </li>
            ))}
          </ul>
        )}
      </Bloc>

      {nouvelle && (
        <Modal title="Préparer l’année suivante" lead={`Année ${suivante}`} onClose={() => setNouvelle(false)} footer={<><Button variant="secondary" onClick={() => setNouvelle(false)}>Annuler</Button><Button disabled={envoi} onClick={() => agir(
          () => api(ecole('/annees'), 'POST', { libelle: suivante, sequences: active.sequences.map((q) => ({ debut: plus1(q.date_debut), fin: plus1(q.date_fin) })) }),
          `Année ${suivante} créée en préparation.`,
          () => setNouvelle(false),
        )}>Créer l’année</Button></>}>
          <ul className="space-y-2 text-sm">
            {['Les dates des séquences sont proposées un an plus tard (modifiables).', 'Les élèves seront réinscrits par le secrétariat, selon les décisions de fin d’année.', 'L’année en cours reste active jusqu’à votre décision.'].map((t) => <li key={t} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-valide" aria-hidden />{t}</li>)}
          </ul>
        </Modal>
      )}
      {activer && preparation && (
        <Modal title={`Activer l’année ${preparation.libelle}`} onClose={() => setActiver(false)} footer={<><Button variant="secondary" onClick={() => setActiver(false)}>Annuler</Button><Button disabled={envoi} onClick={() => agir(
          () => api(ecole(`/annees/${preparation.id}/activer`), 'POST'),
          `L’année ${preparation.libelle} est maintenant active.`,
          () => setActiver(false),
        )}>Activer</Button></>}>
          <Note ton="feutre">L’année {active.libelle} sera archivée : ses classes, élèves, notes, bulletins et paiements restent consultables, mais ne se modifient plus.</Note>
        </Modal>
      )}
    </>
  );
}

function DatesSequences({ annee, recharger }: { annee: AnneeServeur; recharger: () => void }) {
  const toast = useToast();
  const depart = annee.sequences.map((s) => ({ debut: s.date_debut, fin: s.date_fin }));
  const [dates, setDates] = useState<Dates[]>(depart);
  const [envoi, setEnvoi] = useState(false);
  const change = JSON.stringify(dates) !== JSON.stringify(depart);
  const incoherent = dates.some((q, i) => q.fin < q.debut || (i > 0 && q.debut <= dates[i - 1].fin));
  const maj = (i: number, champ: keyof Dates, v: string) => setDates(dates.map((x, j) => (j === i ? { ...x, [champ]: v } : x)));

  const enregistrer = async () => {
    setEnvoi(true);
    try {
      await api(ecole(`/annees/${annee.id}/sequences`), 'PUT', { sequences: dates });
      toast('Dates des séquences enregistrées.');
      recharger();
    } catch (x) {
      toast(message(x));
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <Bloc titre={`Année active · ${annee.libelle}`} icone={CalendarRange} action={<Pill tone="valide">Active</Pill>}>
      <div className="-mx-5 sm:-mx-6">
        <Table caption="Dates des séquences" head={['Séquence', 'Trimestre', 'Début', 'Fin', 'État']} minWidth={640}>
          {annee.sequences.map((s: Periode, i) => {
            const q = dates[i];
            const etatQ = s.date_fin < aujourdhui() ? 'Terminée' : s.date_debut <= aujourdhui() ? 'En cours' : 'À venir';
            const t = Math.ceil(s.numero / 2);
            return (
              <tr key={s.id}>
                <Td className="font-semibold">{s.libelle}</Td>
                <Td>{nomTrimestre(t)}</Td>
                <Td><Saisie type="date" aria-label={`Début ${s.libelle}`} value={q.debut} disabled={etatQ === 'Terminée'} onChange={(e) => maj(i, 'debut', e.target.value)} className="max-w-44" /></Td>
                <Td><Saisie type="date" aria-label={`Fin ${s.libelle}`} value={q.fin} disabled={etatQ === 'Terminée'} onChange={(e) => maj(i, 'fin', e.target.value)} className="max-w-44" /></Td>
                <Td><Pill tone={etatQ === 'Terminée' ? 'neutre' : etatQ === 'En cours' ? 'encre' : 'feutre'}>{etatQ}</Pill></Td>
              </tr>
            );
          })}
        </Table>
      </div>
      {incoherent && <p className="mt-3 text-[13px] font-medium text-stylo">Les dates se chevauchent ou une séquence finit avant de commencer.</p>}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-encre-doux">Une séquence terminée ne se modifie plus.</p>
        <Button icon={Save} disabled={!change || incoherent || envoi} onClick={enregistrer}>Enregistrer les dates</Button>
      </div>
    </Bloc>
  );
}

/* ---------- Dates de saisie des notes (décision 083), un trimestre à la fois ---------- */

interface SaisieServeur {
  trimestre: { id: number; numero: number; libelle: string };
  saisie_par: 'sequence' | 'trimestre' | null;
  sequences: { id: number; numero: number; libelle: string; dates_saisie: { debut: string; fin: string } | null; saisie_ouverte: boolean }[];
}

/** Pour l'écran Évaluations du secrétariat : lit l'année active puis affiche ses dates de saisie. */
export function DatesSaisieNotesServeur({ className }: { className?: string }) {
  const lecture = useServeur<AnneeServeur[]>(ecole('/annees'));
  const active = lecture.donnees?.find((a) => a.statut === 'active');
  if (lecture.donnees && !active) return null;
  return <AttenteServeur {...lecture}>{() => active && <DatesSaisieServeur annee={active} className={className} />}</AttenteServeur>;
}

function DatesSaisieServeur({ annee, className = 'mt-6' }: { annee: AnneeServeur; className?: string }) {
  return (
    <Bloc titre="Dates de saisie des notes" icone={CalendarClock} className={className}>
      <p className="text-sm text-encre-doux">Pour chaque trimestre, choisissez des dates par séquence ou une seule période. Le soir du dernier jour, la saisie se ferme toute seule : un élève sans note a 0. Un relevé renvoyé à l’enseignant reste corrigeable.</p>
      <ul className="mt-4 flex flex-col gap-4">
        {annee.trimestres.map((t) => <TrimestreSaisie key={t.id} trimestre={t} sequencesAnnee={annee.sequences} />)}
      </ul>
    </Bloc>
  );
}

function TrimestreSaisie({ trimestre, sequencesAnnee }: { trimestre: Periode; sequencesAnnee: Periode[] }) {
  const lecture = useServeur<SaisieServeur>(ecole(`/periodes/${trimestre.id}/saisie`));
  return (
    <li className="rounded-2xl border border-papier-ligne p-4">
      <p className="font-semibold">{nomTrimestre(trimestre.numero)}</p>
      <AttenteServeur {...lecture}>{(s) => <FormulaireSaisie key={JSON.stringify(s)} saisie={s} sequencesAnnee={sequencesAnnee} recharger={lecture.recharger} />}</AttenteServeur>
    </li>
  );
}

function FormulaireSaisie({ saisie, sequencesAnnee, recharger }: { saisie: SaisieServeur; sequencesAnnee: Periode[]; recharger: () => void }) {
  const toast = useToast();
  // Rien de fixé encore : on propose les dates de la séquence elle-même.
  const seqs = saisie.sequences.map((s) => {
    const q = sequencesAnnee.find((x) => x.id === s.id);
    return { debut: s.dates_saisie?.debut ?? q?.date_debut ?? '', fin: s.dates_saisie?.fin ?? q?.date_fin ?? '' };
  });
  const [par, setPar] = useState<'sequence' | 'trimestre'>(saisie.saisie_par ?? 'sequence');
  const [sequences, setSequences] = useState<Dates[]>(seqs);
  const [periode, setPeriode] = useState<Dates>({ debut: seqs[0]?.debut ?? '', fin: seqs.at(-1)?.fin ?? '' });
  const [envoi, setEnvoi] = useState(false);
  const faux = (d: Dates) => !d.debut || !d.fin || d.fin < d.debut;
  const incoherent = par === 'trimestre' ? faux(periode) : sequences.some(faux);

  const enregistrer = async () => {
    setEnvoi(true);
    try {
      await api(ecole(`/periodes/${saisie.trimestre.id}/saisie`), 'PUT', par === 'trimestre' ? { saisie_par: 'trimestre', ...periode } : { saisie_par: 'sequence', sequences });
      toast(`Dates de saisie du ${nomTrimestre(saisie.trimestre.numero)} enregistrées. Les enseignants les voient tout de suite.`);
      recharger();
    } catch (x) {
      toast(message(x));
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <>
      <div className="mt-3">
        <Segmented label={`Dates de saisie du ${nomTrimestre(saisie.trimestre.numero)}`} value={par} onChange={setPar} options={[{ value: 'sequence', label: 'Par séquence' }, { value: 'trimestre', label: 'Pour le trimestre' }]} />
      </div>
      {par === 'trimestre' ? (
        <Ligne libelle="Les deux séquences" dates={periode} onChange={setPeriode} />
      ) : (
        saisie.sequences.map((s, i) => <Ligne key={s.id} libelle={s.libelle} dates={sequences[i]} ouverte={s.saisie_ouverte ? (s.dates_saisie ? 'Ouverte' : 'Ouverte, sans dates') : ''} onChange={(d) => setSequences(sequences.map((x, j) => (j === i ? d : x)))} />)
      )}
      {incoherent && <p className="mt-3 text-[13px] font-medium text-stylo">Chaque période a un premier et un dernier jour, et le dernier jour vient après le premier.</p>}
      <div className="mt-3 flex justify-end">
        <Button size="sm" icon={Save} disabled={incoherent || envoi} onClick={enregistrer}>Enregistrer</Button>
      </div>
    </>
  );
}

function Ligne({ libelle, dates, ouverte, onChange }: { libelle: string; dates: Dates; ouverte?: string; onChange: (d: Dates) => void }) {
  return (
    <div className="mt-3 grid items-end gap-3 sm:grid-cols-[1fr_11rem_11rem_10rem]">
      <p className="text-sm font-medium">{libelle}</p>
      <label className="text-[13px] text-encre-doux">Premier jour<Saisie type="date" value={dates.debut} onChange={(e) => onChange({ ...dates, debut: e.target.value })} className="mt-1" /></label>
      <label className="text-[13px] text-encre-doux">Dernier jour<Saisie type="date" value={dates.fin} onChange={(e) => onChange({ ...dates, fin: e.target.value })} className="mt-1" /></label>
      {ouverte !== undefined && <Pill tone={ouverte ? 'valide' : 'neutre'}>{ouverte || 'Fermée'}</Pill>}
    </div>
  );
}
