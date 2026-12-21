import { FileText, Megaphone, Printer, Send, Undo2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Bloc, Titre } from '@/components/espace';
import { Avatar, Button, EmptyState, Pill, useToast } from '@/components/kit';
import { api, ecole, ErreurApi } from '@/lib/api';
import { entete, html, imprimer } from '@/lib/imprimer';
import { AttenteServeur, useServeur } from '@/lib/serveur';
import { Champ, dateFr, dateHeureFr, Liste, ModalMotif, montant, Note, Saisie, Zone } from './commun';
import { t } from '@/lib/langue';

/* Lot 9e-4 : documents et annonces en mode serveur. Le serveur donne le numéro
 * (CS-2026-0001) et les données ; l'écran met en page et ouvre l'impression. */

const message = (x: unknown, defaut: string) => (x instanceof ErreurApi ? x.premier : defaut);
interface Classe { id: number; nom: string }

/* ---------------- Documents ---------------- */
const TYPES = [
  { code: 'certificat_scolarite', libelle: 'Certificat de scolarité' },
  { code: 'attestation_inscription', libelle: 'Attestation d’inscription' },
  { code: 'attestation_paiement', libelle: 'Attestation de paiement' },
  { code: 'liste_classe', libelle: 'Liste de classe' },
] as const;
type CodeDoc = (typeof TYPES)[number]['code'];

interface Historique { documents: { id: number; numero: string; type: string; cible: string; date: string; auteur: string }[]; classes: Classe[] }
interface EleveTrouve { inscription_id: number; nom: string; prenom: string; matricule: string; classe: string | null }
interface FicheEleve { matricule: string; nom: string; prenom: string; sexe: string; date_naissance: string | null; lieu_naissance: string | null; classe: string | null; inscrit_le: string | null }
interface DocumentServeur {
  numero: string; type: string; date: string; annee: string; ecole: { nom: string; ville: string | null };
  eleve?: FicheEleve; classe?: string;
  eleves?: { matricule: string; nom: string; prenom: string; sexe: string; date_naissance: string | null; statut: string }[];
  situation?: { total: number; paye: number; reste: number } | null;
  paiements?: { recu: string; date: string; mode: string; montant: number }[];
}

function corps(d: DocumentServeur): string {
  const tete = entete(d.type === 'Liste de classe' ? `Liste de la classe de ${d.classe}` : d.type, d.numero, { ...d.ecole, annee: d.annee });
  const fin = `<p>En foi de quoi, la présente est délivrée pour servir et valoir ce que de droit.</p><p class="droite">Fait à ${html(d.ecole.ville ?? '')}, le ${dateFr(d.date)}</p><div class="signature"><div></div><div>Le Principal<div class="ligne"></div></div></div>`;
  if (d.eleves) {
    const l = d.eleves;
    return `${tete}<table><tr><th>N°</th><th>Matricule</th><th>Nom et prénom</th><th>Sexe</th><th>Né(e) le</th><th>Statut</th></tr>${l.map((x, i) => `<tr><td>${i + 1}</td><td>${html(x.matricule)}</td><td>${html(`${x.nom} ${x.prenom}`)}</td><td>${html(x.sexe)}</td><td>${x.date_naissance ? dateFr(x.date_naissance) : ''}</td><td>${html(x.statut ?? '')}</td></tr>`).join('')}</table><p class="gras">Effectif : ${l.length} (${l.filter((x) => x.sexe === 'F').length} filles, ${l.filter((x) => x.sexe === 'M').length} garçons)</p>`;
  }
  const x = d.eleve!;
  const ne = `${x.date_naissance ? `né(e) le ${dateFr(x.date_naissance)}` : ''}${x.lieu_naissance ? ` à ${html(x.lieu_naissance)}` : ''}`;
  const id = `l’élève <b>${html(`${x.nom} ${x.prenom}`)}</b>, matricule <b>${html(x.matricule)}</b>${ne ? `, ${ne}` : ''}`;
  if (d.type === 'Certificat de scolarité') return `${tete}<p>Je soussigné, Principal du ${html(d.ecole.nom)}, certifie que ${id}, est régulièrement inscrit(e) dans notre établissement en classe de <b>${html(x.classe ?? '')}</b> pour l’année scolaire ${html(d.annee)}.</p>${fin}`;
  if (d.type === 'Attestation d’inscription') return `${tete}<p>Le secrétariat du ${html(d.ecole.nom)} atteste que ${id}, a été inscrit(e)${x.inscrit_le ? ` le ${dateFr(x.inscrit_le)}` : ''} en classe de <b>${html(x.classe ?? '')}</b> pour l’année scolaire ${html(d.annee)}.</p>${fin}`;
  const s = d.situation;
  return `${tete}<p>Le secrétariat atteste que les sommes suivantes ont été versées pour ${id}, classe de ${html(x.classe ?? '')} :</p><table><tr><th>Reçu</th><th>Date</th><th>Mode</th><th class="droite-t">Montant</th></tr>${(d.paiements ?? []).map((p) => `<tr><td>${html(p.recu)}</td><td>${dateFr(p.date)}</td><td>${html(p.mode)}</td><td class="droite-t">${html(montant(p.montant))}</td></tr>`).join('')}</table>${s ? `<div class="encadre">Total versé : <b>${html(montant(s.paye))}</b> sur ${html(montant(s.total))} · Reste : <b>${html(montant(s.reste))}</b></div>` : ''}${fin}`;
}

/** Recherche d'un élève inscrit cette année (nom, prénom ou matricule). */
function ChoisirEleveServeur({ choisi, onChange }: { choisi: EleveTrouve | null; onChange: (e: EleveTrouve | null) => void }) {
  const [texte, setTexte] = useState('');
  const [trouves, setTrouves] = useState<EleveTrouve[]>([]);
  const [erreur, setErreur] = useState('');
  useEffect(() => {
    let annule = false;
    const minuteur = setTimeout(async () => {
      try {
        const r = await api<{ data: EleveTrouve[] }>(ecole(`/documents/eleves?recherche=${encodeURIComponent(texte.trim())}`));
        if (!annule) { setTrouves(r.data); setErreur(''); }
      } catch (e) {
        if (!annule) setErreur(message(e, 'La recherche n’a pas abouti.'));
      }
    }, 250);
    return () => { annule = true; clearTimeout(minuteur); };
  }, [texte]);
  if (choisi) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-xl bg-papier px-4 py-3">
        <span className="min-w-0"><span className="block truncate font-semibold">{t(choisi.nom)} {t(choisi.prenom)}</span><span className="block text-[13px] text-encre-doux">{t(choisi.matricule)} · {choisi.classe}</span></span>
        <Button size="sm" variant="secondary" onClick={() => onChange(null)}>{t('Changer')}</Button>
      </div>
    );
  }
  return (
    <div>
      <Champ label={t('Élève')} erreur={erreur}><Saisie value={texte} onChange={(e) => setTexte(e.target.value)} placeholder={t('Nom, prénom ou matricule')} /></Champ>
      <ul className="mt-2 max-h-64 divide-y divide-papier-ligne/70 overflow-y-auto">
        {trouves.map((e) => (
          <li key={e.inscription_id}>
            <button type="button" onClick={() => onChange(e)} className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 px-2 text-left hover:bg-papier">
              <span className="truncate font-semibold">{t(e.nom)} {t(e.prenom)}</span><span className="shrink-0 text-[13px] text-encre-doux">{e.classe}</span>
            </button>
          </li>
        ))}
        {trouves.length === 0 && !erreur && <li className="px-2 py-3 text-sm text-encre-doux">{t('Aucun élève trouvé.')}</li>}
      </ul>
    </div>
  );
}

export function DocumentsServeur() {
  const lecture = useServeur<Historique>(ecole('/documents'));
  return (
    <>
      <Titre titre={t('Documents administratifs')} texte={t('Certificats, attestations et listes imprimables. Chaque document reçoit un numéro unique et reste dans l’historique.')} />
      <AttenteServeur {...lecture}>{(h) => <VueDocuments historique={h} recharger={lecture.recharger} />}</AttenteServeur>
    </>
  );
}

function VueDocuments({ historique, recharger }: { historique: Historique; recharger: () => void }) {
  const toast = useToast();
  const [type, setType] = useState<CodeDoc>('certificat_scolarite');
  const [eleve, setEleve] = useState<EleveTrouve | null>(null);
  const [classeId, setClasseId] = useState(String(historique.classes[0]?.id ?? ''));
  const [envoi, setEnvoi] = useState(false);
  const pourClasse = type === 'liste_classe';
  const pret = pourClasse ? classeId !== '' : eleve !== null;

  const generer = async () => {
    if (!pret || envoi) return;
    setEnvoi(true);
    try {
      const corpsRequete = pourClasse ? { type, classe_id: Number(classeId) } : { type, inscription_id: eleve!.inscription_id };
      const r = await api<{ data: DocumentServeur }>(ecole('/documents'), 'POST', corpsRequete);
      imprimer(`${r.data.type} ${r.data.numero}`, corps(r.data), r.data.ecole.nom);
      toast(t('{type} n° {numero} prêt à imprimer.', { type: r.data.type, numero: r.data.numero }));
      recharger();
    } catch (e) {
      toast(message(e, 'Le document n’a pas pu être préparé.'));
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_1.3fr]">
      <Bloc titre={t('Nouveau document')} icone={FileText}>
        <div className="grid gap-2">
          {TYPES.map((d) => (
            <button key={d.code} type="button" aria-pressed={d.code === type} onClick={() => setType(d.code)} className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-xl px-4 text-left text-[14.5px] font-semibold ring-1 ring-inset ${d.code === type ? 'bg-brand-50 text-brand-900 ring-brand-300' : 'ring-papier-ligne hover:bg-papier'}`}>
              <FileText className="size-4 text-brand-700" aria-hidden />{t(d.libelle)}
            </button>
          ))}
        </div>
        <div className="mt-5">
          {pourClasse
            ? <Champ label={t('Classe')}><Liste value={classeId} onChange={(x) => setClasseId(x.target.value)} options={historique.classes.map((c) => ({ value: String(c.id), label: c.nom }))} /></Champ>
            : <ChoisirEleveServeur choisi={eleve} onChange={setEleve} />}
        </div>
        <Button className="mt-5 w-full" icon={Printer} disabled={!pret || envoi} onClick={generer}>{t('Générer et imprimer')}</Button>
        <p className="mt-3 text-[13px] text-encre-doux">{t('Dans la fenêtre d’impression, choisissez « Enregistrer en PDF » pour obtenir un fichier.')}</p>
      </Bloc>
      <Bloc titre={t('Historique des documents')}>
        {historique.documents.length === 0 ? <p className="text-sm text-encre-doux">{t('Aucun document généré.')}</p> : (
          <ul className="divide-y divide-papier-ligne/70">
            {historique.documents.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-3 py-3">
                <span className="min-w-0"><span className="block truncate font-semibold">{t(d.type)}</span><span className="block truncate text-[13px] text-encre-doux">{t(d.cible)} · {dateHeureFr(d.date)}{d.auteur ? ` · ${d.auteur}` : ''}</span></span>
                <span className="shrink-0 font-mono text-[13px] font-semibold">{t(d.numero)}</span>
              </li>
            ))}
          </ul>
        )}
      </Bloc>
    </div>
  );
}

/* ---------------- Annonces ---------------- */
interface AnnonceServeur { id: number; titre: string; message: string; destinataires: string; nombre_destinataires: number; auteur: string; date: string; retiree: boolean; motif_retrait: string | null }
interface Annonces { annonces: AnnonceServeur[]; classes: Classe[] }

const GROUPES = [
  { value: 'parents', label: 'Tous les parents' },
  { value: 'parents_reste', label: 'Parents ayant un reste à payer' },
  { value: 'enseignants', label: 'Tous les enseignants' },
  { value: 'personnel', label: 'Tout le personnel' },
];

export function AnnoncesServeur({ sansTitre = false }: { sansTitre?: boolean }) {
  const lecture = useServeur<Annonces>(ecole('/annonces'));
  return (
    <>
      {!sansTitre && <Titre titre={t('Annonces')} texte={t('Publiez une annonce : chaque destinataire la reçoit dans ses notifications (et par e-mail ou téléphone selon ses choix).')} />}
      <AttenteServeur {...lecture}>{(d) => <VueAnnonces donnees={d} recharger={lecture.recharger} />}</AttenteServeur>
    </>
  );
}

function VueAnnonces({ donnees, recharger }: { donnees: Annonces; recharger: () => void }) {
  const toast = useToast();
  const options = [...GROUPES, ...donnees.classes.map((c) => ({ value: `classe:${c.id}`, label: `Parents de la ${c.nom}` }))];
  const [f, setF] = useState({ titre: '', message: '', destinataires: 'parents' });
  const [essai, setEssai] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [aRetirer, setARetirer] = useState<AnnonceServeur | null>(null);
  const ok = f.titre.trim().length >= 3 && f.message.trim().length >= 10;

  const publier = async () => {
    setEssai(true);
    if (!ok || envoi) return;
    setEnvoi(true);
    const [groupe, classe] = f.destinataires.split(':');
    try {
      const r = await api<{ data: { nombre_destinataires: number } }>(ecole('/annonces'), 'POST', {
        destinataires: classe ? 'parents_classe' : groupe, ...(classe ? { classe_id: Number(classe) } : {}),
        titre: f.titre.trim(), message: f.message.trim(),
      });
      toast(t('Annonce publiée : {nombre_destinataires} personne(s) prévenue(s).', { nombre_destinataires: r.data.nombre_destinataires }));
      setF({ titre: '', message: '', destinataires: f.destinataires });
      setEssai(false);
      recharger();
    } catch (e) {
      toast(message(e, 'L’annonce n’a pas pu être publiée.'));
    } finally {
      setEnvoi(false);
    }
  };

  const retirer = async (a: AnnonceServeur, motif: string) => {
    try {
      await api(ecole(`/annonces/${a.id}/retirer`), 'POST', { motif });
      toast(t('Annonce retirée.'));
      setARetirer(null);
      recharger();
    } catch (e) {
      toast(message(e, 'L’annonce n’a pas pu être retirée.'));
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_1.3fr]">
      <Bloc titre={t('Nouvelle annonce')} icone={Megaphone}>
        <div className="space-y-4">
          <Champ label={t('Destinataires')}><Liste value={f.destinataires} onChange={(e) => setF({ ...f, destinataires: e.target.value })} options={options} /></Champ>
          <Champ label={t('Titre')} erreur={essai && f.titre.trim().length < 3 && 'Donnez un titre.'}><Saisie value={f.titre} onChange={(e) => setF({ ...f, titre: e.target.value })} maxLength={80} /></Champ>
          <Champ label={t('Message')} erreur={essai && f.message.trim().length < 10 && 'Écrivez le message (10 caractères au moins).'} aide={t('{length} / 600 caractères', { length: f.message.length })}><Zone rows={5} value={f.message} maxLength={600} onChange={(e) => setF({ ...f, message: e.target.value })} /></Champ>
          <Button className="w-full" icon={Send} disabled={envoi} onClick={publier}>{t('Publier')}</Button>
        </div>
      </Bloc>
      <Bloc titre={t('Annonces publiées')}>
        {donnees.annonces.length === 0 ? <EmptyState icon={Megaphone} title={t('Aucune annonce')} text="Les annonces publiées apparaîtront ici." /> : (
          <ul className="space-y-3">
            {donnees.annonces.map((a) => (
              <li key={a.id} className={`rounded-2xl bg-papier p-4 ${a.retiree ? 'opacity-70' : ''}`}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap gap-1.5"><Pill tone="encre">{t(a.destinataires)}</Pill>{a.retiree && <Pill tone="feutre">{t('Retirée')}</Pill>}</div>
                    <p className="mt-2 font-display text-[17px] font-bold">{t(a.titre)}</p>
                  </div>
                  {!a.retiree && <Button size="sm" variant="secondary" icon={Undo2} onClick={() => setARetirer(a)}>{t('Retirer')}</Button>}
                </div>
                <p className="mt-1 whitespace-pre-line text-[14.5px] leading-relaxed">{t(a.message)}</p>
                {a.retiree && a.motif_retrait && <div className="mt-2"><Note ton="feutre">{t('Retirée :')} {t(a.motif_retrait)}</Note></div>}
                <p className="mt-3 flex items-center gap-2 text-xs text-encre-doux"><Avatar name={a.auteur} size="sm" />{t(a.auteur)} · {dateHeureFr(a.date)} · {a.nombre_destinataires} {t('destinataire(s)')}</p>
              </li>
            ))}
          </ul>
        )}
      </Bloc>
      {aRetirer && (
        <ModalMotif
          titre={t('Retirer l’annonce')}
          texte={t('« {titre} » ne sera plus affichée comme active. Les personnes déjà prévenues gardent leur notification.', { titre: aRetirer.titre })}
          bouton="Retirer"
          danger
          rappel="L’annonce reste visible ici, avec le motif."
          onValider={(motif) => retirer(aRetirer, motif)}
          onClose={() => setARetirer(null)}
        />
      )}
    </div>
  );
}
