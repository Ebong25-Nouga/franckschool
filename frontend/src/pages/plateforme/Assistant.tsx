import clsx from 'clsx';
import { useState } from 'react';
import { useAuth } from '@/auth';
import { Discussion, type Conversation, type Fichier, type Preparation, type Suggestion } from '@/components/assistant/Discussion';
import { lienValable, lireAdministrateurs } from '@/lib/administrateurs';
import { lireTarifs } from '@/lib/formules';
import { maintenant } from '@/lib/horloge';
import { noterJournal } from '@/lib/journal';
import { demandesEnCours } from './Demandes';
import { listeEtablissements } from './Etablissements';
import { COUT_DEMANDE, compterDemandePlateforme, creditIA, usageIA } from './IA';

/*
 * Assistant IA du Super Administrateur (décision 048).
 * Même fenêtre que celle des secrétaires (discussions, fichiers joints, confirmation avant chaque demande),
 * mais sur les données de la plateforme : écoles, échéances, revenus, demandes, IA, sécurité des comptes.
 * Hors quotas des écoles ; chaque demande est payée sur le crédit DeepSeek et notée au journal.
 *
 * Démonstration : réponses calculées dans le navigateur ; les fichiers joints ne sont pas lus.
 * En production : le serveur Laravel appelle DeepSeek ; les noms des personnes sont remplacés par des codes.
 */

const CLE = 'fs.assistant.plateforme';
const VERSION = 2;
const SUGGESTIONS: Suggestion[] = [
  { categorie: 'Échéances', question: 'Quelles écoles arrivent à échéance ?' },
  { categorie: 'Revenus', question: 'Combien la plateforme rapporte par mois ?' },
  { categorie: 'Demandes', question: 'Quelles demandes d’inscription attendent ?' },
  { categorie: 'IA', question: 'Comment les écoles utilisent l’IA ?' },
];

const fcfa = (n: number) => `${n.toLocaleString('fr-FR').replace(/[\u202f\u00a0]/g, ' ')} FCFA`;
const jour = (iso: string) => new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });
const dollars = (n: number) => `${n.toFixed(2).replace('.', ',')} $`;

function exemples(): Conversation[] {
  const hier = new Date(Date.now() - 86400000).toISOString();
  return [
    {
      id: 1, titre: 'Message d’accueil pour les nouvelles écoles', maj: hier,
      messages: [
        { id: 1, role: 'moi', texte: 'Rédige un court message de bienvenue pour une école qui vient de rejoindre Franck School.', quand: hier },
        { id: 2, role: 'ia', quand: hier, reponse: { intro: 'Voici une proposition. **Rien n’est envoyé** : relisez-la puis utilisez-la vous-même.', brouillon: 'Bienvenue sur Franck School !\n\nVotre espace est prêt. Votre administrateur a reçu un lien d’activation par e-mail et SMS : il choisit lui-même son mot de passe, puis il peut ajouter vos secrétaires et vos enseignants.\n\nPour toute question, notre équipe répond au +237 6 00 00 00 00.\n\nL’équipe Franck School', sources: 'Aucune donnée utilisée' } },
      ],
    },
  ];
}

function preparer(texte: string, fichiers: Fichier[]): Preparation {
  const t = texte.toLowerCase();
  const ecoles = listeEtablissements();
  const auj = maintenant();
  const joursAvant = (iso: string) => Math.ceil((new Date(iso).getTime() - auj.getTime()) / 86400000);

  if (fichiers.length) {
    return {
      plan: [`Lire ${fichiers.length > 1 ? `les ${fichiers.length} fichiers` : 'le fichier'} : ${fichiers.map((f) => f.nom).join(', ')}`, 'Répondre à votre question à partir de leur contenu'],
      reponse: {
        intro: `J’ai bien reçu ${fichiers.map((f) => `**${f.nom}**`).join(', ')}${texte ? ` avec votre demande : « ${texte} »` : ''}.`,
        fin: 'Dans cette démonstration, le contenu des fichiers n’est pas lu. Avec le serveur, l’assistant pourra par exemple comparer un relevé Mobile Money avec les abonnements payés, ou résumer un contrat.',
        sources: 'Fichiers joints',
      },
    };
  }

  const aEcheance = ecoles
    .filter((e) => ['actif', 'essai', 'expire'].includes(e.statut) && joursAvant(e.echeance) <= 30)
    .sort((a, b) => a.echeance.localeCompare(b.echeance));

  if (/rédige|redige|écris|ecris|message|relance|courriel|mail/.test(t)) {
    const e = aEcheance[0];
    return {
      plan: ['Rédiger un brouillon de message', e ? `Pour ${e.nom}, dont l’échéance est le ${jour(e.echeance)}` : 'Sans données personnelles'],
      reponse: {
        intro: 'Voici une proposition. **Rien n’est envoyé** : relisez, modifiez, puis envoyez-la vous-même depuis « Abonnements ».',
        brouillon: e
          ? `Bonjour,\n\nL’abonnement Franck School du ${e.nom} (formule ${e.formule}) arrive à échéance le ${jour(e.echeance)}.\n\nPour continuer sans interruption, vous pouvez renouveler dès maintenant par MTN MoMo, Orange Money ou virement. Une remise s’applique pour 3, 6 ou 12 mois.\n\nVos données restent conservées dans tous les cas.\n\nL’équipe Franck School`
          : `Bonjour,\n\n${texte.replace(/^(rédige|redige|écris|ecris)\s+/i, '').replace(/^./, (c) => c.toUpperCase())}\n\nL’équipe Franck School`,
        sources: e ? 'Établissements, Abonnements' : 'Aucune donnée utilisée',
        lien: { label: 'Ouvrir Abonnements', to: '/plateforme/abonnements' },
      },
    };
  }

  if (/échéance|echeance|expir|renouvel|abonnement|grâce|grace/.test(t)) {
    return {
      plan: ['Lire les échéances de toutes les écoles', 'Garder celles des 30 prochains jours et celles déjà échues'],
      reponse: {
        intro: aEcheance.length ? `**${aEcheance.length} école${aEcheance.length > 1 ? 's' : ''}** arrive${aEcheance.length > 1 ? 'nt' : ''} à échéance dans les 30 jours ou ${aEcheance.length > 1 ? 'sont' : 'est'} déjà échue${aEcheance.length > 1 ? 's' : ''} :` : 'Aucune école n’arrive à échéance dans les 30 prochains jours.',
        tableau: aEcheance.length ? { colonnes: ['École', 'Formule', 'Échéance'], lignes: aEcheance.map((e) => { const j = joursAvant(e.echeance); return [e.nom, e.formule, `${jour(e.echeance)} · ${j < 0 ? `échue depuis ${-j} j` : j === 0 ? 'aujourd’hui' : `dans ${j} j`}`]; }) } : undefined,
        fin: aEcheance.length ? 'Je peux rédiger une relance pour la plus proche : vous l’enverrez vous-même.' : undefined,
        sources: 'Établissements, Abonnements',
        lien: aEcheance.length ? { label: 'Ouvrir Abonnements', to: '/plateforme/abonnements' } : undefined,
        suites: aEcheance.length ? [{ label: 'Rédiger la relance', question: 'Rédige une relance pour l’école la plus proche de son échéance' }] : undefined,
      },
    };
  }

  if (/revenu|rapporte|chiffre d|gagn|mensuel|argent|encaiss/.test(t)) {
    const tarifs = lireTarifs();
    const payantes = ecoles.filter((e) => e.statut === 'actif').map((e) => {
      const f = tarifs.formules.find((x) => x.nom === e.formule);
      return { e, prix: f?.mensuel ?? f?.baseInterne ?? 0, devis: f?.mensuel === null };
    });
    const total = payantes.reduce((s, x) => s + x.prix, 0);
    const essais = ecoles.filter((e) => e.statut === 'essai').length;
    return {
      plan: ['Lire les écoles actives et leur formule', 'Calculer le revenu mensuel prévu'],
      reponse: {
        intro: `Avec **${payantes.length} école${payantes.length > 1 ? 's' : ''} active${payantes.length > 1 ? 's' : ''}**, la plateforme rapporte environ **${fcfa(total)} par mois** :`,
        tableau: { colonnes: ['École', 'Formule', 'Par mois'], lignes: payantes.sort((a, b) => b.prix - a.prix).map((x) => [x.e.nom, x.e.formule, `${fcfa(x.prix)}${x.devis ? ' (devis)' : ''}`]) },
        fin: `${essais ? `**${essais}** école${essais > 1 ? 's' : ''} en essai ne paie${essais > 1 ? 'nt' : ''} pas encore. ` : ''}Les écoles suspendues ou expirées ne sont pas comptées. Montant mensuel de référence, avant remises de durée.`,
        sources: 'Établissements, Formules et tarifs',
        lien: { label: 'Ouvrir Paiements et revenus', to: '/plateforme/paiements' },
        suites: [{ label: 'Écoles proches de l’échéance', question: 'Quelles écoles arrivent à échéance ?' }],
      },
    };
  }

  if (/demande|inscription|attente|nouvelle école/.test(t)) {
    const l = demandesEnCours();
    return {
      plan: ['Lire les demandes d’inscription nouvelles ou en examen'],
      reponse: {
        intro: l.length ? `**${l.length} demande${l.length > 1 ? 's' : ''}** attend${l.length > 1 ? 'ent' : ''} votre décision :` : 'Aucune demande d’inscription n’attend votre décision.',
        tableau: l.length ? { colonnes: ['École', 'Ville', 'État'], lignes: l.map((d) => [`${d.nom} (${d.numero})`, d.ville, `${d.statut === 'nouvelle' ? 'Nouvelle' : 'En examen'} · ${d.formule}`]) } : undefined,
        sources: 'Demandes d’inscription',
        lien: l.length ? { label: 'Ouvrir les demandes', to: '/plateforme/demandes' } : undefined,
      },
    };
  }

  if (/\bia\b|intelligence|crédit|credit|deepseek|quota|coût|cout/.test(t)) {
    const u = usageIA();
    const c = creditIA();
    return {
      plan: ['Lire l’usage de l’IA par école et le crédit DeepSeek'],
      reponse: {
        intro: `Le crédit DeepSeek est de **${dollars(c.solde)}** (${c.modele}). ${u.length} école${u.length > 1 ? 's' : ''} utilise${u.length > 1 ? 'nt' : ''} l’IA :`,
        tableau: u.length ? { colonnes: ['École', 'Utilisé', 'Coût du mois'], lignes: u.map((x) => [`${x.ecole}${x.type === 'essai' ? ' (essai)' : ''}`, `${x.utilise} / ${x.quota} par ${x.periode}`, fcfa(x.cout)]) } : undefined,
        fin: `Votre propre assistant a fait **${c.demandes}** demande${c.demandes > 1 ? 's' : ''} ce mois-ci, hors quotas des écoles.`,
        sources: 'Intelligence artificielle',
        lien: { label: 'Ouvrir la page IA', to: '/plateforme/ia' },
        suites: [{ label: 'Comptes à surveiller', question: 'Quels administrateurs n’ont pas la double authentification ?' }],
      },
    };
  }

  if (/sécurité|securite|2fa|double|administrateur|suspendu|compte|mot de passe/.test(t)) {
    const admins = lireAdministrateurs();
    const nom = (id: number) => ecoles.find((e) => e.id === id)?.nom ?? '—';
    const lignes = [
      ...admins.filter((a) => a.statut === 'actif' && !a.deuxFA).map((a) => [a.nom, nom(a.ecoleId), 'Sans double authentification']),
      ...admins.filter((a) => a.statut === 'suspendu').map((a) => [a.nom, nom(a.ecoleId), 'Suspendu']),
      ...admins.filter((a) => a.statut === 'invitation' && !lienValable(a)).map((a) => [a.nom, nom(a.ecoleId), 'Lien d’activation expiré']),
    ];
    return {
      plan: ['Lire les comptes administrateurs de toutes les écoles', 'Les noms sont remplacés par des codes avant l’envoi'],
      reponse: {
        intro: lignes.length ? `**${lignes.length} compte${lignes.length > 1 ? 's' : ''}** demande${lignes.length > 1 ? 'nt' : ''} votre attention :` : 'Tous les comptes administrateurs sont en ordre.',
        tableau: lignes.length ? { colonnes: ['Administrateur', 'École', 'Point'], lignes } : undefined,
        fin: lignes.length ? 'La double authentification est recommandée pour tous les administrateurs.' : undefined,
        sources: 'Administrateurs d’écoles',
        lien: lignes.length ? { label: 'Ouvrir Administrateurs', to: '/plateforme/administrateurs' } : undefined,
      },
    };
  }

  return {
    plan: ['Comprendre votre question', 'Répondre à partir des données de la plateforme'],
    reponse: {
      intro: 'Je peux vous aider pour :',
      brouillon: '• les écoles qui arrivent à échéance ;\n• le revenu mensuel de la plateforme ;\n• les demandes d’inscription en attente ;\n• l’usage de l’IA et le crédit DeepSeek ;\n• les comptes administrateurs à surveiller ;\n• rédiger une relance ou un message pour une école ;\n• lire un fichier que vous joignez (PDF, Word, Excel, image).',
      fin: 'Essayez par exemple : « Quelles écoles arrivent à échéance ? »',
      sources: 'Aucune donnée utilisée',
    },
  };
}

export default function AssistantPlateforme() {
  const { session } = useAuth();
  const [ia, setIa] = useState(creditIA);
  const bas = ia.solde < ia.alerte;
  const bloque = !ia.actif ? 'L’IA est coupée pour toute la plateforme. Réactivez-la dans la page Intelligence artificielle.' : ia.solde <= 0 ? 'Le crédit DeepSeek est épuisé. Rechargez-le pour utiliser l’assistant.' : null;
  return (
    <Discussion
        bord="-mx-4 -mb-16 -mt-7 sm:-mx-6 lg:mx-0 lg:-mb-12 lg:-mt-6 lg:h-[calc(100dvh-97px)]"
        cle={CLE}
        version={VERSION}
        exemples={exemples}
        prenom={(session?.nom ?? 'Super Admin').split(' ')[0]}
        texteAccueil="Je lis les données de toute la plateforme : écoles, abonnements, demandes, IA et comptes. Avant chaque demande, je vous dis ce que je vais faire et vous confirmez."
        suggestions={SUGGESTIONS}
        preparer={preparer}
        bloque={bloque}
        jauge={{ titre: `Crédit DeepSeek : ${dollars(ia.solde)}`, detail: bas ? 'Crédit bas : pensez à le recharger.' : 'Pour toute la plateforme, hors quotas des écoles.', part: Math.min(1, ia.solde / Math.max(ia.alerte * 4, 1)), alerte: bas }}
        compteur={<span className={clsx('shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold chiffres', bas ? 'bg-stylo-50 text-stylo-700' : 'bg-brand-50 text-brand-800')} title="Crédit DeepSeek restant pour toute la plateforme"><span className="hidden sm:inline">Crédit </span>{dollars(ia.solde)}</span>}
        cout={<>Coût estimé : <b className="text-encre">≈ {COUT_DEMANDE} FCFA</b>, pris sur le crédit DeepSeek ({dollars(ia.solde)}). Hors quotas des écoles.</>}
        onConfirmer={(texte, fichiers) => {
          compterDemandePlateforme(COUT_DEMANDE);
          setIa(creditIA());
          noterJournal({ ecole: 'Plateforme', categorie: 'ia', action: 'Demande à l’assistant IA', detail: (texte || fichiers.map((f) => f.nom).join(', ')).slice(0, 120) });
        }}
        confidentialite="Les noms des personnes sont remplacés par des codes avant l’envoi à DeepSeek."
        noteDemo="Démonstration : les réponses sont calculées sur les données de la plateforme, les fichiers ne sont pas lus."
      />
  );
}
