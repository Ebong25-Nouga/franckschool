import { localeDates } from '../../lib/langue';
import clsx from 'clsx';
import { AlertTriangle, ArrowLeft, Check, ChevronLeft, Circle, FlaskConical, Globe2, History, LifeBuoy, Loader2, School, ShieldCheck, Undo2, Wrench, X, type LucideIcon } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Modal, Panel, useToast } from '../../components/kit';
import { maintenant } from '../../lib/horloge';
import {
  ECOLES, JOURS_ANNULATION, PORTEES, annulable, annulerRestauration, espace, etapesRestauration, lancerRestauration, lireSauvegardes, pertes, restaurationEnCours, tailleCopie,
  type Pertes, type Portee, type Restauration,
} from '../../lib/sauvegardes';
import { t } from '@/lib/langue';

/**
 * Restauration d'une sauvegarde (cahier Super Admin, section 24 ; maquette validée le 03/12).
 * 1. quoi restaurer (tout, une école, ou seulement vérifier sur un serveur de test) ;
 * 2. ce qui sera perdu, et la copie de sécurité faite juste avant ;
 * 3. confirmation renforcée (motif, mot de passe, mot RESTAURER).
 * Grand écran : les trois blocs l'un sous l'autre ; téléphone et tablette : une étape à la fois.
 */

const hm = (iso: string) => new Date(iso).toLocaleTimeString(localeDates(), { hour: '2-digit', minute: '2-digit' });
function jour(iso: string) {
  const a = new Date(iso);
  a.setHours(0, 0, 0, 0);
  const b = maintenant();
  b.setHours(0, 0, 0, 0);
  const e = Math.round((b.getTime() - a.getTime()) / 86400000);
  return e === 0 ? 'aujourd’hui' : e === 1 ? 'hier' : `le ${new Date(iso).toLocaleDateString(localeDates(), { day: '2-digit', month: '2-digit' })}`;
}
const quandS = (iso: string) => `${jour(iso)} à ${hm(iso)}`;
const fcfa = (n: number) => `${n.toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ')} FCFA`;
const MOT = 'RESTAURER';
const CHOIX: { p: Portee; icon: LucideIcon; titre: string; texte: string }[] = [
  { p: 'tout', icon: Globe2, titre: 'Toute la plateforme', texte: 'Toutes les écoles reviennent à cette sauvegarde. Pour une panne grave.' },
  { p: 'ecole', icon: School, titre: 'Une seule école', texte: 'Les autres écoles ne sont pas touchées.' },
  { p: 'verification', icon: FlaskConical, titre: 'Seulement vérifier', texte: 'Test sur un serveur à part. Rien n’est modifié. À faire chaque mois.' },
];

function Etapes({ n, verif }: { n: number; verif: boolean }) {
  const noms = ['Quoi restaurer', verif ? 'Ce qui sera fait' : 'Ce qui sera perdu', 'Confirmer', verif ? 'Vérification' : 'Restauration'];
  return (
    <>
    <div className="mb-4 sm:hidden">
      <p className="text-[13px] font-semibold text-encre">{t('Étape')} {n + 1} {t('sur 4 ·')} <span className="text-brand-700">{t(noms[n])}</span></p>
      <div className="mt-2 grid grid-cols-4 gap-1.5" aria-hidden>{noms.map((tv, i) => <span key={tv} className={clsx('h-1.5 rounded-full', i < n ? 'bg-valide' : i === n ? 'bg-brand-700' : 'bg-papier-ligne')} />)}</div>
    </div>
    <ol className="mb-5 hidden grid-cols-4 gap-2 sm:grid" aria-label={t('Étapes')}>
      {noms.map((tv, i) => (
        <li key={tv} aria-current={i === n ? 'step' : undefined} className={clsx('flex min-w-0 items-center gap-2 rounded-xl px-3 py-2 text-[13px] font-semibold ring-1 ring-inset', i < n ? 'bg-white text-valide-700 ring-papier-ligne' : i === n ? 'bg-white text-encre ring-2 ring-brand-700' : 'bg-white/60 text-encre-pale ring-papier-ligne')}>
          <span className={clsx('grid size-[22px] shrink-0 place-items-center rounded-full text-[11.5px]', i < n ? 'bg-valide-50' : i === n ? 'bg-brand-700 text-white' : 'bg-papier-2')}>{i < n ? <Check className="size-3" aria-hidden /> : i + 1}</span>
          <span className="truncate">{t(tv)}</span>
        </li>
      ))}
    </ol>
    </>
  );
}

function Bloc({ n, titre, sous, visible, children }: { n: number; titre: string; sous?: ReactNode; visible: boolean; children: ReactNode }) {
  return (
    <Panel className={clsx('mb-4 p-4 sm:p-5', !visible && 'hidden lg:block')}>
      <h2 className="text-[16px] font-semibold">{n}. {t(titre)}</h2>
      {sous && <p className="mb-4 mt-0.5 text-[13px] text-encre-doux">{sous}</p>}
      {children}
    </Panel>
  );
}

export function Restaurer() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const etat = lireSauvegardes();
  const s = etat.liste.find((x) => x.id === params.get('id'));
  const [portee, setPortee] = useState<Portee>((params.get('portee') as Portee) || 'ecole');
  const [ecole, setEcole] = useState(ECOLES[0].nom);
  const [etape, setEtape] = useState(params.get('portee') ? 1 : 0);
  const [motif, setMotif] = useState(params.get('portee') === 'verification' ? 'Test mensuel' : '');
  const [mdp, setMdp] = useState('');
  const [mot, setMot] = useState('');
  const [prevenir, setPrevenir] = useState(true);
  const [essai, setEssai] = useState(false);
  const [erreur, setErreur] = useState('');

  if (!s || s.statut !== 'reussie' || s.effaceeLe) return <Navigate to="/plateforme/sauvegardes" replace />;
  const verif = portee === 'verification';
  const p = pertes(s, portee, ecole);
  const copie = tailleCopie(etat.liste, portee, ecole);
  const libre = espace(etat.liste).libre;
  const enCours = restaurationEnCours(etat.restaurations);
  const okMotif = motif.trim().length >= 5;
  const okMdp = mdp.length >= 6;
  const okMot = verif || mot.trim().toUpperCase() === MOT;
  const pret = okMotif && okMdp && okMot;
  const cible = portee === 'ecole' ? ecole : portee === 'tout' ? 'toute la plateforme' : 'serveur de test';

  const lancer = () => {
    setEssai(true);
    if (!pret) return;
    const r = lancerRestauration({ sauvegardeId: s.id, portee, ecole, motif: motif.trim(), prevenir });
    if (typeof r === 'string') return setErreur(t(r));
    toast(verif ? t('Test de restauration lancé.') : t('Restauration lancée. Une copie de sécurité est faite d’abord.'));
    navigate(`/plateforme/sauvegardes/restauration?id=${r.id}`, { replace: true });
  };

  const resume = (
    <dl className="text-[13px]">
      {[
        ['Sauvegarde', `${s.id} · ${quandS(s.debut)}`],
        ['Restaurer', portee === 'ecole' ? ecole : PORTEES[portee]],
        ...(verif
          ? [['Données réelles', <span className="text-valide-700">{t('Non touchées')}</span>], ['Durée', '≈ 6 min']]
          : [
              ['Retour en arrière de', <span className="text-orange">{p.heures} {t('h de saisie')}</span>],
              ...(portee === 'ecole' ? [['Autres écoles', <span className="text-valide-700">{t('Non touchées')}</span>]] : []),
              ['Copie de sécurité', <span className="text-valide-700">{t('Faite juste avant')}</span>],
              ['Pendant l’opération', portee === 'ecole' ? 'École en maintenance · ≈ 3 min' : 'Plateforme en maintenance · ≈ 9 min'],
            ]),
      ].map(([l, v], i) => (
        <div key={String(l)} className={clsx('flex justify-between gap-3 py-2', i && 'border-t border-papier-ligne/70')}>
          <dt className="shrink-0 text-encre-doux">{l}</dt>
          <dd className="min-w-0 text-right font-semibold">{v}</dd>
        </div>
      ))}
    </dl>
  );

  return (
    <div>
      <nav className="mb-2 flex items-center gap-1.5 text-[13px] text-encre-doux" aria-label={t('Fil d’Ariane')}>
        <Link to="/plateforme/sauvegardes" className="hover:text-encre hover:underline">{t('Sauvegardes')}</Link><span aria-hidden>›</span><b className="text-brand-700">{t('Restaurer')} {t(s.id)}</b>
      </nav>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[26px] font-bold leading-tight tracking-[-0.025em] sm:text-[32px]">{t('Restaurer une sauvegarde')}</h1>
          <p className="mt-1 text-[14px] text-encre-doux">{quandS(s.debut).replace(/^./, (c) => c.toUpperCase())} · {s.tailleMo} {t('Mo · chiffrée · empreinte vérifiée ✓')}</p>
        </div>
        <Link to="/plateforme/sauvegardes" className="hidden min-h-11 items-center rounded-[10px] bg-white px-4 text-sm font-semibold ring-1 ring-inset ring-papier-ligne hover:ring-brand-300 sm:inline-flex">{t('Annuler')}</Link>
      </div>

      {enCours && (
        <p className="mb-4 rounded-2xl bg-orange-50 px-4 py-3 text-sm text-orange">
          {t('Une restauration est déjà en cours (')}{t(enCours.id)}). <Link to={`/plateforme/sauvegardes/restauration?id=${enCours.id}`} className="font-semibold underline">{t('La suivre')}</Link>
        </p>
      )}

      <Etapes n={etape} verif={verif} />

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0">
          <Bloc n={1} titre={verif ? t('Que voulez-vous faire ?') : t('Que voulez-vous restaurer ?')} sous="Les sauvegardes contiennent toute la plateforme ; on peut n’en reprendre qu’une partie." visible={etape === 0}>
            <div className="grid gap-2.5 md:grid-cols-3" role="radiogroup" aria-label={t('Portée')}>
              {CHOIX.map((c) => (
                <div key={c.p} role="radio" aria-checked={portee === c.p} tabIndex={0} onClick={() => setPortee(c.p)} onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && setPortee(c.p)} className={clsx('cursor-pointer rounded-2xl p-3.5 ring-inset transition-colors', portee === c.p ? 'bg-brand-50/70 ring-2 ring-brand-700' : 'ring-1 ring-papier-ligne hover:ring-brand-300')}>
                  <c.icon className={clsx('size-5', portee === c.p ? 'text-brand-700' : 'text-encre-pale')} aria-hidden />
                  <b className="mt-1.5 block text-[14px]">{t(c.titre)}</b>
                  <span className="mt-0.5 block text-[13px] leading-snug text-encre-doux">{t(c.texte)}</span>
                  {c.p === 'ecole' && portee === 'ecole' && (
                    <select aria-label={t('École à restaurer')} value={ecole} onClick={(e) => e.stopPropagation()} onChange={(e) => setEcole(e.target.value)} className="field-input mt-2.5 h-10 min-h-0 py-0 text-[13.5px]">
                      {ECOLES.map((e) => <option key={e.nom} value={e.nom}>{t(e.nom)}</option>)}
                    </select>
                  )}
                </div>
              ))}
            </div>
          </Bloc>

          <Bloc n={2} titre={verif ? t('Ce qui sera fait') : t('Ce qui sera perdu')} visible={etape === 1}
            sous={verif ? 'La sauvegarde est remise sur un serveur à part, puis 5 écoles sont ouvertes au hasard pour vérifier que tout s’affiche.' : <>{t('Tout ce que')} {portee === 'ecole' ? t(ecole) : t('les écoles ont')} {portee === 'ecole' ? 'a ' : ''}{t('saisi depuis')} <b className="text-encre">{quandS(s.debut)}</b> {t('sera effacé.')}</>}>
            {verif ? (
              <p className="flex gap-2.5 rounded-2xl bg-valide-50 px-4 py-3 text-[13.5px] text-valide-700"><ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden /><span><b>{t('Aucune donnée réelle n’est modifiée.')}</b> {t('Les écoles continuent de travailler normalement pendant le test.')}</span></p>
            ) : (
              <>
                <Perdu p={p} />
                <p className={clsx('mt-3 flex gap-2.5 rounded-2xl px-4 py-3 text-[13.5px]', copie > libre ? 'bg-stylo-50 text-stylo-700' : 'bg-valide-50 text-valide-700')}>
                  <LifeBuoy className="mt-0.5 size-4 shrink-0" aria-hidden />
                  {copie > libre ? (
                    <span><b>{t('Pas assez d’espace pour la copie de sécurité')}</b> ({copie} {t('Mo nécessaires,')} {libre} {t('Mo libres).')} <Link to="/plateforme/sauvegardes" className="font-semibold underline">{t('Réduisez d’abord la conservation')}</Link>.</span>
                  ) : (
                    <span><b>{t('Copie de sécurité automatique.')}</b> {t('Juste avant, l’état actuel')} {portee === 'ecole' ? t('de l’école') : t('de la plateforme')} {t('est sauvegardé (')}{copie} {t('Mo). Vous pourrez y revenir pendant')} {JOURS_ANNULATION} {t('jours.')}</span>
                  )}
                </p>
              </>
            )}
          </Bloc>

          <Bloc n={3} titre={t('Confirmer')} visible={etape === 2} sous={verif ? 'Noté au journal ; la date du test apparaît en haut de la page Sauvegardes.' : 'Action grave : notée au journal avec votre nom et votre adresse IP.'}>
            <div className="mb-4 rounded-2xl bg-papier/70 px-4 py-1 xl:hidden">{resume}</div>
            <label className="block">
              <span className="field-label">{t('Motif')} <span className="text-stylo">*</span></span>
              <input value={motif} onChange={(e) => setMotif(e.target.value)} className="field-input" placeholder={verif ? t('Ex. : Test mensuel') : t('Ex. : Notes du 3e B supprimées par erreur')} />
              {essai && !okMotif && <span className="mt-1 block text-[12.5px] font-medium text-stylo-700">{t('Motif obligatoire (5 caractères minimum).')}</span>}
            </label>
            <div className={clsx('mt-3 grid gap-3', !verif && 'sm:grid-cols-2')}>
              <label className="block">
                <span className="field-label">{t('Votre mot de passe')} <span className="text-stylo">*</span></span>
                <input type="password" autoComplete="current-password" value={mdp} onChange={(e) => setMdp(e.target.value)} className="field-input" />
                {essai && !okMdp && <span className="mt-1 block text-[12.5px] font-medium text-stylo-700">{t('Mot de passe obligatoire.')}</span>}
              </label>
              {!verif && (
                <label className="block">
                  <span className="field-label">{t('Tapez')} <span className="font-mono tracking-wider text-stylo">{t(MOT)}</span> <span className="text-stylo">*</span></span>
                  <input value={mot} onChange={(e) => setMot(e.target.value)} autoCapitalize="characters" autoComplete="off" spellCheck={false} className="field-input font-mono tracking-wider" />
                  {essai && !okMot && <span className="mt-1 block text-[12.5px] font-medium text-stylo-700">{t('Tapez exactement')} {t(MOT)}.</span>}
                </label>
              )}
            </div>
            {portee === 'ecole' && (
              <label className="mt-3 flex cursor-pointer items-center gap-2.5 text-[13.5px]">
                <input type="checkbox" checked={prevenir} onChange={(e) => setPrevenir(e.target.checked)} className="size-4 accent-brand-700" /> {t('Prévenir l’administrateur de l’école par e-mail')}
              </label>
            )}
            <p className="mt-2 text-[12.5px] text-encre-doux">{t('Démonstration : tout mot de passe de 6 caractères ou plus est accepté.')}</p>
            {erreur && <p role="alert" className="mt-3 rounded-xl bg-stylo-50 px-3.5 py-3 text-[13.5px] font-medium text-stylo-700">{t(erreur)}</p>}
            <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="secondary" className="lg:hidden" onClick={() => setEtape(1)}>{t('Retour')}</Button>
              <Link to="/plateforme/sauvegardes" className="hidden min-h-11 items-center justify-center rounded-[10px] bg-white px-4 text-sm font-semibold ring-1 ring-inset ring-papier-ligne hover:ring-brand-300 lg:inline-flex">{t('Retour')}</Link>
              <Button variant={verif ? 'primary' : 'danger'} size="lg" icon={verif ? FlaskConical : History} disabled={!!enCours || (!verif && copie > libre)} onClick={lancer} className={clsx('sm:min-h-11', !pret && 'opacity-60')}>
                {verif ? t('Lancer le test') : <span className="truncate">{t('Restaurer')} {portee === 'ecole' ? t(ecole) : t('toute la plateforme')}</span>}
              </Button>
            </div>
          </Bloc>

          {/* Téléphone et tablette : une étape à la fois */}
          {etape < 2 && (
            <div className="flex gap-2 lg:hidden">
              {etape > 0 ? <Button variant="secondary" icon={ChevronLeft} onClick={() => setEtape(etape - 1)}>{t('Retour')}</Button> : <Link to="/plateforme/sauvegardes" className="inline-flex min-h-12 items-center rounded-[10px] bg-white px-4 text-sm font-semibold ring-1 ring-inset ring-papier-ligne">{t('Annuler')}</Link>}
              <Button size="lg" className="flex-1" onClick={() => setEtape(etape + 1)}>{t('Continuer')}</Button>
            </div>
          )}
        </div>

        <aside className="hidden xl:block" aria-label={t('Résumé')}>
          <Panel className="sticky top-24 p-5">
            <h2 className="text-[15px] font-semibold">{t('Résumé')}</h2>
            <p className="mb-2 mt-0.5 text-[12.5px] text-encre-doux">{t('Vérifiez avant de confirmer (')}{t(cible)})</p>
            {resume}
          </Panel>
        </aside>
      </div>
    </div>
  );
}

function Perdu({ p }: { p: Pertes }) {
  const lignes: [number, string][] = [
    [p.paiements, `paiement${p.paiements > 1 ? 's' : ''} encaissé${p.paiements > 1 ? 's' : ''}${p.paiements ? ` (${fcfa(p.montant)})` : ''}`],
    [p.notes, `note${p.notes > 1 ? 's' : ''} saisie${p.notes > 1 ? 's' : ''}`],
    [p.inscriptions, `nouvelle${p.inscriptions > 1 ? 's' : ''} inscription${p.inscriptions > 1 ? 's' : ''}`],
    [p.appels, `appel${p.appels > 1 ? 's' : ''} de classe`],
    [p.recus, `reçu${p.recus > 1 ? 's' : ''} imprimé${p.recus > 1 ? 's' : ''}`],
    [p.bulletins, `modification${p.bulletins > 1 ? 's' : ''} de bulletin`],
  ];
  return (
    <div className="rounded-2xl bg-orange-50 px-4 py-3.5 text-[13.5px] text-[#6B3A00]">
      <p className="flex items-center gap-2 font-bold"><AlertTriangle className="size-4 shrink-0" aria-hidden /> {p.heures} {t('h de saisie seront annulées :')}</p>
      <ul className="mt-2 grid gap-x-5 gap-y-1 sm:grid-cols-2">
        {lignes.map(([n, tv]) => <li key={tv}><b className="chiffres text-[#4A2800]">{n}</b> {t(tv)}</li>)}
      </ul>
      {p.paiements > 0 && <p className="mt-2.5">{t('Les reçus déjà remis aux parents restent valables : pensez à ressaisir ces paiements.')}</p>}
    </div>
  );
}

/* =========================================================
 * Suivi d'une restauration (en cours, puis résultat)
 * ======================================================= */
export function SuiviRestauration() {
  const [params] = useSearchParams();
  const toast = useToast();
  const [etat, setEtat] = useState(lireSauvegardes);
  const [annuler, setAnnuler] = useState(false);
  useEffect(() => {
    const f = () => setEtat(lireSauvegardes());
    window.addEventListener('fs:sauvegardes', f);
    return () => window.removeEventListener('fs:sauvegardes', f);
  }, []);
  const r = etat.restaurations.find((x) => x.id === params.get('id'));
  if (!r) return <Navigate to="/plateforme/sauvegardes?onglet=restaurations" replace />;
  const etapes = etapesRestauration(r);
  const verif = r.portee === 'verification';
  const pct = r.statut === 'reussie' ? 100 : Math.round((r.etape / etapes.length) * 100);
  const cible = r.portee === 'ecole' ? r.ecole : r.portee === 'tout' ? 'Toute la plateforme' : 'Serveur de test';
  const peutAnnuler = annulable(r, etat.liste);

  return (
    <div>
      <nav className="mb-2 flex items-center gap-1.5 text-[13px] text-encre-doux" aria-label={t('Fil d’Ariane')}>
        <Link to="/plateforme/sauvegardes?onglet=restaurations" className="inline-flex items-center gap-1 hover:text-encre hover:underline"><ArrowLeft className="size-3.5" aria-hidden /> {t('Restaurations')}</Link><span aria-hidden>›</span><b className="text-brand-700">{t(r.id)}</b>
      </nav>
      <h1 className="mb-5 text-[26px] font-bold leading-tight tracking-[-0.025em] sm:text-[32px]">{verif ? t('Test de restauration') : t('Restauration')} {r.statut === 'en_cours' ? t('en cours…') : ''}</h1>

      {r.statut === 'en_cours' && !verif && (
        <p className="mb-4 flex items-start gap-2.5 rounded-2xl bg-encre px-4 py-3 text-[13.5px] text-white">
          <Wrench className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span><b>{r.portee === 'ecole' ? t('{ecole} est en maintenance', { ecole: String(r.ecole) }) : t('La plateforme est en maintenance')}</b> {t('pendant la restauration.')}{r.portee === 'ecole' ? t(' Les autres écoles fonctionnent normalement.') : t(' Les utilisateurs voient un message d’attente.')}</span>
        </p>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Panel className="min-w-0 p-4 sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-[16px] font-semibold">{r.statut === 'en_cours' ? t('Avancement') : r.annuleeLe ? t('Restauration annulée') : r.statut === 'reussie' ? (verif ? t('Test réussi') : t('Restauration réussie')) : (verif ? t('Test échoué') : t('Restauration échouée'))}</h2>
              <p className="mt-0.5 text-[13px] text-encre-doux">{t(r.sauvegardeId)} → {cible} {t('· lancée')} {quandS(r.debut)} {t('par')} {t(r.par)}</p>
            </div>
            {r.statut !== 'en_cours' && (r.annuleeLe ? <Etiquette ton="neutre" icon={Undo2}>{t('Annulée')}</Etiquette> : r.statut === 'reussie' ? <Etiquette ton="valide" icon={Check}>{t('Réussie')}</Etiquette> : <Etiquette ton="stylo" icon={X}>{t('Échouée')}</Etiquette>)}
          </div>
          <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-papier-2" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={t('Avancement')}>
            <div className={clsx('h-full rounded-full transition-[width] duration-700', r.statut === 'echouee' ? 'bg-stylo' : r.statut === 'reussie' ? 'bg-valide' : 'bg-brand-700')} style={{ width: `${r.statut === 'echouee' ? Math.max(pct, 8) : pct}%` }} />
          </div>
          <p className="mt-2 text-[13px] text-encre-doux">{r.statut === 'en_cours' ? t('{pct} % · environ {v2} min restante{v3}', { pct, v2: Math.max(1, Math.round(((etapes.length - r.etape) * (verif ? 72 : r.portee === 'ecole' ? 38 : 105)) / 60)), v3: etapes.length - r.etape > 1 ? 's' : '' }) : r.fin ? t('Terminée {v1}', { v1: quandS(r.fin) }) : ''}</p>
          <ol className="mt-3 space-y-0.5 text-[14px]">
            {etapes.map((tv, i) => {
              const fait = i < r.etape || r.statut === 'reussie';
              const ici = i === r.etape && r.statut === 'en_cours';
              const ko = i === r.etape && r.statut === 'echouee';
              return (
                <li key={tv} className={clsx('flex items-start gap-2.5 py-1.5', fait ? 'text-encre' : ici ? 'font-semibold text-brand-700' : ko ? 'font-semibold text-stylo-700' : 'text-encre-pale')}>
                  {fait ? <Check className="mt-0.5 size-4 shrink-0 text-valide" aria-hidden /> : ici ? <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin" aria-hidden /> : ko ? <X className="mt-0.5 size-4 shrink-0" aria-hidden /> : <Circle className="mt-0.5 size-4 shrink-0" aria-hidden />}
                  <span>{t(tv)}{i === 0 && r.copieSecurite ? ` (${r.copieSecurite})` : ''}</span>
                </li>
              );
            })}
          </ol>
          {r.statut === 'echouee' && <p className="mt-3 rounded-xl bg-stylo-50 px-3.5 py-3 text-[13.5px] text-stylo-700"><b>{r.erreur}.</b> {t('Rien n’a été modifié.')}{verif ? t(' Faites une nouvelle sauvegarde puis refaites le test.') : ''}</p>}
          {r.statut === 'en_cours' && <p className="mt-3 text-[12.5px] text-encre-pale">{t('Vous pouvez quitter cette page : une notification vous préviendra à la fin.')}</p>}
          {r.statut === 'reussie' && !r.annuleeLe && (
            <p className="mt-3 rounded-xl bg-valide-50 px-3.5 py-3 text-[13.5px] text-valide-700">
              {verif ? t('La sauvegarde est lisible et complète : 5 écoles ont été ouvertes sans erreur. Prochain test dans 30 jours.') : t('Les données sont revenues {v1}.{v2}', { v1: quandS(r.sauvegardeLe), v2: r.prevenir ? ' L’administrateur de l’école a été prévenu par e-mail.' : '' })}
            </p>
          )}
          {r.annuleeLe && <p className="mt-3 rounded-xl bg-papier px-3.5 py-3 text-[13.5px] text-encre-doux">{t('Annulée')} {quandS(r.annuleeLe)} {t('par')} {r.annuleePar} {t(': retour à la copie de sécurité')} {r.copieSecurite}{t('. Motif :')} {r.motifAnnulation}.</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            {peutAnnuler && <Button variant="secondary" icon={Undo2} onClick={() => setAnnuler(true)}>{t('Annuler cette restauration')}</Button>}
            <Link to="/plateforme/sauvegardes?onglet=restaurations" className="inline-flex min-h-11 items-center gap-2 rounded-[10px] bg-white px-4 text-sm font-semibold ring-1 ring-inset ring-papier-ligne hover:ring-brand-300"><History className="size-4" aria-hidden /> {t('Toutes les restaurations')}</Link>
          </div>
        </Panel>

        <Panel className="p-4 sm:p-5">
          <h2 className="text-[15px] font-semibold">{t('Détails')}</h2>
          <dl className="mt-2 text-[13px]">
            {([
              ['Numéro', r.id],
              ['Depuis', `${r.sauvegardeId} · ${quandS(r.sauvegardeLe)}`],
              ['Portée', r.portee === 'ecole' ? `Une école : ${r.ecole}` : PORTEES[r.portee]],
              ['Motif', r.motif],
              ...(r.pertes && !verif ? [['Saisie annulée', `${r.pertes.heures} h · ${r.pertes.paiements} paiements, ${r.pertes.notes} notes`]] : []),
              ...(r.copieSecurite ? [['Copie de sécurité', `${r.copieSecurite} · gardée ${JOURS_ANNULATION} jours`]] : []),
              ['Lancée par', r.par],
            ] as [string, string][]).map(([l, v], i) => (
              <div key={l} className={clsx('flex justify-between gap-3 py-2', i && 'border-t border-papier-ligne/70')}><dt className="shrink-0 text-encre-doux">{t(l)}</dt><dd className="min-w-0 text-right font-semibold">{t(v)}</dd></div>
            ))}
          </dl>
        </Panel>
      </div>

      {annuler && <Annulation r={r} onClose={() => setAnnuler(false)} onOk={(motif) => { annulerRestauration(r.id, motif); setAnnuler(false); setEtat(lireSauvegardes()); toast(t('{v1} est revenu{v2} à son état d’avant la restauration.', { v1: r.ecole ?? t('La plateforme'), v2: r.ecole ? '' : 'e' })); }} />}
    </div>
  );
}

function Etiquette({ ton, icon: I, children }: { ton: 'valide' | 'stylo' | 'neutre'; icon: LucideIcon; children: ReactNode }) {
  return <span className={clsx('inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[12.5px] font-semibold', ton === 'valide' ? 'bg-valide-50 text-valide-700' : ton === 'stylo' ? 'bg-stylo-50 text-stylo-700' : 'bg-papier-2 text-encre-doux')}><I className="size-3.5" aria-hidden />{children}</span>;
}

function Annulation({ r, onClose, onOk }: { r: Restauration; onClose: () => void; onOk: (motif: string) => void }) {
  const [motif, setMotif] = useState('');
  const [mdp, setMdp] = useState('');
  const [essai, setEssai] = useState(false);
  return (
    <Modal
      title={t('Annuler la restauration')}
      lead={`${r.ecole ?? 'La plateforme'} revient à son état d’avant ${quandS(r.debut)}, grâce à la copie de sécurité ${r.copieSecurite}.`}
      onClose={onClose}
      footer={<><Button variant="secondary" onClick={onClose}>{t('Fermer')}</Button><Button variant="danger" icon={Undo2} onClick={() => { setEssai(true); if (motif.trim().length >= 5 && mdp.length >= 6) onOk(motif.trim()); }}>{t('Revenir en arrière')}</Button></>}
    >
      <p className="mb-3 rounded-xl bg-orange-50 px-3.5 py-3 text-[13.5px] text-orange">{t('Ce qui a été saisi depuis la restauration sera perdu.')}</p>
      <label className="block">
        <span className="field-label">{t('Motif')} <span className="text-stylo">*</span></span>
        <input value={motif} onChange={(e) => setMotif(e.target.value)} className="field-input" placeholder={t('Ex. : Mauvaise sauvegarde choisie')} />
        {essai && motif.trim().length < 5 && <span className="mt-1 block text-[12.5px] font-medium text-stylo-700">{t('Motif obligatoire (5 caractères minimum).')}</span>}
      </label>
      <label className="mt-3 block">
        <span className="field-label">{t('Votre mot de passe')} <span className="text-stylo">*</span></span>
        <input type="password" autoComplete="current-password" value={mdp} onChange={(e) => setMdp(e.target.value)} className="field-input" />
        {essai && mdp.length < 6 && <span className="mt-1 block text-[12.5px] font-medium text-stylo-700">{t('Mot de passe obligatoire.')}</span>}
      </label>
    </Modal>
  );
}
