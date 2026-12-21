import { cn } from '@/lib/utils';
import { BellRing, CalendarCheck2, ChevronDown, ChevronLeft, ChevronRight, Lock, Printer, UserCheck } from 'lucide-react';
import { Fragment, useEffect, useState } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { Button, EmptyState, Pill, Table, Td, useToast, type PillTone } from '@/components/kit';
import { Chiffre, Titre } from '@/components/espace';
import { entete, html, imprimer } from '@/lib/imprimer';
import { maintenant } from '@/lib/horloge';
import { isoJour, jours as joursSemaine, type Appel, type Creneau } from './donnees';
import { useSecretariat, visibles } from './store';
import { chemin, dateFr, Liste, nomEleve } from './commun';
import { MODE_API } from '@/lib/api';
import { SuiviAppelsServeur } from './PresencesServeur';
import { t } from '@/lib/langue';

/* =========================================================
 * Appels des enseignants (décision 038)
 * - Secrétaire : voit tous les appels du jour, relance un enseignant, va justifier une absence.
 * - Administrateur : même page, consultation seulement.
 * - Titulaire (espace enseignant) : les appels de sa classe principale, consultation seulement.
 * ======================================================= */

type EtatAppel = 'fait' | 'en_retard' | 'non_fait' | 'avenir';
const pastille: Record<EtatAppel, { texte: string; tone: PillTone }> = {
  fait: { texte: 'Fait', tone: 'valide' },
  en_retard: { texte: 'En retard · pas encore fait', tone: 'orange' },
  non_fait: { texte: 'Non fait', tone: 'stylo' },
  avenir: { texte: 'À venir', tone: 'neutre' },
};
const minutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};
const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`;

/** Onglets communs aux pages « Appels des enseignants » et « Absences et retards ». */
export function OngletsPresence() {
  const { etat } = useSecretariat();
  const aJustifier = visibles(etat.absences).filter((a) => a.statut !== 'justifiee').length;
  const onglet = ({ isActive }: { isActive: boolean }) => cn('-mb-px inline-flex min-h-11 items-center gap-2 border-b-[3px] px-3 text-[15px] font-semibold', isActive ? 'border-brand-700 text-brand-800' : 'border-transparent text-encre-doux hover:text-encre');
  return (
    <nav aria-label={t('Présences')} className="mb-6 flex gap-2 border-b border-papier-ligne">
      <NavLink to={chemin('/appels')} className={onglet}>{t('Appels des enseignants')}</NavLink>
      <NavLink to={chemin('/absences')} className={onglet}>
        {t('Absences et retards')} {aJustifier > 0 && <span className="grid min-w-5 place-items-center rounded-full bg-stylo px-1.5 text-[11px] font-bold leading-5 text-white">{aJustifier}</span>}
      </NavLink>
    </nav>
  );
}

export function AppelsEnseignants(props: { lectureSeule?: boolean; classe?: string }) {
  return MODE_API ? <SuiviAppelsServeur classe={props.classe} /> : <AppelsEnseignantsDemo {...props} />;
}

function AppelsEnseignantsDemo({ lectureSeule = false, classe: classeFixe }: { lectureSeule?: boolean; classe?: string }) {
  const { etat, journaliser } = useSecretariat();
  const toast = useToast();
  const [now, setNow] = useState(maintenant);
  useEffect(() => {
    const tv = window.setInterval(() => setNow(maintenant()), 30_000);
    return () => window.clearInterval(tv);
  }, []);
  const aujourdhui = isoJour(now);
  // Le week-end, on ouvre le dernier jour de classe
  const [date, setDate] = useState(() => {
    const x = new Date(now);
    while (x.getDay() === 0 || x.getDay() === 6) x.setDate(x.getDate() - 1);
    return isoJour(x);
  });
  const [classe, setClasse] = useState(classeFixe ?? 'Toutes');
  const [prof, setProf] = useState('Tous');
  const [ouvert, setOuvert] = useState<number | null>(null);
  const titulaire = !!classeFixe;

  const d = new Date(`${date}T00:00:00`);
  const jour = joursSemaine[(d.getDay() + 6) % 7] as Creneau['jour'] | undefined;
  const decaler = (n: number) => {
    const x = new Date(d);
    do x.setDate(x.getDate() + n);
    while (x.getDay() === 0 || x.getDay() === 6);
    setDate(isoJour(x));
    setOuvert(null);
  };

  const profs = visibles(etat.enseignants);
  const nomProf = (cle: string) => {
    const e = profs.find((p) => `${p.civilite} ${p.nom}` === cle || cle.startsWith(`${p.civilite} ${p.nom} `));
    return e ? `${e.civilite} ${e.nom} ${e.prenom}` : cle;
  };
  const etatDe = (c: Creneau, a?: Appel): EtatAppel => {
    if (a) return 'fait';
    if (date < aujourdhui) return 'non_fait';
    if (date > aujourdhui) return 'avenir';
    const m = now.getHours() * 60 + now.getMinutes();
    const [debut, fin] = c.plage.split(' – ');
    return m < minutes(debut) ? 'avenir' : m < minutes(fin) ? 'en_retard' : 'non_fait';
  };

  const lignes = (jour ? etat.creneaux.filter((c) => c.jour === jour) : [])
    .filter((c) => classe === 'Toutes' || c.classe === classe)
    .filter((c) => prof === 'Tous' || nomProf(c.prof) === prof)
    .sort((a, b) => a.plage.localeCompare(b.plage) || a.classe.localeCompare(b.classe))
    .map((c) => {
      const a = etat.appels.find((x) => x.creneauId === c.id && x.date === date);
      return { c, a, e: etatDe(c, a), prof: nomProf(c.prof) };
    });
  const signales = lignes.flatMap((l) => l.a?.signales ?? []);
  const nbAbs = signales.filter((s) => s.statut === 'absent').length;
  const relances = etat.journal.filter((j) => j.module === 'Appels' && j.operation === 'Relance' && j.quand.startsWith(aujourdhui));
  const relanceDe = (c: Creneau) => relances.find((j) => j.elementId === c.id);

  const relancer = (l: (typeof lignes)[number]) => {
    journaliser({ operation: 'Relance', module: 'Appels', element: `${l.prof} · ${l.c.classe} · ${l.c.matiere} · ${l.c.plage}`, elementId: l.c.id, apres: 'Rappel envoyé à l’enseignant' });
    toast(t('Rappel envoyé à {prof}.', { prof: l.prof }));
  };

  const imprimerJour = () =>
    imprimer(
      'Appels des enseignants',
      `${entete('Appels des enseignants')}
      <p>${html(jour ?? '')} ${dateFr(date)} · ${html(classe === 'Toutes' ? 'toutes les classes' : classe)}${prof !== 'Tous' ? ' · ' + html(prof) : ''}</p>
      <table><tr><th>Horaire</th><th>Classe</th><th>Cours</th><th>Enseignant</th><th>Appel</th><th>Signalés</th></tr>
      ${lignes.map((l) => `<tr><td>${l.c.plage}</td><td>${html(l.c.classe)}</td><td>${html(l.c.matiere)} · ${html(l.c.salle)}</td><td>${html(l.prof)}</td><td>${l.a ? 'Fait à ' + l.a.valideLe.slice(11, 16) : pastille[l.e].texte}</td><td>${l.a ? resume(l.a) : '—'}</td></tr>`).join('')}
      </table><p class="gras">Cours : ${lignes.length} · appels faits : ${lignes.filter((l) => l.a).length} · absents : ${nbAbs} · retards : ${signales.length - nbAbs}</p>`,
    );

  return (
    <>
      <Titre
        titre={titulaire ? t('Appels de la {classeFixe}', { classeFixe }) : t('Appels des enseignants')}
        texte={titulaire ? t('Chaque cours de votre classe principale a son appel, fait par l’enseignant du cours. Vous consultez seulement.') : t('Chaque cours de l’emploi du temps a son appel. Voyez qui l’a fait, quand, et les élèves signalés.')}
        action={<Button variant="secondary" icon={Printer} onClick={imprimerJour} disabled={!lignes.length}>{t('Imprimer')}</Button>}
      />
      {!titulaire && <OngletsPresence />}

      <section className="mb-5 grid gap-4 rounded-[22px] bg-white p-5 shadow-feuille sm:p-6 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <div className="min-w-0">
          <span id="ap-jour" className="field-label">{titulaire ? t('Jour') : t('1. Jour')}</span>
          <div className="flex items-center gap-2" role="group" aria-labelledby="ap-jour">
            <button type="button" onClick={() => decaler(-1)} aria-label={t('Jour de classe précédent')} className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-[10px] border border-papier-ligne bg-white hover:bg-papier"><ChevronLeft className="size-4" aria-hidden /></button>
            <input type="date" value={date} onChange={(e) => e.target.value && (setDate(e.target.value), setOuvert(null))} aria-label={t('Date')} className="field-input min-w-0 flex-1" />
            <button type="button" onClick={() => decaler(1)} aria-label={t('Jour de classe suivant')} className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-[10px] border border-papier-ligne bg-white hover:bg-papier"><ChevronRight className="size-4" aria-hidden /></button>
          </div>
          <p className="mt-1.5 text-[13px] text-encre-doux">{jour ?? (d.getDay() === 0 ? t('Dimanche') : t('Samedi'))} {dateFr(date)}{date === aujourdhui ? t(' · aujourd’hui') : ''}</p>
        </div>
        {!titulaire && (
          <>
            <label className="min-w-0">
              <span className="field-label">{t('2. Classe')}</span>
              <Liste value={classe} onChange={(e) => (setClasse(e.target.value), setOuvert(null))} options={['Toutes', ...visibles(etat.classes).map((c) => c.nom)]} />
            </label>
            <label className="min-w-0">
              <span className="field-label">{t('3. Enseignant')}</span>
              <Liste value={prof} onChange={(e) => (setProf(e.target.value), setOuvert(null))} options={['Tous', ...profs.map((p) => `${p.civilite} ${p.nom} ${p.prenom}`)]} />
            </label>
          </>
        )}
      </section>

      <div className="mb-5 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Chiffre label={t('Cours ce jour')} valeur={String(lignes.length)} icone={CalendarCheck2} />
        <Chiffre label={t('Appels faits')} valeur={String(lignes.filter((l) => l.a).length)} icone={UserCheck} ton="valide" />
        <Chiffre label={t('Non faits')} valeur={String(lignes.filter((l) => l.e === 'non_fait' || l.e === 'en_retard').length)} icone={Lock} ton="stylo" detail={lignes.some((l) => l.e === 'en_retard') ? `dont ${lignes.filter((l) => l.e === 'en_retard').length} en cours` : undefined} />
        <Chiffre label={t('Absents · retards')} valeur={`${nbAbs} · ${signales.length - nbAbs}`} icone={CalendarCheck2} ton="feutre" />
      </div>

      <section className="rounded-[22px] bg-white shadow-feuille">
        {!jour ? (
          <EmptyState icon={CalendarCheck2} title={t('Pas de cours ce jour')} text="Le samedi et le dimanche, l’emploi du temps n’a pas de cours. Choisissez un jour de classe." />
        ) : lignes.length === 0 ? (
          <EmptyState icon={CalendarCheck2} title={t('Aucun cours')} text={titulaire ? 'L’emploi du temps de votre classe n’a pas de cours ce jour-là.' : 'Aucun cours ne correspond à ces critères dans l’emploi du temps.'} />
        ) : (
          <Table caption={`Appels du ${dateFr(date)}`} head={['Horaire', 'Classe · cours', 'Enseignant', 'Appel', 'Signalés', { label: 'Actions', sr: true }]} minWidth={920}>
            {lignes.map((l) => {
              const r = relanceDe(l.c);
              return (
                <Fragment key={l.c.id}>
                  <tr className={cn(ouvert === l.c.id && 'bg-brand-50/50')}>
                    <Td className="whitespace-nowrap font-semibold chiffres">{t(l.c.plage)}</Td>
                    <Td><p className="font-bold">{t(l.c.classe)}</p><p className="text-[13px] text-encre-doux">{t(l.c.matiere)} · {t(l.c.salle)}</p></Td>
                    <Td>{t(l.prof)}</Td>
                    <Td>
                      <Pill tone={pastille[l.e].tone}>{l.a ? t('Fait à {v1}', { v1: l.a.valideLe.slice(11, 16) }) : t(pastille[l.e].texte)}</Pill>
                      {l.a?.modifieLe && <p className="mt-1 text-xs text-encre-doux">{t('corrigé à')} {l.a.modifieLe.slice(11, 16)}</p>}
                      {r && !l.a && <p className="mt-1 text-xs text-encre-doux">{t('relancé à')} {r.quand.slice(11, 16)}</p>}
                    </Td>
                    <Td className={cn(l.a?.signales.length ? 'text-stylo-700' : 'text-encre-doux')}>{l.a ? resume(l.a) || t('Aucun absent') : '—'}</Td>
                    <Td className="text-right">
                      {l.a ? (
                        <button type="button" aria-expanded={ouvert === l.c.id} onClick={() => setOuvert(ouvert === l.c.id ? null : l.c.id)} className="inline-flex min-h-9 cursor-pointer items-center gap-1 rounded-[9px] border border-papier-ligne px-3 text-[13.5px] font-semibold text-brand-800 hover:bg-papier">
                          {ouvert === l.c.id ? t('Fermer') : t('Voir l’appel')} <ChevronDown className={cn('size-4 transition-transform', ouvert === l.c.id && 'rotate-180')} aria-hidden />
                        </button>
                      ) : !lectureSeule && date === aujourdhui && (l.e === 'en_retard' || l.e === 'non_fait') ? (
                        <Button size="sm" variant="quiet" icon={BellRing} onClick={() => relancer(l)}>{r ? t('Relancer encore') : t('Relancer')}</Button>
                      ) : null}
                    </Td>
                  </tr>
                  {ouvert === l.c.id && l.a && (
                    <tr className="bg-brand-50/50">
                      <td colSpan={6} className="px-4 pb-5 sm:px-6">
                        <DetailAppel appel={l.a} prof={l.prof} lectureSeule={lectureSeule || titulaire} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </Table>
        )}
      </section>
      <p className="mt-4 text-[13.5px] text-encre-doux">
        {titulaire
          ? t('Les absences sont justifiées par la secrétaire. Vous ne pouvez rien modifier ici.')
          : lectureSeule
            ? t('Consultation seulement. Les absences sont justifiées par la secrétaire dans « Absences et retards ».')
            : t('Les absences signalées pendant l’appel arrivent dans « Absences et retards » pour être justifiées. La secrétaire consulte les appels, elle ne les modifie pas.')}
      </p>
    </>
  );
}

const resume = (a: Appel) => {
  const n = a.signales.filter((s) => s.statut === 'absent').length;
  const r = a.signales.length - n;
  return [n && pluriel(n, 'absent'), r && pluriel(r, 'retard')].filter(Boolean).join(' · ');
};

/** Toute la classe telle qu'au moment de l'appel : présents, absents, retards. */
function DetailAppel({ appel, prof, lectureSeule }: { appel: Appel; prof: string; lectureSeule: boolean }) {
  const { etat } = useSecretariat();
  const eleves = visibles(etat.eleves)
    .filter((e) => e.classe === appel.classe && (e.situation === 'inscrit' || appel.signales.some((s) => s.eleveId === e.id)))
    .sort((a, b) => nomEleve(a).localeCompare(nomEleve(b)));
  const absence = (id: number) => etat.absences.find((a) => a.appelId === appel.id && a.eleveId === id && a.etat === 'actif');
  const lib = { non_justifiee: ['Non justifiée', 'orange'], en_attente: ['Justificatif à vérifier', 'feutre'], justifiee: ['Justifiée', 'valide'] } as const;
  return (
    <div className="rounded-2xl bg-white p-4 ring-1 ring-papier-ligne">
      <p className="mb-3 text-[13.5px] text-encre-doux">
        {t('Appel de')} <b className="text-encre">{t(prof)}</b> {t('· validé à')} {appel.valideLe.slice(11, 16)}{appel.modifieLe ? t(', corrigé à {v1}', { v1: appel.modifieLe.slice(11, 16) }) : ''} · {pluriel(appel.effectif - appel.signales.length, 'présent')} {t('sur')} {appel.effectif}
      </p>
      <ul className="grid gap-x-6 sm:grid-cols-2">
        {eleves.map((e) => {
          const s = appel.signales.find((x) => x.eleveId === e.id);
          const a = s && absence(e.id);
          return (
            <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-papier-ligne/70 py-2">
              <span className="min-w-0"><span className="font-semibold">{nomEleve(e)}</span> <span className="text-[12.5px] text-encre-pale chiffres">{t(e.matricule)}</span></span>
              <span className="flex flex-wrap items-center gap-1.5">
                {!s ? <Pill tone="valide" dot={false}>{t('Présent')}</Pill> : s.statut === 'absent' ? <Pill tone="stylo" dot={false}>{t('Absent')}</Pill> : <Pill tone="orange" dot={false}>{t('Retard')} {s.minutes} {t('min')}</Pill>}
                {a && <Pill tone={lib[a.statut][1]} dot={false}>{t(lib[a.statut][0])}</Pill>}
                {a && !lectureSeule && a.statut !== 'justifiee' && <Link to={chemin('/absences')} className="text-[13px] font-semibold text-brand-700 hover:underline">{t('Justifier →')}</Link>}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
