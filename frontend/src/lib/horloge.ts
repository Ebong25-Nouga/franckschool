/**
 * Heure utilisée par l'appel (décision 038).
 * En production, c'est l'heure du serveur Laravel qui fait foi.
 * En démonstration, on peut simuler un jour et une heure de cours (par exemple un week-end, où il n'y a aucun cours).
 */
const CLE = 'fs.horloge';

export function maintenant(): Date {
  try {
    const v = sessionStorage.getItem(CLE);
    if (v) return new Date(v);
  } catch {
    /* stockage indisponible : heure réelle */
  }
  return new Date();
}

export function heureSimulee(): boolean {
  try {
    return !!sessionStorage.getItem(CLE);
  } catch {
    return false;
  }
}

export function simulerHeure(d: Date | null) {
  try {
    if (d) sessionStorage.setItem(CLE, d.toISOString());
    else sessionStorage.removeItem(CLE);
  } catch {
    /* rien */
  }
}

/** Lundi (à minuit) de la semaine qui contient la date. */
export function lundiDe(d: Date) {
  const l = new Date(d);
  l.setHours(0, 0, 0, 0);
  l.setDate(l.getDate() - ((l.getDay() + 6) % 7));
  return l;
}
