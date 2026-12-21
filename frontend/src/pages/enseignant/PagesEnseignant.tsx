import { cn } from '@/lib/utils';
import {
  AlertCircle,
  ArrowRight,
  BellRing,
  BookMarked,
  CheckCheck,
  Download,
  ClipboardCheck,
  ClipboardPen,
  Clock,
  Hourglass,
  KeyRound,
  Megaphone,
  Settings,
  MessageSquareWarning,
  RotateCcw,
  Star,
  UserCheck,
  Users2,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Avatar, Button, Pill, Segmented, useToast } from '@/components/kit';
import { Bloc, Chiffre, Titre } from '@/components/espace';
import { ecole } from '@/data/demo';
import { notificationsEnseignant } from '@/data/enseignant';
import { useEnseignant } from './EspaceEnseignant';
import { SEQUENCE_COURANTE, useMesReleves } from './MesNotes';
import { useAppels } from './Appel';
import { jours as joursSemaine } from '../secretariat/donnees';
import { useSecretariat } from '../secretariat/store';
import { imprimer, entete, html } from '@/lib/imprimer';
import { t } from '@/lib/langue';

/** Semaine de l'enseignant, déduite des emplois du temps des classes faits par la secrétaire (décision 036). */
function useSemaine() {
  const { profil } = useEnseignant();
  const { etat } = useSecretariat();
  const cle = `${profil.civilite} ${profil.nom}`;
  return joursSemaine.map((jour) => ({
    jour,
    cours: etat.creneaux
      .filter((c) => c.jour === jour && (c.prof === cle || c.prof.startsWith(`${cle} `)))
      .map((c) => {
        const [debut, fin] = c.plage.split(' – ');
        return { debut, fin, classe: c.classe, salle: c.salle, matiere: c.matiere };
      })
      .sort((a, b) => a.debut.localeCompare(b.debut)),
  }));
}

/* ===============================================================
 * Accueil : tableau de bord sur ordinateur, page simple sur téléphone
 * ============================================================= */
export function Accueil() {
  const { profil, titulaire } = useEnseignant();
  const { releves, classes, matieres, elevesDe } = useMesReleves();
  const courants = releves.filter((r) => r.sequence === SEQUENCE_COURANTE);
  const aFinir = courants.filter((r) => r.statut === 'brouillon' || r.statut === 'non_commencee');
  const enAttente = courants.filter((r) => r.statut === 'soumise');
  const corrections = releves.filter((r) => r.statut === 'correction');
  const eleves = classes.reduce((s, c) => s + elevesDe(c).length, 0);
  const aujourdhui = useSemaine()[0];
  const appelsAFaire = useAppels().aFaire;

  const taches: { icon: LucideIcon; teinte: string; texte: React.ReactNode; to: string; action: string }[] = [
    ...appelsAFaire.map((c) => ({ icon: UserCheck, teinte: 'bg-brand-50 text-brand-700', texte: <><b className="text-encre">{t('Appel à faire')}</b> : {t(c.classe)}, {t(c.matiere)}, {t(c.plage)}.</>, to: '/enseignant/appel', action: 'Faire l’appel' })),
    ...corrections.map((r) => ({ icon: MessageSquareWarning, teinte: 'bg-stylo-50 text-stylo', texte: <><b className="text-encre">{t(r.matiere)}, {t(r.classe)}</b> {t(': l’administration demande une correction.')}</>, to: `/enseignant/notes?releve=${r.id}`, action: 'Corriger' })),
    ...aFinir.map((r) => ({ icon: ClipboardPen, teinte: 'bg-brand-50 text-brand-700', texte: r.statut === 'brouillon' ? <><b className="text-encre">{t(r.matiere)}, {t(r.classe)}</b> : {r.notes} {t('notes saisies sur')} {r.attendu}.</> : <><b className="text-encre">{t(r.matiere)}, {t(r.classe)}</b> {t(': aucune note saisie.')}</>, to: `/enseignant/notes?releve=${r.id}`, action: r.statut === 'brouillon' ? 'Finir la saisie' : 'Saisir' })),
  ];

  return (
    <>
      {/* ---------- Téléphone : page simple, comme l'espace parent ---------- */}
      <div className="lg:hidden">
        <p className="text-sm font-medium text-encre-doux">{t('Mardi 25 novembre 2026')}</p>
        <h1 className="mt-1 font-display text-[32px] font-bold leading-[1.08] tracking-[-0.03em]">{t('Bonjour,')} {profil.civilite === 'M.' ? t('Monsieur') : t('Madame')} {profil.nom.charAt(0) + profil.nom.slice(1).toLowerCase()}.</h1>
        <p className="mt-3 text-[17px] leading-relaxed text-encre-doux">{t('La saisie de la séquence 2 se termine le')} <b className="text-encre">{t('5 décembre')}</b>.</p>
        <ul className="mt-7 flex flex-col gap-3">
          {taches.length === 0 && <li className="rounded-[20px] bg-white p-5 text-encre-doux shadow-feuille">{t('Rien à faire pour l’instant. Toutes vos notes sont à jour.')}</li>}
          {taches.map((tv, i) => (
            <li key={i} className="flex flex-col gap-3 rounded-[20px] bg-white p-4 shadow-feuille">
              <div className="flex items-start gap-4">
                <span className={cn('grid size-11 shrink-0 place-items-center rounded-2xl', tv.teinte)}><tv.icon className="size-5" aria-hidden /></span>
                <p className="pt-2 text-[16px] leading-relaxed text-encre-doux">{tv.texte}</p>
              </div>
              <Link to={tv.to} className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-papier px-4 text-sm font-semibold text-brand-800">{t(tv.action)} <ArrowRight className="size-4" aria-hidden /></Link>
            </li>
          ))}
        </ul>
        <Bloc titre={t('Aujourd’hui')} className="mt-6">
          <ul className="flex flex-col gap-2">
            {aujourdhui.cours.length === 0 && <li className="text-sm text-encre-doux">{t('Pas de cours aujourd’hui.')}</li>}
            {aujourdhui.cours.map((c) => (
              <li key={c.debut} className="flex items-center gap-4 rounded-xl bg-papier px-4 py-3">
                <span className="font-display font-bold text-brand-700 chiffres">{t(c.debut)}</span>
                <span className="font-medium">{t(c.classe)}</span>
                <span className="ml-auto text-[13px] text-encre-doux">{t(c.salle)}</span>
              </li>
            ))}
          </ul>
        </Bloc>
      </div>

      {/* ---------- Ordinateur : tableau de bord ---------- */}
      <div className="hidden lg:block">
        <Titre kicker="Mardi 25 novembre 2026" titre={t('Bonjour, {civilite} {v2}', { civilite: profil.civilite, v2: profil.nom.charAt(0) + profil.nom.slice(1).toLowerCase() })} texte={`${profil.specialite} · ${ecole.nom}`} action={<Link to="/enseignant/notes" className="inline-flex min-h-11 items-center gap-2 rounded-[10px] bg-brand-700 px-4 text-sm font-semibold text-white shadow-encre hover:bg-brand-800"><ClipboardPen className="size-4" aria-hidden />{t('Mes notes')}</Link>} />
        <div className="grid grid-cols-4 gap-4">
          <Chiffre label={t('Mes classes')} valeur={String(classes.length)} icone={BookMarked} detail={`${eleves} élèves au total`} />
          <Chiffre label={t('Relevés à finir')} valeur={String(aFinir.length)} icone={ClipboardPen} ton={aFinir.length ? 'feutre' : 'valide'} detail="Avant le 5 décembre" />
          <Chiffre label={t('En attente de validation')} valeur={String(enAttente.length)} icone={Hourglass} detail="Soumises à l’administration" />
          <Chiffre label={t('Corrections demandées')} valeur={String(corrections.length)} icone={MessageSquareWarning} ton={corrections.length ? 'stylo' : 'valide'} detail={corrections.length ? 'À traiter' : 'Aucune'} />
        </div>
        <div className="mt-6 grid grid-cols-[1.4fr_1fr] gap-6">
          <Bloc titre={t('À faire')} icone={ClipboardCheck}>
            {taches.length === 0 ? <p className="text-encre-doux">{t('Tout est à jour.')}</p> : (
              <ul className="divide-y divide-papier-ligne/70">
                {taches.map((tv, i) => (
                  <li key={i} className="flex items-center gap-4 py-3.5">
                    <span className={cn('grid size-10 shrink-0 place-items-center rounded-xl', tv.teinte)}><tv.icon className="size-[18px]" aria-hidden /></span>
                    <p className="flex-1 text-[15px] text-encre-doux">{tv.texte}</p>
                    <Link to={tv.to} className="shrink-0 text-sm font-semibold text-brand-700 hover:underline">{t(tv.action)}</Link>
                  </li>
                ))}
              </ul>
            )}
          </Bloc>
          <Bloc titre={t('Aujourd’hui')} icone={Clock}>
            <ul className="flex flex-col gap-2">
              {aujourdhui.cours.length === 0 && <li className="text-sm text-encre-doux">{t('Pas de cours aujourd’hui.')}</li>}
              {aujourdhui.cours.map((c) => (
                <li key={c.debut} className="flex items-center gap-4 rounded-xl bg-papier px-4 py-3">
                  <span className="whitespace-nowrap font-display font-bold text-brand-700 chiffres">{t(c.debut)} – {t(c.fin)}</span>
                  <span className="font-medium">{t(c.classe)}</span>
                  <span className="ml-auto text-[13px] text-encre-doux">{t(c.salle)}</span>
                </li>
              ))}
            </ul>
          </Bloc>
        </div>
        <div className="mt-6 grid grid-cols-2 gap-6">
          <Bloc titre={t('Mes classes')} icone={Users2} action={<Link to="/enseignant/classes" className="text-sm font-semibold text-brand-700 hover:underline">{t('Tout voir')}</Link>}>
            <ul className="divide-y divide-papier-ligne/70">
              {classes.map((c) => (
                <li key={c} className="flex items-center gap-4 py-3">
                  <span className="grid size-10 place-items-center rounded-xl bg-brand-50 font-display text-sm font-bold text-brand-800">{t(c.split(' ')[0])}</span>
                  <div className="flex-1">
                    <p className="font-semibold">{t(c)} {c === titulaire && <Star className="ml-1 inline size-3.5 text-feutre-700" aria-label={t('Classe principale')} />}</p>
                    <p className="text-[13px] text-encre-doux">{matieres.filter((m) => m.classe === c).map((m) => m.nom).join(', ')} · {elevesDe(c).length} {t('élèves')}</p>
                  </div>
                </li>
              ))}
            </ul>
          </Bloc>
          {titulaire ? (
            <Bloc titre={t('Ma classe principale : {titulaire}', { titulaire })} icone={Star} action={<Link to="/enseignant/classe-principale/saisies" className="text-sm font-semibold text-brand-700 hover:underline">{t('Suivi des saisies')}</Link>}>
              <p className="text-[15px] text-encre-doux">{t('Séquence 2 :')} <b className="text-encre">{t('3 matières sur 9')}</b> {t('validées,')} <b className="text-encre">2</b> {t('soumises,')} <b className="text-stylo">{t('2 pas encore commencées')}</b>.</p>
              <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-papier-2" aria-hidden>
                <span className="bg-valide" style={{ width: '33%' }} />
                <span className="bg-feutre" style={{ width: '22%' }} />
                <span className="bg-brand-400" style={{ width: '22%' }} />
              </div>
              <div className="mt-3 flex flex-wrap gap-4 text-xs text-encre-doux">
                <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-valide" />{t('Validées')}</span>
                <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-feutre" />{t('Soumises')}</span>
                <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-brand-400" />{t('En saisie')}</span>
                <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-papier-2" />{t('Non commencées')}</span>
              </div>
            </Bloc>
          ) : (
            <Bloc titre={t('Rappel')} icone={Megaphone}>
              <p className="text-[15px] leading-relaxed text-encre-doux">{t('Les conseils de classe du 1er trimestre auront lieu du')} <b className="text-encre">{t('8 au 10 décembre')}</b>{t('. Pensez à soumettre toutes vos notes avant le 5 décembre.')}</p>
            </Bloc>
          )}
        </div>
      </div>
    </>
  );
}

/* ===============================================================
 * Mon profil
 * ============================================================= */
export function MonProfil() {
  const { profil, titulaire } = useEnseignant();
  const { matieres, heures } = useMesReleves();
  const nom = `${profil.civilite} ${profil.nom} ${profil.prenom}`;
  return (
    <>
      <Titre titre={t('Mon profil')} texte={t('Vos informations dans l’établissement. Pour les modifier, adressez-vous à l’administration.')} action={<Link to="/enseignant/parametres" className="inline-flex min-h-11 items-center gap-2 rounded-[10px] bg-white px-4 text-sm font-semibold text-encre shadow-feuille ring-1 ring-inset ring-papier-ligne hover:bg-papier"><Settings className="size-4" aria-hidden />{t('Paramètres')}</Link>} />
      <div className="grid gap-6 lg:grid-cols-[1fr_1.3fr]">
        <section className="seyes relative overflow-hidden rounded-[24px] bg-brand-950 p-6 text-white sm:p-7">
          <Avatar name={nom} size="xl" className="ring-4 ring-white/10" />
          <h2 className="mt-5 font-display text-[26px] font-bold leading-tight tracking-[-0.02em]">{t(nom)}</h2>
          <p className="text-brand-200">{t(profil.specialite)} · {t(profil.contrat)}</p>
          {titulaire && <p className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-feutre px-3 py-1 text-sm font-bold text-encre"><Star className="size-4" aria-hidden />{t('Titulaire de la')} {t(titulaire)}</p>}
          <dl className="mt-6 grid gap-3 text-[15px]">
            <div className="flex justify-between gap-4"><dt className="text-brand-300">{t('Matricule')}</dt><dd className="font-mono font-semibold">{t(profil.matricule)}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-brand-300">{t('Téléphone')}</dt><dd className="font-semibold">{t(profil.telephone)}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-brand-300">{t('E-mail')}</dt><dd className="break-all text-right font-semibold">{t(profil.email)}</dd></div>
            <div className="flex justify-between gap-4"><dt className="text-brand-300">{t('Dans l’établissement depuis')}</dt><dd className="font-semibold">{t(profil.depuis)}</dd></div>
          </dl>
        </section>
        <div className="flex flex-col gap-6">
          <Bloc titre={t('Mes affectations, 2026-2027')}>
            <ul className="divide-y divide-papier-ligne/70">
              {matieres.map((a) => (
                <li key={a.id} className="flex items-center gap-4 py-3">
                  <div className="flex-1"><p className="font-semibold">{t(a.classe)} {a.classe === titulaire && <Pill tone="feutre" dot={false}>{t('Classe principale')}</Pill>}</p><p className="text-[13px] text-encre-doux">{t(a.nom)}{t(', coef.')} {a.coef}</p></div>
                  <span className="text-sm text-encre-doux">{heures(a.classe, a.nom).toLocaleString('fr-FR')} {t('h / semaine')}</span>
                </li>
              ))}
            </ul>
          </Bloc>
          <Bloc titre={t('Historique des classes principales')}>
            {profil.historiqueTitulaire.length === 0 ? (
              <p className="text-[15px] text-encre-doux">{t('Vous n’avez pas encore été titulaire d’une classe.')}</p>
            ) : (
              <ol className="flex flex-col gap-2">
                {profil.historiqueTitulaire.map((h, i) => (
                  <li key={h.annee} className={cn('flex items-center justify-between rounded-xl px-4 py-3', i === 0 ? 'bg-brand-50' : 'bg-papier')}>
                    <span className="font-semibold chiffres">{t(h.annee)}</span><span>{t(h.classe)}</span>
                  </li>
                ))}
              </ol>
            )}
          </Bloc>
        </div>
      </div>
    </>
  );
}

/* ===============================================================
 * Emploi du temps : rempli automatiquement depuis ceux des classes
 * ============================================================= */
const heures = ['07:30', '08:30', '09:30', '10:30', '11:30', '12:30', '13:30', '14:30', '15:30'];
const minutes = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3));

export function EmploiDuTemps() {
  const { profil, titulaire } = useEnseignant();
  const semaine = useSemaine();
  const total = semaine.reduce((s, j) => s + j.cours.length, 0);
  const heuresSemaine = semaine.reduce((s, j) => s + j.cours.reduce((tv, c) => tv + (minutes(c.fin) - minutes(c.debut)) / 60, 0), 0);
  const nom = `${profil.civilite} ${profil.nom} ${profil.prenom}`;
  const imprimerSemaine = () =>
    imprimer(`Emploi du temps ${nom}`, `${entete(`Emploi du temps · ${nom}`)}<p>${heuresSemaine} h par semaine · ${total} cours</p>
      <table><tr><th>Jour</th><th>Horaire</th><th>Classe</th><th>Matière</th><th>Salle</th></tr>
      ${semaine.flatMap((j) => j.cours.map((c) => `<tr><td>${j.jour}</td><td>${c.debut} – ${c.fin}</td><td>${html(c.classe)}</td><td>${html(c.matiere)}</td><td>${html(c.salle)}</td></tr>`)).join('')}</table>`);
  const debut = minutes('07:30');
  const fin = minutes('15:30');
  const px = 64 / 60;
  return (
    <>
      <Titre
        titre={t('Emploi du temps')}
        texte={t('{heuresSemaine} h de cours par semaine · {total} cours. Fait par le secrétariat ; toute modification apparaît ici aussitôt.', { heuresSemaine, total })}
        action={<Button icon={Download} onClick={imprimerSemaine} disabled={!total}>{t('Imprimer')}</Button>}
      />
      {total === 0 && <p className="mb-5 flex items-start gap-2 rounded-xl bg-feutre-50 px-4 py-3 text-sm"><AlertCircle className="mt-0.5 size-4 shrink-0 text-feutre-700" aria-hidden />{t('Le secrétariat n’a pas encore placé vos cours dans les emplois du temps des classes.')}</p>}
      {/* Téléphone : liste par jour */}
      <div className="flex flex-col gap-4 lg:hidden">
        {semaine.map((j, i) => (
          <Bloc key={j.jour} titre={i === 0 ? t('{jour} (aujourd’hui)', { jour: j.jour }) : t(j.jour)}>
            <ul className="flex flex-col gap-2">
              {j.cours.map((c) => (
                <li key={c.debut} className="flex items-center gap-3 rounded-xl bg-papier px-3.5 py-2.5">
                  <span className="font-display font-bold text-brand-700 chiffres">{t(c.debut)}</span>
                  <span className="font-semibold">{t(c.classe)}</span>
                  <span className="ml-auto text-[13px] text-encre-doux">{t(c.salle)}</span>
                </li>
              ))}
            </ul>
          </Bloc>
        ))}
      </div>
      {/* Ordinateur : grille de la semaine */}
      <section className="hidden overflow-hidden rounded-[22px] bg-white shadow-feuille lg:block">
        <div className="grid grid-cols-[4rem_repeat(5,1fr)] pb-4">
          <div />
          {semaine.map((j, i) => <div key={j.jour} className={cn('border-b border-l border-papier-ligne/70 px-3 py-3 text-sm font-semibold', i === 0 && 'bg-brand-50 text-brand-800')}>{t(j.jour)}</div>)}
          <div className="relative" style={{ height: (fin - debut) * px }}>
            {heures.map((h) => <span key={h} className="absolute right-2 -translate-y-1/2 text-[11px] font-semibold text-encre-pale chiffres" style={{ top: Math.max(8, (minutes(h) - debut) * px) }}>{t(h)}</span>)}
          </div>
          {semaine.map((j) => (
            <div key={j.jour} className="relative border-l border-papier-ligne/70" style={{ height: (fin - debut) * px }}>
              {heures.map((h) => <span key={h} className="absolute inset-x-0 border-t border-dashed border-papier-ligne/70" style={{ top: (minutes(h) - debut) * px }} aria-hidden />)}
              {j.cours.map((c) => (
                <div key={c.debut} className={cn('absolute inset-x-1.5 overflow-hidden rounded-xl p-2.5 text-xs', c.classe === titulaire ? 'bg-brand-700 text-white' : 'bg-brand-100 text-brand-900')} style={{ top: (minutes(c.debut) - debut) * px + 2, height: (minutes(c.fin) - minutes(c.debut)) * px - 4 }}>
                  <p className="font-bold">{t(c.classe)}</p>
                  <p className="opacity-80">{t(c.matiere)} · {t(c.debut)}–{t(c.fin)}</p>
                  <p className="opacity-80">{t(c.salle)}</p>
                </div>
              ))}
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

/* ===============================================================
 * Notifications
 * ============================================================= */
export function Notifications() {
  const { cle } = useEnseignant();
  const toutes = notificationsEnseignant.filter((n) => n.prof === cle || n.prof === 'tous');
  const [lues, setLues] = useState<number[]>(toutes.filter((n) => n.lu).map((n) => n.id));
  const [filtre, setFiltre] = useState<'toutes' | 'non_lues'>('toutes');
  const liste = toutes.filter((n) => filtre === 'toutes' || !lues.includes(n.id));
  const jours = [...new Set(liste.map((n) => n.jour))];
  const nonLues = toutes.filter((n) => !lues.includes(n.id)).length;
  const icones = { correction: [MessageSquareWarning, 'bg-stylo-50 text-stylo'], validation: [CheckCheck, 'bg-valide-50 text-valide'], renvoi: [RotateCcw, 'bg-orange-50 text-orange'], ecole: [Megaphone, 'bg-feutre-50 text-feutre-700'], rappel: [Clock, 'bg-brand-50 text-brand-700'] } as const;
  return (
    <>
      <Titre titre={t('Notifications')} texte={t('Demandes de correction, validations et messages de l’établissement.')} action={nonLues > 0 ? <Button variant="secondary" icon={CheckCheck} onClick={() => setLues(toutes.map((n) => n.id))}>{t('Tout marquer comme lu')}</Button> : undefined} />
      <div className="mb-5"><Segmented label={t('Filtrer')} value={filtre} onChange={setFiltre} options={[{ value: 'toutes', label: 'Toutes' }, { value: 'non_lues', label: 'Non lues', count: nonLues }]} /></div>
      {liste.length === 0 ? <Bloc><p className="flex items-center gap-3 py-4 text-encre-doux"><BellRing className="size-5" aria-hidden />{t('Vous avez tout lu.')}</p></Bloc> : jours.map((j) => (
        <section key={j} className="mb-6">
          <h2 className="mb-2.5 text-sm font-semibold text-encre-doux">{t(j)}</h2>
          <ul className="flex flex-col gap-2.5">
            {liste.filter((n) => n.jour === j).map((n) => {
              const [Icone, teinte] = icones[n.type];
              const lu = lues.includes(n.id);
              return (
                <li key={n.id}>
                  <button onClick={() => setLues([...new Set([...lues, n.id])])} className={cn('flex w-full cursor-pointer gap-4 rounded-[20px] bg-white p-4 text-left shadow-feuille sm:p-5', !lu && 'ring-2 ring-brand-200')}>
                    <span className={cn('grid size-11 shrink-0 place-items-center rounded-2xl', teinte)}><Icone className="size-5" aria-hidden /></span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2"><span className="font-semibold">{t(n.titre)}</span>{!lu && <span className="size-2 rounded-full bg-brand-600" aria-label={t('Non lue')} />}</span>
                      <span className="mt-1 block text-[15px] leading-relaxed text-encre-doux">{t(n.texte)}</span>
                      <span className="mt-1.5 block text-xs text-encre-pale">{t(n.quand)}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </>
  );
}

/* ===============================================================
 * Paramètres
 * ============================================================= */
export function Parametres() {
  const { profil } = useEnseignant();
  const toast = useToast();
  const [prefs, setPrefs] = useState({ corrections: true, validations: true, rappels: true, sms: false });
  const options: { id: keyof typeof prefs; label: string; aide: string }[] = [
    { id: 'corrections', label: 'Demandes de correction', aide: 'Quand l’administration demande de corriger une note.' },
    { id: 'validations', label: 'Validation et renvoi des notes', aide: 'Quand vos notes sont validées ou renvoyées.' },
    { id: 'rappels', label: 'Rappels de fin de saisie', aide: 'Quelques jours avant la date limite.' },
    { id: 'sms', label: 'Recevoir aussi par SMS', aide: 'En plus de la notification dans l’espace.' },
  ];
  return (
    <>
      <Titre titre={t('Paramètres')} texte={t('Vos coordonnées, votre mot de passe et vos notifications.')} />
      <div className="grid gap-6 lg:grid-cols-2">
        <Bloc titre={t('Coordonnées')}>
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); toast(t('Coordonnées enregistrées.')); }}>
            <div><label htmlFor="e-tel" className="field-label">{t('Téléphone')}</label><input id="e-tel" type="tel" defaultValue={profil.telephone} className="field-input" autoComplete="tel" /><p className="field-hint">{t('Sert à vous connecter et à recevoir les codes par SMS.')}</p></div>
            <div><label htmlFor="e-mail" className="field-label">{t('E-mail')}</label><input id="e-mail" type="email" defaultValue={profil.email} className="field-input" autoComplete="email" /></div>
            <Button type="submit" className="justify-self-start">{t('Enregistrer')}</Button>
          </form>
        </Bloc>
        <div className="flex flex-col gap-6">
          <Bloc titre={t('Notifications')}>
            <ul className="flex flex-col gap-1">
              {options.map((o) => (
                <li key={o.id}>
                  <label className="flex min-h-14 cursor-pointer items-center justify-between gap-4 py-2">
                    <span><span className="block font-medium">{t(o.label)}</span><span className="block text-[13px] text-encre-doux">{t(o.aide)}</span></span>
                    <span className="relative inline-flex shrink-0">
                      <input type="checkbox" checked={prefs[o.id]} onChange={() => setPrefs({ ...prefs, [o.id]: !prefs[o.id] })} className="peer sr-only" />
                      <span className="h-7 w-12 rounded-full bg-papier-ligne transition-colors peer-checked:bg-brand-700 peer-focus-visible:ring-2 peer-focus-visible:ring-brand-500 peer-focus-visible:ring-offset-2" />
                      <span className="absolute left-0.5 top-0.5 size-6 rounded-full bg-white shadow transition-transform peer-checked:translate-x-5" />
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </Bloc>
          <Bloc titre={t('Sécurité')}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="flex items-center gap-3 text-[15px]"><KeyRound className="size-5 text-encre-doux" aria-hidden />{t('Mot de passe modifié il y a 3 mois')}</p>
              <Link to="/mot-de-passe-oublie" className="inline-flex min-h-10 items-center rounded-xl bg-papier px-4 text-sm font-semibold text-brand-800 hover:bg-brand-50">{t('Changer le mot de passe')}</Link>
            </div>
          </Bloc>
        </div>
      </div>
    </>
  );
}
