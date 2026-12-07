import clsx from 'clsx';
import { useState } from 'react';
import { Discussion, type Conversation, type Fichier, type Preparation, type Suggestion } from '@/components/assistant/Discussion';
import { ecole, etablissements } from '@/data/demo';
import { accesIA, compterDemandeIA, COUT_DEMANDE } from '../plateforme/IA';
import { montant, nomEleve } from './commun';
import type { Etat } from './donnees';
import { aujourdhui, useSecretariat, visibles } from './store';

/*
 * Assistant IA des secrétaires (décisions 041, 044 et 046).
 * - Seules les secrétaires l'utilisent ; quota partagé par l'école, réglé par le Super Admin.
 * - Avant chaque demande, l'assistant dit ce qu'il va faire et combien de demandes il restera ;
 *   une demande annulée n'est pas décomptée.
 * - Il prépare, la secrétaire décide : aucun envoi, encaissement ou modification n'est fait par l'IA.
 * - Les noms des élèves et des parents sont remplacés par des codes avant l'envoi au fournisseur.
 *
 * Démonstration : les réponses sont calculées dans le navigateur à partir des données de l'école
 * (les fichiers joints ne sont pas lus). En production : le serveur Laravel appelle DeepSeek.
 */

const CLE = 'fs.assistant';
const VERSION = 3;
const ECOLE_ID = etablissements.find((e) => e.nom === ecole.nom)?.id ?? 1;
const SUGGESTIONS: Suggestion[] = [
  { categorie: 'Paiements', question: 'Quels élèves ont encore un reste à payer ?' },
  { categorie: 'Absences', question: 'Résume les absences non justifiées par classe' },
  { categorie: 'Caisse', question: 'Combien la caisse a-t-elle encaissé ce mois ?' },
  { categorie: 'Rédiger', question: 'Rédige un rappel de paiement pour les parents' },
];

function exemples(): Conversation[] {
  const hier = new Date(Date.now() - 86400000).toISOString();
  const avant = new Date(Date.now() - 4 * 86400000).toISOString();
  return [
      {
        id: 2, titre: 'Message pour la réunion des parents', maj: hier,
        messages: [
          { id: 1, role: 'moi', texte: 'Rédige un message pour inviter les parents à la réunion du samedi 6 décembre à 9 h.', quand: hier },
          { id: 2, role: 'ia', quand: hier, reponse: { intro: 'Voici une proposition. Relisez-la avant de la publier dans **Annonces**.', brouillon: `Chers parents,\n\nLa direction du ${ecole.nom} vous invite à la réunion des parents d’élèves le samedi 6 décembre à 9 h, dans la grande salle.\n\nOrdre du jour : résultats de la séquence 2, organisation des examens et questions diverses.\n\nVotre présence est importante.\n\nLe secrétariat`, sources: 'Aucune donnée d’élève utilisée' } },
        ],
      },
      {
        id: 1, titre: 'Corriger l’annonce du conseil de classe', maj: avant,
        messages: [
          { id: 1, role: 'moi', texte: 'Corrige l’orthographe : « Le conseil de classe aura lieux mardi, les parent sont prier d’être présent. »', quand: avant },
          { id: 2, role: 'ia', quand: avant, reponse: { intro: 'Texte corrigé :', brouillon: 'Le conseil de classe aura lieu mardi. Les parents sont priés d’être présents.', fin: '4 corrections : « lieu », « parents », « priés », « présents ».', sources: 'Aucune donnée d’élève utilisée' } },
        ],
      },
  ];
}

/* ---------------------------------------------------------
 * Réponses de démonstration, calculées sur les données de l'école
 * ------------------------------------------------------- */
function preparer(texte: string, fichiers: Fichier[], etat: Etat): Preparation {
  const t = texte.toLowerCase();
  const cle = (x: string) => x.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/(\d)(eme|ere|re|e)\b/g, '$1').replace(/terminale/g, 'tle').replace(/\s+/g, '');
  const classe = visibles(etat.classes).find((c) => cle(texte).includes(cle(c.nom)))?.nom;
  const dans = classe ? ` de ${classe}` : '';
  const eleves = visibles(etat.eleves).filter((e) => e.situation === 'inscrit' && (!classe || e.classe === classe));

  if (fichiers.length) {
    return {
      plan: [`Lire ${fichiers.length > 1 ? `les ${fichiers.length} fichiers` : 'le fichier'} : ${fichiers.map((f) => f.nom).join(', ')}`, 'Répondre à votre question à partir de leur contenu'],
      reponse: {
        intro: `J’ai bien reçu ${fichiers.map((f) => `**${f.nom}**`).join(', ')}${texte ? ` avec votre demande : « ${texte} »` : ''}.`,
        fin: 'Dans cette démonstration, le contenu des fichiers n’est pas lu. Avec le serveur, l’assistant pourra résumer un document, comparer un relevé MoMo avec la caisse ou classer une liste.',
        sources: 'Fichiers joints',
      },
    };
  }

  if (/rédige|redige|écris|ecris|message|rappel|invitation|corrige|annonce/.test(t)) {
    const paiement = /paie|scolarit|reste|solde|rappel/.test(t);
    return {
      plan: ['Rédiger un brouillon de message', 'Aucune donnée d’élève ne sera envoyée'],
      reponse: {
        intro: 'Voici une proposition. **Rien n’est envoyé** : relisez, modifiez, puis publiez-la vous-même.',
        brouillon: paiement
          ? `Chers parents,\n\nNous vous rappelons que le solde de la scolarité de votre enfant doit être réglé avant le 15 décembre. Vous pouvez payer à la caisse de l’école, par MTN MoMo ou par Orange Money.\n\nSi vous avez déjà payé, merci de ne pas tenir compte de ce message.\n\nLe secrétariat du ${ecole.nom}`
          : `Chers parents,\n\n${texte.replace(/^(rédige|redige|écris|ecris)\s+/i, '').replace(/^./, (c) => c.toUpperCase())}\n\nPour toute question, le secrétariat reste à votre disposition au ${ecole.telephone}.\n\nLe secrétariat du ${ecole.nom}`,
        sources: 'Aucune donnée d’élève utilisée',
        lien: { label: 'Ouvrir Annonces', to: '/secretariat/annonces' },
      },
    };
  }

  if (/impay|reste|solde|doi[tv]|paiement|payé|paye|retard de paiement/.test(t)) {
    const l = eleves.map((e) => ({ e, reste: e.du - e.paye })).filter((x) => x.reste > 0).sort((a, b) => b.reste - a.reste);
    const total = l.reduce((s, x) => s + x.reste, 0);
    return {
      plan: [`Lire les soldes des élèves${dans} (${eleves.length} élèves)`, 'Classer les restes à payer du plus grand au plus petit', 'Les noms sont remplacés par des codes avant l’envoi'],
      reponse: {
        intro: l.length ? `**${l.length} élève${l.length > 1 ? 's' : ''}**${dans} ${l.length > 1 ? 'ont' : 'a'} encore un reste à payer, pour un total de **${montant(total)}**. Les plus importants :` : `Aucun élève${dans} n’a de reste à payer. 🎉`,
        tableau: l.length ? { colonnes: ['Élève', 'Classe', 'Reste à payer'], lignes: l.slice(0, 8).map((x) => [nomEleve(x.e), x.e.classe, montant(x.reste)]), total: l.length > 8 ? `et ${l.length - 8} autre${l.length - 8 > 1 ? 's' : ''}` : undefined } : undefined,
        fin: l.length ? 'Je peux rédiger un rappel de paiement pour leurs parents : vous l’enverrez vous-même.' : undefined,
        sources: 'Élèves, Caisse',
        lien: l.length ? { label: 'Ouvrir la Caisse', to: '/secretariat/caisse' } : undefined,
        suites: l.length ? [{ label: 'Rédiger le rappel aux parents', question: 'Rédige un rappel de paiement pour les parents' }, ...(classe ? [] : [{ label: `Seulement la ${l[0].e.classe}`, question: `Quels élèves de ${l[0].e.classe} ont un reste à payer ?` }])] : undefined,
      },
    };
  }

  if (/absen|retard|présen|presen/.test(t)) {
    const ids = new Map(eleves.map((e) => [e.id, e.classe]));
    const l = visibles(etat.absences).filter((a) => a.statut !== 'justifiee' && ids.has(a.eleveId));
    const par = new Map<string, { a: number; r: number }>();
    l.forEach((a) => { const c = ids.get(a.eleveId)!; const x = par.get(c) ?? { a: 0, r: 0 }; if (a.type === 'absence') x.a++; else x.r++; par.set(c, x); });
    const lignes = [...par].sort((a, b) => b[1].a + b[1].r - (a[1].a + a[1].r)).map(([c, x]) => [c, String(x.a), String(x.r)]);
    return {
      plan: [`Lire les absences et retards non justifiés${dans}`, 'Les regrouper par classe'],
      reponse: {
        intro: l.length ? `**${l.length}** absence${l.length > 1 ? 's' : ''} ou retard${l.length > 1 ? 's' : ''} attendent un justificatif${dans} :` : `Aucune absence non justifiée${dans}.`,
        tableau: l.length ? { colonnes: ['Classe', 'Absences', 'Retards'], lignes } : undefined,
        fin: l.length ? `La classe la plus concernée est **${lignes[0][0]}**.` : undefined,
        sources: 'Absences et retards',
        lien: l.length ? { label: 'Ouvrir Absences et retards', to: '/secretariat/absences' } : undefined,
        suites: l.length ? [{ label: `Détail de la ${lignes[0][0]}`, question: `Absences non justifiées de la ${lignes[0][0]}` }, { label: 'Rédiger un message aux parents concernés', question: 'Rédige un message aux parents pour justifier les absences' }] : undefined,
      },
    };
  }

  if (/caisse|encaiss|recette|dépense|depense|argent|momo|orange/.test(t)) {
    const mois = aujourdhui().slice(0, 7);
    const ops = etat.operations.filter((o) => o.type === 'recette' && !o.annulee && o.date.slice(0, 7) === mois);
    const par = new Map<string, { n: number; m: number }>();
    ops.forEach((o) => { const x = par.get(o.mode) ?? { n: 0, m: 0 }; x.n++; x.m += o.montant; par.set(o.mode, x); });
    const total = ops.reduce((s, o) => s + o.montant, 0);
    return {
      plan: ['Lire les encaissements du mois en cours', 'Les regrouper par moyen de paiement'],
      reponse: {
        intro: ops.length ? `Ce mois-ci, la caisse a encaissé **${montant(total)}** en **${ops.length}** opération${ops.length > 1 ? 's' : ''} :` : 'Aucun encaissement ce mois-ci pour le moment.',
        tableau: ops.length ? { colonnes: ['Moyen', 'Opérations', 'Montant'], lignes: [...par].sort((a, b) => b[1].m - a[1].m).map(([mo, x]) => [mo, String(x.n), montant(x.m)]) } : undefined,
        sources: 'Caisse',
        lien: { label: 'Ouvrir la Caisse', to: '/secretariat/caisse' },
        suites: [{ label: 'Qui doit encore payer ?', question: 'Quels élèves ont encore un reste à payer ?' }],
      },
    };
  }

  return {
    plan: ['Comprendre votre question', 'Répondre sans utiliser de données d’élève'],
    reponse: {
      intro: 'Je peux vous aider pour :',
      brouillon: '• les restes à payer, par classe ou pour toute l’école ;\n• les absences et retards non justifiés ;\n• les encaissements de la caisse ;\n• rédiger ou corriger un message aux parents ;\n• lire un fichier que vous joignez (PDF, Word, Excel, image).',
      fin: 'Essayez par exemple : « Quels élèves de 6e A ont un reste à payer ? »',
      sources: 'Aucune donnée d’élève utilisée',
    },
  };
}

export default function Assistant() {
  const { etat, utilisateur, journaliser } = useSecretariat();
  const [ia, setIa] = useState(() => accesIA(ECOLE_ID));
  const quota = ia.acces?.quota ?? 0;
  const restant = Math.max(0, quota - (ia.acces?.utilise ?? 0));
  const periode = ia.acces?.periode === 'semaine' ? 'cette semaine' : 'aujourd’hui';
  const bloque = !ia.actif ? 'L’assistant est momentanément coupé par Franck School.' : !ia.acces ? 'L’assistant IA n’est pas inclus dans la formule de votre école.' : restant === 0 ? `Quota atteint : plus aucune demande ${periode}. De nouveau disponible ${ia.acces.periode === 'semaine' ? 'lundi' : 'demain'}.` : null;

  return (
    <Discussion
        bord="-mx-4 -mb-20 -mt-6 sm:-mx-6 lg:mx-0 lg:-mb-16 lg:-mt-5 lg:h-[calc(100dvh-101px)]"
        cle={CLE}
        version={VERSION}
        exemples={exemples}
        prenom={utilisateur.split(' ')[0]}
        texteAccueil="Je lis les données de l’école auxquelles vous avez droit. Avant chaque demande, je vous dis ce que je vais faire et vous confirmez."
        accueil={ia.acces?.type === 'essai' && ia.acces.finEssai ? <p className="mt-3 inline-block rounded-full bg-feutre-50 px-3 py-1 text-[12.5px] font-semibold text-encre">Essai gratuit jusqu’au {new Date(ia.acces.finEssai).toLocaleDateString('fr-FR')}</p> : undefined}
        suggestions={SUGGESTIONS}
        preparer={(t, f) => preparer(t, f, etat)}
        bloque={bloque}
        jauge={ia.acces ? { titre: `${restant} demande${restant > 1 ? 's' : ''} restante${restant > 1 ? 's' : ''}`, detail: `${periode.charAt(0).toUpperCase() + periode.slice(1)} pour l’école, sur ${quota}`, part: quota ? restant / quota : 0, alerte: restant <= 3 } : undefined}
        compteur={ia.acces && (
          <span className={clsx('shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold chiffres', restant === 0 ? 'bg-stylo-50 text-stylo-700' : restant <= 3 ? 'bg-orange-50 text-orange' : 'bg-brand-50 text-brand-800')} title={`Demandes restantes ${periode} pour toute l’école`}>
            {restant} / {quota}<span className="hidden sm:inline"> {periode}</span>
          </span>
        )}
        cout={<>Cela utilisera <b className="text-encre">1 demande</b>. Il en restera <b className="text-encre">{restant - 1}</b> {periode} pour l’école.</>}
        onConfirmer={(texte, fichiers) => {
          compterDemandeIA(ECOLE_ID, COUT_DEMANDE);
          setIa(accesIA(ECOLE_ID));
          journaliser({ operation: 'Demande à l’assistant IA', module: 'Assistant IA', element: (texte || fichiers.map((f) => f.nom).join(', ')).slice(0, 120) });
        }}
        confidentialite="Les noms des élèves et des parents sont remplacés par des codes avant l’envoi."
        noteDemo="Démonstration : les réponses sont calculées sur les données de l’école, les fichiers ne sont pas lus."
      />
  );
}
