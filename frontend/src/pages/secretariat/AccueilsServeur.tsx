import { localeDates } from '../../lib/langue';
import { ArrowRight, Banknote, BookMarked, CalendarCheck2, CircleAlert, GraduationCap, Receipt, TrendingUp, UserCog, UserPlus, Users2, Vault, Wallet } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useAuth } from '@/auth';
import { Bloc, Chiffre, Titre } from '@/components/espace';
import { Avatar } from '@/components/kit';
import { ecole as adresseEcole } from '@/lib/api';
import { useJournalServeur } from '@/lib/journalServeur';
import { AttenteServeur, useServeur } from '@/lib/serveur';
import { chemin, dateFr, dateHeureFr, montant, nombre, useDroit } from './commun';
import { t } from '@/lib/langue';

/* Lot 9e-3 : accueils direction et secrétariat en mode serveur (GET {ecole}/tableau-de-bord).
 * Une partie absente (null) = la personne n'a pas le droit qui va avec. */
export interface TableauDeBord {
  eleves: { total: number; nouveaux: number; anciens: number; redoublants: number; classes: number; par_classe: { id: number; nom: string; effectif: number }[] };
  personnel: { enseignants: number; permanents: number; vacataires: number; secretaires: number; secretaires_actives: number } | null;
  finances: {
    attendu: number; paye: number; reste: number; recouvrement: number; impayes: number; encaisse_jour: number; encaisse_mois: number;
    depenses_mois: number; cloture_jour: boolean; recettes_7j: { date: string; montant: number }[];
  } | null;
  annee: { libelle: string; sequences: { numero: number; debut: string; fin: string }[]; sequence_en_cours: number | null; saisie: number } | null;
  a_decider: { notes: number; classes_a_publier: string[]; remboursements: number; ecarts: number } | null;
  a_faire: { absences_jour: { absence: number; retard: number } | null; absences_non_justifiees: number | null; remboursements_a_executer: number | null };
  activite: { nom: string; operations_jour: number; resume: string; dernieres: { heure: string; description: string }[] }[] | null;
}

const jourLong = () => new Date().toLocaleDateString(localeDates(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`;
const nomEcole = (fonction?: string) => fonction?.split(' · ')[1] ?? '';
const aujourdhuiIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function useTableauDeBord() {
  return useServeur<TableauDeBord>(adresseEcole('/tableau-de-bord'));
}

function Recettes7Jours({ recettes }: { recettes: { date: string; montant: number }[] }) {
  const donnees = recettes.map((r) => ({ jour: new Date(`${r.date}T12:00:00`).toLocaleDateString(localeDates(), { weekday: 'short' }).replace('.', ''), recettes: r.montant }));
  return (
    <div className="h-60">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={donnees} margin={{ left: -8, right: 4, top: 6 }}>
          <CartesianGrid vertical={false} stroke="#E4E7F1" />
          <XAxis dataKey="jour" tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: '#6B7190' }} />
          <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: '#6B7190' }} tickFormatter={(v) => (v >= 1000 ? `${v / 1000} k` : v)} />
          <Tooltip formatter={(v) => montant(Number(v))} cursor={{ fill: '#EEF1FB' }} />
          <Bar dataKey="recettes" name="Recettes" fill="#1C32A5" radius={[6, 6, 0, 0]} maxBarSize={38} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function ListeAFaire({ items, vide }: { items: { texte: string; to: string }[]; vide: string }) {
  if (items.length === 0) return <p className="text-sm text-encre-doux">{t(vide)}</p>;
  return (
    <ul className="space-y-2">
      {items.map((tv) => (
        <li key={tv.to + tv.texte}>
          <Link to={tv.to} className="flex min-h-12 items-center gap-3 rounded-xl bg-papier px-4 py-2.5 text-[14.5px] font-medium transition-colors hover:bg-brand-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
            <span className="size-2 shrink-0 rounded-full bg-feutre" aria-hidden />
            <span className="flex-1">{t(tv.texte)}</span>
            <ArrowRight className="size-4 text-encre-pale" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}

/* =========================================================
 * Direction
 * ======================================================= */
export function TableauDeBordServeur() {
  const { session } = useAuth();
  const lecture = useTableauDeBord();
  return (
    <>
      <Titre kicker={jourLong()} titre={t('Bonjour, {v1}', { v1: session?.nom.split(' ')[0] ?? '' })} texte={t('Direction du {v1}. Voici ce qui attend votre décision et l’état de l’établissement.', { v1: nomEcole(session?.fonction) })} />
      <AttenteServeur {...lecture}>{(tv) => <Direction tv={tv} />}</AttenteServeur>
    </>
  );
}

/** École neuve, sans année : la seule chose à faire d'abord. */
function PremiereEtape() {
  return (
    <section className="seyes mb-6 flex flex-col gap-4 rounded-[22px] bg-brand-950 p-5 text-white sm:flex-row sm:items-center">
      <span className="min-w-0 flex-1">
        <span className="block font-display text-[22px] font-extrabold">{t('Première étape : créez votre année scolaire')}</span>
        <span className="mt-1 block text-sm text-brand-200">{t('Ensuite, vous pourrez ajouter les classes et inscrire les élèves.')}</span>
      </span>
      <Link to="/direction/annees-scolaires" className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-xl bg-feutre px-4 text-sm font-bold text-encre focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white">{t('Créer l’année')} <ArrowRight className="size-4" aria-hidden /></Link>
    </section>
  );
}

function Direction({ tv }: { tv: TableauDeBord }) {
  const d = tv.a_decider;
  const aDecider = [
    d && d.notes > 0 && { titre: `${pluriel(d.notes, 'relevé')} de notes à valider`, texte: 'Soumis par les enseignants', bouton: 'Valider', to: '/direction/notes' },
    d && d.classes_a_publier.length > 0 && { titre: `${pluriel(d.classes_a_publier.length, 'classe')} à publier`, texte: `Bulletins préparés · ${d.classes_a_publier.join(', ')}`, bouton: 'Publier', to: '/direction/resultats' },
    d && d.remboursements > 0 && { titre: `${pluriel(d.remboursements, 'remboursement')} à décider`, texte: 'Demandés par le secrétariat', bouton: 'Décider', to: '/direction/caisse' },
    d && d.ecarts > 0 && { titre: `${pluriel(d.ecarts, 'écart')} de caisse`, texte: 'Clôtures à contrôler', bouton: 'Voir', to: '/direction/caisse' },
  ].filter(Boolean) as { titre: string; texte: string; bouton: string; to: string }[];
  const f = tv.finances;
  const p = tv.personnel;
  const jour = aujourdhuiIso();

  return (
    <>
      {tv.annee === null ? <PremiereEtape /> : (
        <section className="seyes mb-6 rounded-[22px] bg-brand-950 p-5 text-white">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-center">
            <div className="shrink-0 xl:w-44">
              <p className="font-display text-[22px] font-extrabold">{t('À décider')}</p>
              <p className="text-[13px] text-brand-300">{aDecider.length ? t('{v1} en attente', { v1: pluriel(aDecider.length, 'sujet') }) : t('Rien en attente')}</p>
            </div>
            {aDecider.length === 0 ? (
              <p className="text-sm text-brand-200">{t('Toutes les notes, bulletins, remboursements et écarts ont été traités.')}</p>
            ) : (
              <div className="grid min-w-0 flex-1 grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-4">
                {aDecider.map((a) => (
                  <Link key={a.to + a.titre} to={a.to} className="group flex items-center gap-3 rounded-2xl bg-white/[0.08] p-3.5 ring-1 ring-inset ring-white/15 transition-colors hover:bg-white/[0.12] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white">
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-bold">{t(a.titre)}</span>
                      <span className="block truncate text-[12.5px] text-brand-200">{t(a.texte)}</span>
                    </span>
                    <span className="shrink-0 rounded-lg bg-feutre px-3 py-1.5 text-[13px] font-bold text-encre">{t(a.bouton)}</span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Chiffre label={t('Élèves')} valeur={nombre(tv.eleves.total)} icone={GraduationCap} detail={`${tv.eleves.nouveaux} nouveaux · ${tv.eleves.anciens} anciens · ${tv.eleves.redoublants} redoublants`} />
        {p && <Chiffre label={t('Enseignants')} valeur={String(p.enseignants)} icone={Users2} detail={`${p.permanents} permanents · ${p.vacataires} vacataires`} />}
        {p && <Chiffre label={t('Secrétaires')} valeur={String(p.secretaires)} icone={UserCog} detail={`${p.secretaires_actives} active(s) · ${p.secretaires - p.secretaires_actives} désactivée(s)`} />}
        <Chiffre label={t('Classes')} valeur={String(tv.eleves.classes)} icone={BookMarked} detail={`Effectif moyen : ${tv.eleves.classes ? Math.round(tv.eleves.total / tv.eleves.classes) : 0}`} />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[1.4fr_1fr]">
        {f && (
          <Bloc titre={t('Finances de l’année')}>
            <div className="grid grid-cols-3 gap-4">
              {[['Encaissé', nombre(f.paye), 'text-valide'], ['Reste à percevoir', nombre(f.reste), 'text-stylo'], ['Recouvrement', `${f.recouvrement} %`, 'text-orange']].map(([l, v, c]) => (
                <div key={l} className="min-w-0"><p className="text-[13px] text-encre-doux">{t(l)}</p><p className={`mt-1 truncate font-display text-[24px] font-extrabold chiffres ${c}`}>{t(v)}</p></div>
              ))}
            </div>
            <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-papier-2"><div className="h-full rounded-full bg-brand-700" style={{ width: `${Math.min(100, f.recouvrement)}%` }} /></div>
            <p className="mt-2 text-[13px] text-encre-doux">{t('En FCFA · aujourd’hui :')} {nombre(f.encaisse_jour)} {t('encaissés · caisse')} {f.cloture_jour ? t('clôturée') : t('non clôturée')}</p>
            <Link to="/direction/caisse" className="mt-3 inline-block text-sm font-semibold text-brand-700 hover:underline">{t('Superviser la caisse →')}</Link>
          </Bloc>
        )}
        <Bloc titre={t('Année scolaire active')}>
          {tv.annee === null ? <p className="text-sm text-encre-doux">{t('Aucune année scolaire active.')}</p> : (
            <>
              <p className="font-display text-[24px] font-extrabold">{t(tv.annee.libelle)}</p>
              {(() => {
                const s = tv.annee.sequences.find((q) => q.numero === tv.annee?.sequence_en_cours);
                return s && <p className="text-[13px] text-encre-doux">{t('Séquence')} {s.numero} {t('en cours · du')} {dateFr(s.debut)} {t('au')} {dateFr(s.fin)}</p>;
              })()}
              <div className="mt-3 flex gap-1.5">
                {tv.annee.sequences.map((q) => (
                  <span key={q.numero} className={`grid h-8 flex-1 place-items-center rounded-lg text-xs font-bold ${q.fin < jour ? 'bg-brand-700 text-white' : q.numero === tv.annee?.sequence_en_cours ? 'bg-brand-50 text-brand-900 ring-1 ring-inset ring-brand-300' : 'bg-papier-2 text-encre-pale'}`}>{t('S')}{q.numero}</span>
                ))}
              </div>
              <p className="mt-3 text-[13px] text-encre-doux">{t('Relevés de la séquence')} {tv.annee.sequence_en_cours} {t('soumis ou validés :')} {tv.annee.saisie} %</p>
            </>
          )}
        </Bloc>
      </div>

      {tv.activite && (
        <Bloc titre={t('Activité du jour')} className="mt-6" action={<Link to="/direction/historique" className="text-sm font-semibold text-brand-700 hover:underline">{t('Historique')}</Link>}>
          {tv.activite.length === 0 ? <p className="text-sm text-encre-doux">{t('Aucune opération aujourd’hui.')}</p> : (
            <ul className="divide-y divide-papier-ligne/70">
              {tv.activite.map((a) => (
                <li key={a.nom} className="flex items-start gap-3 py-3">
                  <Avatar name={a.nom} />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{t(a.nom)}</p>
                    <p className="truncate text-[13px] text-encre-doux">{t(a.resume)}</p>
                    {a.dernieres[0] && <p className="truncate text-[12.5px] text-encre-pale"><span className="chiffres">{t(a.dernieres[0].heure)}</span> · {t(a.dernieres[0].description)}</p>}
                  </div>
                  <span className="shrink-0 text-[13px] text-valide">{pluriel(a.operations_jour, 'opération')}</span>
                </li>
              ))}
            </ul>
          )}
        </Bloc>
      )}

      <Bloc titre={t('Effectifs par classe')} className="mt-6" action={<Link to="/direction/classes" className="flex items-center gap-1 text-sm font-semibold text-brand-700 hover:underline">{t('Classes')} <ArrowRight className="size-4" aria-hidden /></Link>}>
        {tv.eleves.par_classe.length === 0 ? <p className="text-sm text-encre-doux">{t('Aucune classe cette année.')}</p> : (
          <div className="h-56">
            <ResponsiveContainer>
              <BarChart data={tv.eleves.par_classe.map((c) => ({ classe: c.nom, Élèves: c.effectif }))} margin={{ left: -18, right: 4, top: 6 }}>
                <CartesianGrid vertical={false} stroke="#E4E7F1" />
                <XAxis dataKey="classe" tickLine={false} axisLine={false} tick={{ fontSize: 12 }} />
                <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fontSize: 12 }} />
                <Tooltip cursor={{ fill: '#EEF1FB' }} />
                <Bar dataKey="Élèves" fill="#1C32A5" radius={[6, 6, 0, 0]} maxBarSize={44} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </Bloc>
    </>
  );
}

/* =========================================================
 * Secrétariat
 * ======================================================= */
export function AccueilSecretariatServeur() {
  const { session } = useAuth();
  const lecture = useTableauDeBord();
  const heure = new Date().getHours();
  return (
    <>
      <Titre kicker={jourLong()} titre={`${heure < 13 ? 'Bonjour' : 'Bonsoir'}, ${session?.nom.split(' ')[0] ?? ''}`} texte={t('Secrétariat du {v1}. Voici l’essentiel de la journée.', { v1: nomEcole(session?.fonction) })} />
      <AttenteServeur {...lecture}>{(tv) => <Secretariat tv={tv} />}</AttenteServeur>
    </>
  );
}

function Secretariat({ tv }: { tv: TableauDeBord }) {
  const peut = useDroit();
  const journal = useJournalServeur(adresseEcole('/mon-journal'), true);
  const f = tv.finances;
  const af = tv.a_faire;
  const absJour = af.absences_jour;

  const aFaire = [
    af.absences_non_justifiees ? { texte: `${pluriel(af.absences_non_justifiees, 'absence')} ou retard(s) à justifier`, to: chemin('/absences') } : null,
    af.remboursements_a_executer ? { texte: `${pluriel(af.remboursements_a_executer, 'remboursement')} approuvé(s) à exécuter`, to: chemin('/remboursements') } : null,
    peut('clotures') && f && !f.cloture_jour ? { texte: 'La caisse du jour n’est pas encore clôturée', to: chemin('/cloture') } : null,
    f && f.impayes > 0 ? { texte: `${f.impayes} élève(s) ont un reste à payer`, to: chemin('/caisse?onglet=impayes') } : null,
  ].filter((x): x is { texte: string; to: string } => x !== null);

  const raccourcis = [
    peut('caisse') && { label: 'Encaisser un paiement', to: chemin('/caisse?encaisser=1'), icon: Banknote },
    peut('inscriptions') && { label: 'Inscrire un élève', to: chemin('/inscriptions'), icon: UserPlus },
    peut('absences') && { label: 'Signaler une absence', to: chemin('/absences?nouvelle=1'), icon: CalendarCheck2 },
    peut('depenses') && { label: 'Enregistrer une dépense', to: chemin('/depenses?nouvelle=1'), icon: Receipt },
  ].filter(Boolean) as { label: string; to: string; icon: typeof Banknote }[];

  return (
    <>
      {raccourcis.length > 0 && (
        <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          {raccourcis.map((r) => (
            <Link key={r.to} to={r.to} className="group flex min-h-16 items-center gap-3 rounded-2xl bg-brand-700 px-4 py-3 text-white shadow-encre transition-colors hover:bg-brand-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2">
              <r.icon className="size-5 shrink-0" aria-hidden />
              <span className="flex-1 text-[14px] font-semibold leading-snug">{t(r.label)}</span>
              <ArrowRight className="hidden size-4 transition-transform group-hover:translate-x-0.5 sm:block" aria-hidden />
            </Link>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Chiffre label={t('Élèves inscrits')} valeur={nombre(tv.eleves.total)} icone={GraduationCap} detail={`${tv.eleves.nouveaux} nouveaux · ${tv.eleves.anciens} anciens · ${tv.eleves.redoublants} redoublants`} />
        <Chiffre label={t('Classes')} valeur={String(tv.eleves.classes)} icone={BookMarked} detail={tv.annee ? `Année ${tv.annee.libelle}` : undefined} />
        {absJour && <Chiffre label={t('Absences du jour')} valeur={String(absJour.absence)} icone={CalendarCheck2} ton={absJour.absence ? 'feutre' : 'encre'} detail={`${absJour.retard} retard(s)`} />}
        {f && (
          <>
            <Chiffre label={t('Encaissé aujourd’hui')} valeur={nombre(f.encaisse_jour)} unite="FCFA" icone={Wallet} ton="valide" />
            <Chiffre label={t('Encaissé ce mois')} valeur={nombre(f.encaisse_mois)} unite="FCFA" icone={TrendingUp} />
            <Chiffre label={t('Dépenses du mois')} valeur={nombre(f.depenses_mois)} unite="FCFA" icone={Receipt} ton="feutre" />
            <Chiffre label={t('Reste à percevoir')} valeur={nombre(f.reste)} unite="FCFA" icone={CircleAlert} ton="stylo" detail={`${f.impayes} élève(s) concerné(s)`} />
          </>
        )}
      </div>

      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[1.3fr_1fr]">
        {f ? (
          <Bloc titre={t('Recettes des 7 derniers jours')} icone={TrendingUp}><Recettes7Jours recettes={f.recettes_7j} /></Bloc>
        ) : (
          <Bloc titre={t('Effectifs par classe')} icone={GraduationCap}>
            <ul className="divide-y divide-papier-ligne/70">
              {tv.eleves.par_classe.map((c) => <li key={c.id} className="flex justify-between py-2.5 text-sm"><span>{t(c.nom)}</span><b className="chiffres">{c.effectif}</b></li>)}
            </ul>
          </Bloc>
        )}
        <Bloc titre={t('À faire')} icone={CircleAlert}>
          <ListeAFaire items={aFaire} vide="Rien en attente. Bon travail !" />
          {peut('clotures') && f?.cloture_jour && <p className="mt-4 flex items-center gap-2 text-[13px] font-medium text-valide"><Vault className="size-4" aria-hidden /> {t('Caisse du jour clôturée.')}</p>}
        </Bloc>
      </div>

      <Bloc titre={t('Mes dernières opérations')} className="mt-6" action={<Link to={chemin('/activite')} className="text-sm font-semibold text-brand-700 hover:underline">{t('Tout voir')}</Link>}>
        {journal.erreur ? <p className="text-sm text-stylo">{t(journal.erreur)}</p> : journal.lignes.length === 0 ? (
          <p className="text-sm text-encre-doux">{journal.chargement ? t('Chargement…') : t('Vous n’avez encore rien enregistré.')}</p>
        ) : (
          <ul className="divide-y divide-papier-ligne/70">
            {journal.lignes.slice(0, 6).map((j) => (
              <li key={j.id} className="flex items-start gap-3 py-3">
                <Avatar name={j.auteur} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="text-[14.5px]"><b>{j.action.replace(/_/g, ' ')}</b> · {t(j.module)}</p>
                  <p className="truncate text-[13px] text-encre-doux">{t(j.description)}</p>
                </div>
                <span className="shrink-0 text-xs text-encre-pale">{dateHeureFr(j.quand)}</span>
              </li>
            ))}
          </ul>
        )}
      </Bloc>
    </>
  );
}
