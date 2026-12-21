import { localeDates } from '../../lib/langue';
import { cn } from '@/lib/utils';
import { AlertCircle, ArrowLeft, ArrowRight, BookMarked, CalendarDays, ClipboardPen, Download, Eye, Hourglass, Lock, Star, Users2 } from 'lucide-react';
import { useAuth } from '@/auth';
import { useSequences, type LigneReleve } from '@/lib/notesServeur';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Avatar, Button, EmptyState, Gauge, Grade, Pill, SearchInput, Segmented } from '@/components/kit';
import { Bloc, Chiffre, Titre } from '@/components/espace';
import { appreciation, note } from '@/data/demo';
import { ecole } from '@/lib/api';
import { entete, html, imprimer } from '@/lib/imprimer';
import { AttenteServeur, useServeur } from '@/lib/serveur';
import { useEnseignant } from './EspaceEnseignant';
import { t } from '@/lib/langue';

/* Lot 9e-2 : l'espace enseignant lu sur le serveur (adresses « enseignant/… »). */

export interface MesClassesServeur {
  titulaire: { id: number; nom: string } | null;
  data: { id: number; nom: string; salle: string | null; effectif: number; principale: boolean; matieres: { id: number; nom: string; coefficient: number; heures: number }[] }[];
}
interface EleveServeur { id: number; inscription_id: number; nom: string; prenom: string; matricule: string; sexe: 'M' | 'F' }
interface CoursServeur { id: number; jour_semaine: number; jour: string; heure_debut: string; heure_fin: string; classe: { id: number; nom: string; salle: string | null }; matiere: { id: number; nom: string } }
type Etat = 'vide' | 'brouillon' | 'soumise' | 'validee' | 'rejetee' | 'verrouillee';
interface MatiereClasse {
  matiere: { id: number; nom: string; coefficient: number }; enseignant: { id: number; nom: string } | null; etat: Etat;
  notes_saisies: number; notes_envoyees: number; notes_attendues: number; soumis_le: string | null; moyenne: number | null; reussite: number | null;
}
interface ClassePrincipaleServeur {
  classe: { id: number; nom: string };
  sequence: { id: number; numero: number; libelle: string };
  sequences: { id: number; numero: number; libelle: string }[];
  matieres: MatiereClasse[];
  eleves: { inscription_id: number; nom: string; prenom: string; matricule: string; moyenne: number | null; moyenne_precedente: number | null; absence_minutes: number }[];
}

const ETATS: Record<Etat, { tone: 'neutre' | 'encre' | 'feutre' | 'valide' | 'stylo'; label: string }> = {
  vide: { tone: 'stylo', label: 'Pas commencée' },
  brouillon: { tone: 'encre', label: 'En saisie' },
  rejetee: { tone: 'stylo', label: 'Renvoyée pour correction' },
  soumise: { tone: 'feutre', label: 'Soumise, en attente' },
  validee: { tone: 'valide', label: 'Validée' },
  verrouillee: { tone: 'valide', label: 'Validée' },
};
const heuresFr = (h: number) => `${h.toLocaleString('fr-FR')} h`;
const dateCourte = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(localeDates(), { day: 'numeric', month: 'long' }) : '—');

/* ---------------- Mes classes ---------------- */
export function MesClassesPageServeur() {
  const lecture = useServeur<MesClassesServeur>(ecole('/enseignant/classes'), { sansEnveloppe: true });
  return (
    <AttenteServeur {...lecture}>
      {({ data }) => {
        const total = data.reduce((s, c) => s + c.matieres.reduce((tv, m) => tv + m.heures, 0), 0);
        return (
          <>
            <Titre titre={t('Mes classes')} texte={t('{length} classe{v2} · {v3} de cours par semaine', { length: data.length, v2: data.length > 1 ? 's' : '', v3: heuresFr(total) })} />
            {data.length === 0 ? <EmptyState icon={BookMarked} title={t('Aucune classe pour l’instant')} text="L’administration vous attribue vos matières dans « Enseignants »." /> : (
              <div className="grid gap-5 lg:grid-cols-2">
                {data.map((c) => (
                  <article key={c.id} className={cn('flex flex-col rounded-[22px] bg-white p-5 shadow-feuille sm:p-6', c.principale && 'ring-2 ring-feutre')}>
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                      <h2 className="font-display text-2xl font-extrabold tracking-[-0.02em]">{t(c.nom)}</h2>
                      <p className="flex items-center gap-1.5 text-[13px] text-encre-doux">
                        {c.effectif} {t('élève')}{c.effectif > 1 ? 's' : ''}
                        {c.principale && <><span aria-hidden>·</span><Star className="size-3.5 text-feutre-700" aria-hidden />{t('classe principale')}</>}
                      </p>
                    </div>
                    {c.matieres.length > 0 && (
                      <table className="mt-3 w-full text-left text-[14.5px]">
                        <caption className="sr-only">{t('Vos matières en')} {t(c.nom)}</caption>
                        <thead className="sr-only"><tr><th>{t('Matière')}</th><th>{t('Coefficient')}</th><th>{t('Heures par semaine')}</th></tr></thead>
                        <tbody className="divide-y divide-papier-ligne/70 border-y border-papier-ligne/70">
                          {c.matieres.map((m) => (
                            <tr key={m.id}>
                              <th scope="row" className="py-2.5 pr-3 font-semibold">{t(m.nom)}</th>
                              <td className="whitespace-nowrap py-2.5 pr-3 text-encre-doux">{t('coef.')} {m.coefficient.toLocaleString('fr-FR')}</td>
                              <td className="whitespace-nowrap py-2.5 text-right text-encre-doux chiffres">{heuresFr(m.heures)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                    <div className="mt-4 flex flex-wrap gap-2">
                      <Link to={`/enseignant/eleves?classe=${c.id}`} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-encre ring-1 ring-inset ring-papier-ligne hover:bg-papier"><Users2 className="size-4" aria-hidden />{t('Liste des élèves')}</Link>
                      {c.matieres.length > 0 && <Link to="/enseignant/notes" className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-encre ring-1 ring-inset ring-papier-ligne hover:bg-papier">{t('Mes notes')} <ArrowRight className="size-4" aria-hidden /></Link>}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </>
        );
      }}
    </AttenteServeur>
  );
}

/* ---------------- Liste des élèves ---------------- */
export function ListeElevesPageServeur() {
  const classes = useServeur<MesClassesServeur>(ecole('/enseignant/classes'), { sansEnveloppe: true });
  return <AttenteServeur {...classes}>{({ data }) => <ListeEleves classes={data} />}</AttenteServeur>;
}

function ListeEleves({ classes }: { classes: MesClassesServeur['data'] }) {
  const [params, setParams] = useSearchParams();
  const demandee = Number(params.get('classe'));
  const classe = classes.find((c) => c.id === demandee) ?? classes[0];
  const [q, setQ] = useState('');
  const lecture = useServeur<EleveServeur[]>(classe ? ecole(`/enseignant/classes/${classe.id}/eleves`) : null);
  return (
    <>
      <Link to="/enseignant/classes" className="mb-4 inline-flex min-h-10 items-center gap-1.5 pr-2 text-sm font-semibold text-brand-700 hover:underline"><ArrowLeft className="size-4" aria-hidden /> {t('Mes classes')}</Link>
      <Titre titre={t('Liste des élèves')} texte={t('Les élèves de vos classes, par ordre alphabétique.')} />
      {!classe ? <EmptyState icon={Users2} title={t('Aucune classe')} text="Vous n’avez pas encore de classe cette année." /> : (
        <>
          <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Segmented label={t('Classe')} value={String(classe.id)} onChange={(c) => setParams({ classe: c })} options={classes.map((c) => ({ value: String(c.id), label: c.nom }))} />
            <SearchInput value={q} onChange={setQ} placeholder={t('Nom ou matricule')} label={t('Rechercher un élève')} className="sm:ml-auto sm:w-72" />
          </div>
          <Bloc>
            <AttenteServeur {...lecture}>
              {(eleves) => {
                const liste = eleves.filter((e) => `${e.nom} ${e.prenom} ${e.matricule}`.toLowerCase().includes(q.toLowerCase()));
                return (
                  <>
                    <p className="mb-3 text-sm text-encre-doux">{liste.length} {t('élève')}{liste.length > 1 ? 's' : ''} · {t(classe.nom)}</p>
                    <ol className="divide-y divide-papier-ligne/70">
                      {liste.map((e, i) => (
                        <li key={e.id} className="flex items-center gap-3.5 py-3">
                          <span className="w-6 text-right text-xs font-semibold text-encre-pale chiffres">{i + 1}</span>
                          <div className="min-w-0 flex-1"><p className="truncate font-semibold">{t(e.nom)} {t(e.prenom)}</p><p className="font-mono text-xs text-encre-pale">{t(e.matricule)}</p></div>
                          <span className="hidden text-sm text-encre-doux sm:inline">{e.sexe === 'F' ? t('Fille') : t('Garçon')}</span>
                        </li>
                      ))}
                    </ol>
                  </>
                );
              }}
            </AttenteServeur>
          </Bloc>
        </>
      )}
    </>
  );
}

/* ---------------- Emploi du temps ---------------- */
const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const minutes = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));

export function EmploiDuTempsPageServeur() {
  const { titulaire } = useEnseignant();
  const lecture = useServeur<CoursServeur[]>(ecole('/enseignant/emploi-du-temps'));
  return (
    <AttenteServeur {...lecture}>
      {(cours) => {
        const heures = cours.reduce((s, c) => s + (minutes(c.heure_fin) - minutes(c.heure_debut)) / 60, 0);
        const jours = JOURS.map((j, i) => ({ jour: j, cours: cours.filter((c) => c.jour_semaine === i + 1) })).filter((j, i) => i < 5 || j.cours.length > 0);
        const imprimerSemaine = () =>
          imprimer('Mon emploi du temps', `${entete('Mon emploi du temps')}<p>${heuresFr(heures)} par semaine · ${cours.length} cours</p>
            <table><tr><th>Jour</th><th>Horaire</th><th>Classe</th><th>Matière</th><th>Salle</th></tr>
            ${cours.map((c) => `<tr><td>${c.jour}</td><td>${c.heure_debut.slice(0, 5)} – ${c.heure_fin.slice(0, 5)}</td><td>${html(c.classe.nom)}</td><td>${html(c.matiere.nom)}</td><td>${html(c.classe.salle ?? '')}</td></tr>`).join('')}</table>`);
        return (
          <>
            <Titre titre={t('Emploi du temps')} texte={t('{v1} de cours par semaine · {length} cours. Fait par le secrétariat ; toute modification apparaît ici aussitôt.', { v1: heuresFr(heures), length: cours.length })} action={<Button icon={Download} onClick={imprimerSemaine} disabled={!cours.length}>{t('Imprimer')}</Button>} />
            {cours.length === 0 && <p className="mb-5 flex items-start gap-2 rounded-xl bg-feutre-50 px-4 py-3 text-sm"><AlertCircle className="mt-0.5 size-4 shrink-0 text-feutre-700" aria-hidden />{t('Le secrétariat n’a pas encore placé vos cours dans les emplois du temps des classes.')}</p>}
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {jours.map((j) => (
                <Bloc key={j.jour} titre={j.jour.charAt(0).toUpperCase() + j.jour.slice(1)} icone={CalendarDays}>
                  {j.cours.length === 0 ? <p className="text-sm text-encre-pale">{t('Pas de cours.')}</p> : (
                    <ul className="flex flex-col gap-2">
                      {j.cours.map((c) => (
                        <li key={c.id} className={cn('flex items-center gap-3 rounded-xl px-3.5 py-2.5', c.classe.nom === titulaire ? 'bg-brand-700 text-white' : 'bg-papier')}>
                          <span className="font-display font-bold chiffres">{c.heure_debut.slice(0, 5)}</span>
                          <span className="min-w-0 flex-1"><span className="block font-semibold">{t(c.classe.nom)}</span><span className="block text-[13px] opacity-80">{t(c.matiere.nom)} {t('· jusqu’à')} {c.heure_fin.slice(0, 5)}</span></span>
                          {c.classe.salle && <span className="text-[13px] opacity-80">{t(c.classe.salle)}</span>}
                        </li>
                      ))}
                    </ul>
                  )}
                </Bloc>
              ))}
            </div>
          </>
        );
      }}
    </AttenteServeur>
  );
}

/* ---------------- Classe principale (consultation seulement) ---------------- */
function BandeauLecture() {
  return (
    <p className="mb-6 flex items-start gap-2.5 rounded-xl bg-brand-50 px-4 py-3 text-sm text-brand-900">
      <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
      {t('En tant que titulaire, vous consultez les résultats de toute la classe. Chaque enseignant reste seul responsable de ses notes : vous ne pouvez ni les modifier ni les valider.')}
    </p>
  );
}

/** Lit la classe principale pour la séquence choisie (par défaut : la dernière commencée). */
function AvecClassePrincipale({ titre, texte, children }: { titre: string; texte: string; children: (d: ClassePrincipaleServeur) => React.ReactNode }) {
  const [sequence, setSequence] = useState('');
  // Le serveur refuse (403) un enseignant qui n'est pas titulaire : son message s'affiche avec « Réessayer ».
  const lecture = useServeur<ClassePrincipaleServeur>(ecole(`/enseignant/classe-principale${sequence ? `?sequence_id=${sequence}` : ''}`), { sansEnveloppe: true });
  const nom = lecture.donnees?.classe.nom;
  return (
    <>
      <Titre kicker={nom ? `Ma classe principale · ${nom}` : 'Ma classe principale'} titre={t(titre)} texte={t(texte)} />
      {lecture.donnees && (
        <div className="mb-5">
          <Segmented label={t('Séquence')} value={String(lecture.donnees.sequence.id)} onChange={setSequence} options={lecture.donnees.sequences.map((s) => ({ value: String(s.id), label: `Séq. ${s.numero}` }))} />
        </div>
      )}
      <AttenteServeur {...lecture}>{children}</AttenteServeur>
    </>
  );
}

export function ResultatsClasseServeur() {
  const [filtre, setFiltre] = useState<'tous' | 'difficulte'>('tous');
  const [q, setQ] = useState('');
  return (
    <AvecClassePrincipale titre={t('Résultats de la classe')} texte={t('Moyennes générales provisoires de la séquence, calculées avec les notes déjà envoyées par les enseignants.')}>
      {(d) => {
        const notes = d.eleves.filter((e) => e.moyenne !== null);
        const tous = [...notes].sort((a, b) => (b.moyenne ?? 0) - (a.moyenne ?? 0));
        const moy = notes.length ? notes.reduce((s, e) => s + (e.moyenne ?? 0), 0) / notes.length : null;
        const sous10 = notes.filter((e) => (e.moyenne ?? 0) < 10).length;
        const liste = tous.filter((e) => (filtre === 'tous' || (e.moyenne ?? 0) < 10) && `${e.nom} ${e.prenom}`.toLowerCase().includes(q.toLowerCase()));
        return (
          <>
            <BandeauLecture />
            <div className="mb-6 grid gap-4 sm:grid-cols-3">
              <Bloc><p className="text-[13px] text-encre-doux">{t('Moyenne de la classe')}</p><p className="mt-1 font-display text-[32px] font-extrabold leading-none chiffres">{moy === null ? '—' : note(moy)}</p></Bloc>
              <Bloc><p className="text-[13px] text-encre-doux">{t('Élèves à 10 et plus')}</p><p className="mt-1 font-display text-[32px] font-extrabold leading-none text-valide chiffres">{notes.length - sous10}<span className="text-lg text-encre-pale">/{d.eleves.length}</span></p></Bloc>
              <Bloc><p className="text-[13px] text-encre-doux">{t('Élèves en difficulté')}</p><p className="mt-1 font-display text-[32px] font-extrabold leading-none text-stylo chiffres">{sous10}</p></Bloc>
            </div>
            {notes.length === 0 ? <EmptyState icon={Eye} title={t('Pas encore de notes')} text="Les moyennes apparaissent dès qu’un enseignant envoie ses notes de cette séquence." /> : (
              <>
                <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
                  <Segmented label={t('Filtrer')} value={filtre} onChange={setFiltre} options={[{ value: 'tous', label: 'Tous', count: tous.length }, { value: 'difficulte', label: 'Moyenne < 10', count: sous10 }]} />
                  <SearchInput value={q} onChange={setQ} placeholder={t('Nom de l’élève')} label={t('Rechercher un élève')} className="sm:ml-auto sm:w-72" />
                </div>
                <Bloc>
                  <ol className="divide-y divide-papier-ligne/70">
                    {liste.map((e) => {
                      const rang = 1 + tous.filter((x) => (x.moyenne ?? 0) > (e.moyenne ?? 0)).length;
                      const evol = e.moyenne_precedente === null ? null : (e.moyenne ?? 0) - e.moyenne_precedente;
                      return (
                        <li key={e.inscription_id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
                          <span className="w-8 text-center font-display font-bold chiffres">{rang}<sup className="text-[9px]">{rang === 1 ? t('er') : 'e'}</sup></span>
                          <Avatar name={`${e.nom} ${e.prenom}`} size="sm" />
                          <div className="min-w-0 flex-1"><p className="truncate font-semibold">{t(e.nom)} {t(e.prenom)}</p><p className="text-[13px] text-encre-doux">{appreciation(e.moyenne ?? 0)} · {heuresFr(Math.round(e.absence_minutes / 6) / 10)} {t('d’absence')}</p></div>
                          {evol !== null && <span className={cn('text-xs font-semibold chiffres', evol >= 0 ? 'text-valide' : 'text-stylo')} title={t('Évolution depuis la séquence précédente')}>{evol >= 0 ? '▲' : '▼'} {note(Math.abs(evol))}</span>}
                          <Grade value={e.moyenne ?? 0} />
                        </li>
                      );
                    })}
                  </ol>
                </Bloc>
              </>
            )}
          </>
        );
      }}
    </AvecClassePrincipale>
  );
}

export function MoyennesMatiereServeur() {
  return (
    <AvecClassePrincipale titre={t('Moyennes par matière')} texte={t('Toutes les matières de votre classe, avec les notes déjà envoyées.')}>
      {(d) => (
        <>
          <BandeauLecture />
          <Bloc>
            <ul className="flex flex-col divide-y divide-papier-ligne/70">
              {d.matieres.map((m) => (
                <li key={m.matiere.id} className="grid gap-x-6 gap-y-2 py-4 sm:grid-cols-[1.2fr_1fr_5rem] sm:items-center">
                  <div className="min-w-0">
                    <p className="font-semibold">{t(m.matiere.nom)} <span className="text-xs font-medium text-encre-pale">{t('coef.')} {Number(m.matiere.coefficient).toLocaleString('fr-FR')}</span></p>
                    <p className="truncate text-[13px] text-encre-doux">{m.enseignant?.nom ?? t('Enseignant non désigné')}</p>
                  </div>
                  {m.moyenne !== null ? (
                    <div>
                      <div className="h-2.5 overflow-hidden rounded-full bg-papier-2" aria-hidden><div className={cn('h-full rounded-full', m.moyenne < 10 ? 'bg-stylo' : 'bg-brand-600')} style={{ width: `${(m.moyenne / 20) * 100}%` }} /></div>
                      <p className="mt-1 text-xs text-encre-doux">{m.reussite} {t('% des élèves à 10 et plus')}</p>
                    </div>
                  ) : <p className="text-[13px] text-encre-pale">{t('Pas encore de notes')}</p>}
                  <div className="sm:text-right">{m.moyenne !== null ? <Grade value={m.moyenne} /> : <span className="text-encre-pale">—</span>}</div>
                </li>
              ))}
            </ul>
          </Bloc>
        </>
      )}
    </AvecClassePrincipale>
  );
}

const enRetard = (m: MatiereClasse) => m.etat === 'vide' || m.etat === 'brouillon' || m.etat === 'rejetee';
const progression = (m: MatiereClasse) => (m.notes_attendues ? (m.notes_saisies / m.notes_attendues) * 100 : 0);

export function SuiviSaisiesServeur() {
  return (
    <AvecClassePrincipale titre={t('Suivi des saisies')} texte={t('Où en est chaque matière pour la séquence choisie.')}>
      {(d) => {
        const retard = d.matieres.filter(enRetard);
        const groupes: { label: string; tone: 'valide' | 'feutre' | 'encre' | 'stylo'; n: number }[] = [
          { label: 'Validée', tone: 'valide', n: d.matieres.filter((m) => m.etat === 'validee' || m.etat === 'verrouillee').length },
          { label: 'Soumise, en attente', tone: 'feutre', n: d.matieres.filter((m) => m.etat === 'soumise').length },
          { label: 'En saisie', tone: 'encre', n: d.matieres.filter((m) => m.etat === 'brouillon' || m.etat === 'rejetee').length },
          { label: 'Pas commencée', tone: 'stylo', n: d.matieres.filter((m) => m.etat === 'vide').length },
        ];
        return (
          <>
            <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {groupes.map((g) => <div key={g.label} className="rounded-[20px] bg-white p-4 shadow-feuille"><Pill tone={g.tone}>{t(g.label)}</Pill><p className="mt-2 font-display text-[28px] font-extrabold leading-none">{g.n}</p></div>)}
            </div>
            {retard.length > 0 && (
              <Bloc titre={t('Matières pas encore soumises')} icone={AlertCircle} className="mb-6 ring-2 ring-stylo/20">
                <ul className="flex flex-col gap-2">
                  {retard.map((m) => (
                    <li key={m.matiere.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-papier px-4 py-3">
                      <Avatar name={m.enseignant?.nom ?? m.matiere.nom} size="sm" />
                      <span className="min-w-[12rem] flex-1"><span className="block font-semibold">{m.enseignant?.nom ?? t('Enseignant non désigné')}</span><span className="block text-[13px] text-encre-doux">{t(m.matiere.nom)}</span></span>
                      <span className="ml-auto flex items-center gap-3"><span className="whitespace-nowrap text-sm text-encre-doux chiffres">{m.notes_saisies}/{m.notes_attendues} {t('notes')}</span><Pill tone={ETATS[m.etat].tone}>{t(ETATS[m.etat].label)}</Pill></span>
                    </li>
                  ))}
                </ul>
              </Bloc>
            )}
            <Bloc titre={t('Toutes les matières')}>
              <ul className="divide-y divide-papier-ligne/70">
                {d.matieres.map((m) => (
                  <li key={m.matiere.id} className="grid gap-x-5 gap-y-2 py-3.5 sm:grid-cols-[1.3fr_1fr_auto] sm:items-center">
                    <div className="min-w-0"><p className="font-semibold">{t(m.matiere.nom)}</p><p className="truncate text-[13px] text-encre-doux">{m.enseignant?.nom ?? t('Enseignant non désigné')}</p></div>
                    <Gauge value={progression(m)} label={t('Saisie {nom}', { nom: m.matiere.nom })} />
                    <Pill tone={ETATS[m.etat].tone}>{t(ETATS[m.etat].label)}</Pill>
                  </li>
                ))}
              </ul>
            </Bloc>
          </>
        );
      }}
    </AvecClassePrincipale>
  );
}

export function EnAttenteValidationServeur() {
  return (
    <AvecClassePrincipale titre={t('En attente de validation')} texte={t('Les notes soumises par vos collègues, que l’administration doit encore valider.')}>
      {(d) => {
        const attente = d.matieres.filter((m) => m.etat === 'soumise');
        return (
          <>
            <BandeauLecture />
            {attente.length === 0 ? <Bloc><p className="py-4 text-encre-doux">{t('Aucune note en attente de validation.')}</p></Bloc> : (
              <ul className="grid gap-4 md:grid-cols-2">
                {attente.map((m) => (
                  <li key={m.matiere.id} className="rounded-[22px] bg-white p-5 shadow-feuille">
                    <div className="flex items-start justify-between gap-3">
                      <div><p className="font-display text-lg font-bold">{t(m.matiere.nom)}</p><p className="text-[13px] text-encre-doux">{m.enseignant?.nom ?? '—'} {t('· soumise le')} {dateCourte(m.soumis_le)}</p></div>
                      <Pill tone="feutre">{t('En attente')}</Pill>
                    </div>
                    <dl className="mt-4 grid grid-cols-3 divide-x divide-papier-ligne rounded-xl bg-papier py-3 text-center text-sm">
                      <div><dt className="text-xs text-encre-doux">{t('Moyenne')}</dt><dd className="mt-0.5">{m.moyenne !== null ? <Grade value={m.moyenne} size="sm" /> : '—'}</dd></div>
                      <div><dt className="text-xs text-encre-doux">{t('Réussite')}</dt><dd className="mt-0.5 font-bold">{m.reussite ?? '—'} %</dd></div>
                      <div><dt className="text-xs text-encre-doux">{t('Notes')}</dt><dd className="mt-0.5 font-bold chiffres">{m.notes_envoyees}/{m.notes_attendues}</dd></div>
                    </dl>
                    <p className="mt-3 flex items-center gap-1.5 text-[13px] text-encre-doux"><Eye className="size-3.5" aria-hidden />{t('Consultation seulement. La validation est faite par l’administration.')}</p>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-6 flex items-center gap-1.5 text-sm text-encre-doux"><Star className="size-4 text-feutre-700" aria-hidden />{t('Vous voyez ces informations parce que vous êtes titulaire de la')} {t(d.classe.nom)}.</p>
          </>
        );
      }}
    </AvecClassePrincipale>
  );
}

/* ---------------- Accueil (lot 9e-3) ---------------- */

export function AccueilEnseignantServeur() {
  const { session } = useAuth();
  const classes = useServeur<MesClassesServeur>(ecole('/enseignant/classes'), { sansEnveloppe: true });
  const cours = useServeur<CoursServeur[]>(ecole('/enseignant/emploi-du-temps'));
  const { choisie } = useSequences();
  const releves = useServeur<{ sequence: { numero: number; dates_saisie: { fin: string } | null }; data: LigneReleve[] }>(
    choisie ? ecole(`/mes-releves?sequence_id=${choisie}`) : null, { sansEnveloppe: true },
  );
  const lignes = releves.donnees?.data ?? [];
  const aFinir = lignes.filter((r) => r.etat === 'a_saisir' || r.etat === 'brouillon');
  const enAttente = lignes.filter((r) => r.etat === 'soumise');
  const corrections = lignes.filter((r) => r.etat === 'a_corriger');
  const jour = new Date().getDay();
  const aujourdhui = (cours.donnees ?? []).filter((c) => c.jour_semaine === jour).sort((a, b) => a.heure_debut.localeCompare(b.heure_debut));
  const fin = releves.donnees?.sequence.dates_saisie?.fin;
  // La date limite n'est utile que si la saisie n'est pas déjà fermée.
  const finSaisie = fin && fin >= new Date().toLocaleDateString('sv-SE') ? fin : null;
  const nomMatiere = (r: LigneReleve) => <b className="text-encre">{t(r.matiere.nom)}, {t(r.classe.nom)}</b>;
  const taches = [
    ...corrections.map((r) => ({ cle: `c${r.matiere.id}`, texte: <>{nomMatiere(r)} {t(': l’administration demande une correction.')}</>, action: 'Corriger', ton: 'bg-stylo' })),
    ...aFinir.map((r) => ({
      cle: `f${r.matiere.id}`,
      texte: r.notes_saisies ? <>{nomMatiere(r)} : {r.notes_saisies} {t('notes saisies sur')} {r.notes_attendues}.</> : <>{nomMatiere(r)} {t(': aucune note saisie.')}</>,
      action: r.notes_saisies ? 'Finir la saisie' : 'Saisir', ton: 'bg-brand-500',
    })),
  ];
  const nbEleves = (classes.donnees?.data ?? []).reduce((s, c) => s + c.effectif, 0);
  const ecoleNom = session?.fonction.split(' · ')[1] ?? '';

  return (
    <>
      <Titre
        kicker={new Date().toLocaleDateString(localeDates(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}
        titre={t('Bonjour, {v1}', { v1: session?.nom ?? '' })}
        texte={`${ecoleNom}${finSaisie ? ` · saisie de la séquence ${releves.donnees?.sequence.numero} jusqu’au ${dateCourte(finSaisie)}` : ''}`}
        action={<Link to="/enseignant/notes"><Button>{t('Mes notes')}</Button></Link>}
      />
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <Chiffre label={t('Mes classes')} valeur={classes.donnees ? String(classes.donnees.data.length) : '…'} icone={BookMarked} detail={`${nbEleves} élèves au total`} />
        <Chiffre label={t('Relevés à finir')} valeur={String(aFinir.length)} icone={ClipboardPen} ton={aFinir.length ? 'feutre' : 'valide'} detail="Séquence en cours" />
        <Chiffre label={t('En attente de validation')} valeur={String(enAttente.length)} icone={Hourglass} detail="Envoyés à l’administration" />
        <Chiffre label={t('Corrections demandées')} valeur={String(corrections.length)} icone={AlertCircle} ton={corrections.length ? 'stylo' : 'valide'} detail={corrections.length ? 'À traiter' : 'Aucune'} />
      </div>
      {releves.erreur && <p className="mt-4 text-sm text-stylo">{t(releves.erreur)}</p>}
      <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Bloc titre={t('À faire')}>
          {taches.length === 0 ? <p className="text-sm text-encre-doux">{t('Tout est à jour.')}</p> : (
            <ul className="divide-y divide-papier-ligne/70">
              {taches.map((tv) => (
                <li key={tv.cle} className="flex items-center gap-4 py-3.5">
                  <span className={cn('size-2.5 shrink-0 rounded-full', tv.ton)} aria-hidden />
                  <p className="flex-1 text-[15px] text-encre-doux">{tv.texte}</p>
                  <Link to="/enseignant/notes" className="shrink-0 text-sm font-semibold text-brand-700 hover:underline">{t(tv.action)}</Link>
                </li>
              ))}
            </ul>
          )}
        </Bloc>
        <Bloc titre={t('Aujourd’hui')} icone={CalendarDays} action={<Link to="/enseignant/emploi-du-temps" className="text-sm font-semibold text-brand-700 hover:underline">{t('Semaine')}</Link>}>
          <AttenteServeur {...cours}>{() => (
            <ul className="flex flex-col gap-2">
              {aujourdhui.length === 0 && <li className="text-sm text-encre-doux">{t('Pas de cours aujourd’hui.')}</li>}
              {aujourdhui.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl bg-papier px-4 py-3">
                  <span className="whitespace-nowrap font-display font-bold text-brand-700 chiffres">{t(c.heure_debut)} – {t(c.heure_fin)}</span>
                  <span className="font-medium">{t(c.classe.nom)}</span>
                  <span className="text-[13px] text-encre-doux">{t(c.matiere.nom)}</span>
                  {c.classe.salle && <span className="ml-auto text-[13px] text-encre-doux">{t(c.classe.salle)}</span>}
                </li>
              ))}
            </ul>
          )}</AttenteServeur>
        </Bloc>
      </div>
    </>
  );
}
