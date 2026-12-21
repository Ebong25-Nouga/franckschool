import { CalendarClock, Save } from 'lucide-react';
import { useState } from 'react';
import { Bloc } from '@/components/espace';
import { Button, Pill, Segmented, useToast } from '@/components/kit';
import { dateFr, Saisie } from './commun';
import type { AnneeScolaire, SaisieTrimestre } from './donnees';
import { aujourdhui, useSecretariat } from './store';
import { MODE_API } from '@/lib/api';
import { DatesSaisieNotesServeur } from '../direction/AnneesScolairesServeur';
import { t } from '@/lib/langue';

const TRIMESTRES = [1, 2, 3];
const nomTrimestre = (tv: number) => `${tv}${tv === 1 ? 'er' : 'e'} trimestre`;

/** Réglage proposé quand l'école n'a encore rien fixé : les dates des séquences. */
function parDefaut(annee: AnneeScolaire, tv: number): SaisieTrimestre {
  const [s1, s2] = [annee.sequences[(tv - 1) * 2], annee.sequences[(tv - 1) * 2 + 1]];
  return { trimestre: tv, par: 'sequence', sequences: [{ debut: s1?.debut ?? '', fin: s1?.fin ?? '' }, { debut: s2?.debut ?? '', fin: s2?.fin ?? '' }] };
}

function etatPeriode(debut?: string, fin?: string): { label: string; tone: 'valide' | 'neutre' | 'feutre' } {
  if (!debut || !fin) return { label: 'Pas de dates', tone: 'neutre' };
  if (aujourdhui() < debut) return { label: `Ouvre le ${dateFr(debut)}`, tone: 'feutre' };
  if (aujourdhui() > fin) return { label: 'Fermée', tone: 'neutre' };
  return { label: `Ouverte jusqu’au ${dateFr(fin)}`, tone: 'valide' };
}

/**
 * Dates de saisie des notes (décision 083). L'administration ou le secrétariat
 * choisit, trimestre par trimestre : des dates pour chaque séquence, ou une
 * seule période pour tout le trimestre. Le soir du dernier jour, la saisie se
 * ferme d'elle-même ; un élève sans note a 0.
 */
export function DatesSaisieNotes({ className }: { className?: string }) {
  return MODE_API ? <DatesSaisieNotesServeur className={className} /> : <DatesSaisieNotesDemo className={className} />;
}

function DatesSaisieNotesDemo({ className }: { className?: string }) {
  const { etat, modifier } = useSecretariat();
  const toast = useToast();
  const active = etat.anneesScolaires.find((a) => a.statut === 'active');
  const [reglages, setReglages] = useState<SaisieTrimestre[]>(() => (active ? TRIMESTRES.map((tv) => active.saisie?.find((x) => x.trimestre === tv) ?? parDefaut(active, tv)) : []));
  if (!active) return null;

  const change = (tv: number, nouveau: Partial<SaisieTrimestre>) => setReglages(reglages.map((r) => (r.trimestre === tv ? { ...r, ...nouveau } : r)));
  const changeSeq = (tv: number, i: number, champ: 'debut' | 'fin', v: string) => {
    const r = reglages.find((x) => x.trimestre === tv)!;
    change(tv, { sequences: (r.sequences ?? []).map((s, j) => (j === i ? { ...s, [champ]: v } : s)) });
  };
  const incoherent = reglages.some((r) => (r.par === 'trimestre' ? !r.debut || !r.fin || r.fin < r.debut : (r.sequences ?? []).some((s) => !s.debut || !s.fin || s.fin < s.debut)));
  const resume = (r: SaisieTrimestre) => (r.par === 'trimestre' ? `T${r.trimestre} ${dateFr(r.debut ?? '')}–${dateFr(r.fin ?? '')}` : `T${r.trimestre} ${(r.sequences ?? []).map((s, i) => `S${(r.trimestre - 1) * 2 + i + 1} ${dateFr(s.debut)}–${dateFr(s.fin)}`).join(', ')}`);

  const enregistrer = () => {
    const propres = reglages.map((r): SaisieTrimestre => (r.par === 'trimestre' ? { trimestre: r.trimestre, par: 'trimestre', debut: r.debut, fin: r.fin } : { trimestre: r.trimestre, par: 'sequence', sequences: r.sequences }));
    modifier('anneesScolaires', active.id, { saisie: propres }, { operation: 'Modification', module: 'Notes', element: `Dates de saisie des notes ${active.annee}`, avant: (active.saisie ?? []).map(resume).join(' ; ') || 'Aucune', apres: propres.map(resume).join(' ; ') });
    toast(t('Dates de saisie enregistrées. Les enseignants les voient tout de suite.'));
  };

  return (
    <Bloc titre={t('Dates de saisie des notes')} icone={CalendarClock} className={className}>
      <p className="text-sm text-encre-doux">{t('Pour chaque trimestre, choisissez des dates par séquence ou une seule période. Le soir du dernier jour, la saisie se ferme toute seule : un élève sans note a 0. Un relevé renvoyé à l’enseignant reste corrigeable.')}</p>
      <ul className="mt-4 flex flex-col gap-4">
        {reglages.map((r) => (
          <li key={r.trimestre} className="rounded-2xl border border-papier-ligne p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="font-semibold">{nomTrimestre(r.trimestre)}</p>
              <Segmented label={t('Dates de saisie du {v1}', { v1: nomTrimestre(r.trimestre) })} value={r.par} onChange={(v) => change(r.trimestre, v === 'trimestre' ? { par: 'trimestre', debut: r.debut ?? r.sequences?.[0]?.debut, fin: r.fin ?? r.sequences?.[1]?.fin } : { par: 'sequence', sequences: r.sequences ?? parDefaut(active, r.trimestre).sequences })} options={[{ value: 'sequence', label: 'Par séquence' }, { value: 'trimestre', label: 'Pour le trimestre' }]} />
            </div>
            {r.par === 'trimestre' ? (
              <Ligne libelle="Les deux séquences" debut={r.debut} fin={r.fin} onDebut={(v) => change(r.trimestre, { debut: v })} onFin={(v) => change(r.trimestre, { fin: v })} />
            ) : (
              (r.sequences ?? []).map((s, i) => <Ligne key={i} libelle={`Séquence ${(r.trimestre - 1) * 2 + i + 1}`} debut={s.debut} fin={s.fin} onDebut={(v) => changeSeq(r.trimestre, i, 'debut', v)} onFin={(v) => changeSeq(r.trimestre, i, 'fin', v)} />)
            )}
          </li>
        ))}
      </ul>
      {incoherent && <p className="mt-3 text-[13px] font-medium text-stylo">{t('Chaque période a un premier et un dernier jour, et le dernier jour vient après le premier.')}</p>}
      <div className="mt-4 flex justify-end">
        <Button icon={Save} disabled={incoherent} onClick={enregistrer}>{t('Enregistrer les dates de saisie')}</Button>
      </div>
    </Bloc>
  );
}

function Ligne({ libelle, debut, fin, onDebut, onFin }: { libelle: string; debut?: string; fin?: string; onDebut: (v: string) => void; onFin: (v: string) => void }) {
  const e = etatPeriode(debut, fin);
  return (
    <div className="mt-3 grid items-end gap-3 sm:grid-cols-[1fr_11rem_11rem_15rem]">
      <p className="text-sm font-medium">{t(libelle)}</p>
      <label className="text-[13px] text-encre-doux">{t('Premier jour')}<Saisie type="date" value={debut ?? ''} onChange={(ev) => onDebut(ev.target.value)} className="mt-1" /></label>
      <label className="text-[13px] text-encre-doux">{t('Dernier jour')}<Saisie type="date" value={fin ?? ''} onChange={(ev) => onFin(ev.target.value)} className="mt-1" /></label>
      <Pill tone={e.tone}>{t(e.label)}</Pill>
    </div>
  );
}
