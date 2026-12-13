/**
 * Utility to translate and format in-app and push notification messages
 * across French (default) and European English (Erasmus Mode).
 * Supports both legacy and concise (<= 10 words) templates and formats
 * ISO (YYYY-MM-DD) and French month tokens cleanly in 'fr-FR' or 'en-GB'.
 */

import { formatShortDate, parseDateSafely } from './dateFormat';

const ISO_DATE_TOKEN_REGEX = /\b(\d{4}-\d{2}-\d{2})\b(\.)?/g;
const FRENCH_DATE_TOKEN_REGEX =
  /(?<!\d)(\d{1,2})(?:er)?\s+(janvier|janv\.?|f[eé]vrier|f[eé]vr\.?|mars|avril|avr\.?|mai|juin|juillet|juill?\.?|ao[uû]t|septembre|sept\.?|octobre|oct\.?|novembre|nov\.?|d[eé]cembre|d[eé]c\.?)(?:\s+(\d{4}))?(?![a-zA-ZÀ-ÿ])/gi;

const FRENCH_MONTH_TO_INDEX: Record<string, number> = {
  janv: 0,
  janvier: 0,
  fevr: 1,
  'févr': 1,
  fevrier: 1,
  'février': 1,
  mars: 2,
  avr: 3,
  avril: 3,
  mai: 4,
  juin: 5,
  juil: 6,
  juill: 6,
  juillet: 6,
  aout: 7,
  'août': 7,
  sept: 8,
  septembre: 8,
  oct: 9,
  octobre: 9,
  nov: 10,
  novembre: 10,
  dec: 11,
  'déc': 11,
  decembre: 11,
  'décembre': 11,
};

const EN_SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const ALREADY_ENGLISH_SHORT_MONTHS = new Set(EN_SHORT_MONTHS);

function translateFrenchDatePhraseToEnglish(
  text: string,
  preserveSentenceEndDot = false
): string {
  return text.replace(
    FRENCH_DATE_TOKEN_REGEX,
    (
      match,
      dayRaw: string,
      monthRaw: string,
      yearRaw: string | undefined,
      offset: number,
      fullString: string
    ) => {
      const monthWithoutDot = monthRaw.replace(/\.$/, '');
      // Do not touch dates that are already formatted in English (e.g. "15 Dec.", "12 Oct.")
      if (ALREADY_ENGLISH_SHORT_MONTHS.has(monthWithoutDot)) {
        return match;
      }

      const normalizedMonth = monthWithoutDot.toLowerCase();
      const monthIndex = FRENCH_MONTH_TO_INDEX[normalizedMonth];
      if (monthIndex === undefined) {
        return match;
      }

      const day = parseInt(dayRaw, 10);
      const enMonth = EN_SHORT_MONTHS[monthIndex];
      const formatted = yearRaw ? `${day} ${enMonth} ${yearRaw}` : `${day} ${enMonth}`;

      // In French, an abbreviation dot at the end of a sentence also acts as the sentence period.
      const isAtEndOfSentence =
        preserveSentenceEndDot &&
        monthRaw.endsWith('.') &&
        !yearRaw &&
        offset + match.length === fullString.length;

      return isAtEndOfSentence ? `${formatted}.` : formatted;
    }
  );
}

/**
 * Formats an ISO date token (YYYY-MM-DD), DD/MM/YYYY date, or French date string
 * cleanly in European English ('en-GB', e.g. "15 Dec") or French ('fr-FR', e.g. "15 déc.").
 */
export function formatNotificationDateToken(
  isoDate: string,
  isEn: boolean
): string {
  if (!isoDate) return '';
  const trimmed = isoDate.trim();
  if (!trimmed) return '';

  // Try parsing as ISO / DD/MM/YYYY / standard date first
  const parsed = parseDateSafely(trimmed);
  if (parsed) {
    return formatShortDate(parsed, isEn ? 'en' : 'fr');
  }

  // Fallback: translate embedded French month names (e.g. "15 janv.", "12 mai") into EN
  if (isEn) {
    return translateFrenchDatePhraseToEnglish(trimmed);
  }

  return trimmed;
}

function replaceIsoDateTokens(text: string, isEn: boolean): string {
  return text.replace(
    ISO_DATE_TOKEN_REGEX,
    (fullMatch, isoToken: string, trailingDot?: string) => {
      const formatted = formatNotificationDateToken(isoToken, isEn);
      if (!formatted) return fullMatch;
      if (trailingDot) {
        // Avoid double period when French short months already end with "." (e.g. "15 déc.")
        return formatted.endsWith('.') ? formatted : `${formatted}.`;
      }
      return formatted;
    }
  );
}

export function translateNotificationTitle(
  title: string,
  isEnglish: boolean
): string {
  if (!isEnglish || !title) return title;

  return title
    .replace(/C'est votre tour d'acheter\s*!/gi, "It's your turn to buy!")
    .replace(/Nouveau produit ajouté\s*!/gi, 'New product added!')
    .replace(/Achat validé\s*!/gi, 'Purchase confirmed!')
    .replace(/Achat enregistré/gi, 'Purchase recorded')
    .replace(
      /C'est votre tour (de faire le|pour le) ménage\s*!/gi,
      "It's your turn to clean!"
    )
    .replace(/Nouvelle tâche de ménage\s*!/gi, 'New cleaning chore!')
    .replace(/Rappel d'achat\s*!/gi, 'Shopping reminder!')
    .replace(/Rappel de ménage\s*!/gi, 'Cleaning reminder!')
    .replace(/Tâche en retard\s*!/gi, 'Overdue chore!')
    .replace(/Rachat nécessaire\s*!/gi, 'Restock needed!')
    .replace(/Rachat nécessaire/gi, 'Restock needed')
    .replace(/Rappel amical de colocation/gi, 'Friendly flatshare reminder')
    .replace(/Rappel de colocation/gi, 'Flatshare reminder')
    .replace(/Rappel quotidien/gi, 'Daily reminder')
    .replace(/Nouveau colocataire\s*!/gi, 'New roommate!')
    .replace(/Départ de la colocation/gi, 'Flatshare departure')
    .replace(/Rôle administrateur/gi, 'Administrator role')
    .replace(
      /Notifications ColocManager activées\s*!/gi,
      'ColocManager notifications enabled!'
    );
}

export function translateNotificationBody(
  body: string,
  isEnglish: boolean
): string {
  if (!body) return body;

  // For French mode, only normalize embedded ISO YYYY-MM-DD tokens into 'fr-FR' short dates
  if (!isEnglish) {
    return replaceIsoDateTokens(body, false);
  }

  let translated = body;

  // --- Concise 2026 templates (<= 10 words) ---

  // 1. Shopping restock single (concise)
  translated = translated.replace(
    /^(.+?)\s+signale\s+"([^"]+)"\s+épuisé\.\s*C'est votre tour\s*!$/i,
    '$1 marked "$2" out of stock. Your turn!'
  );

  // 2. Shopping restock batch (concise)
  translated = translated.replace(
    /^(.+?)\s+signale\s+(\d+)\s+articles?\s+à\s+racheter\.\s*C'est votre tour\s*!$/i,
    (_match, sender: string, count: string) =>
      `${sender} reported ${count} ${Number(count) === 1 ? 'item' : 'items'} to restock. Your turn!`
  );

  // 3. Cleaning turn with date (concise)
  translated = translated.replace(
    /^À vous\s*:\s*"([^"]+)"\s+avant le\s+(.+?)\.*$/i,
    (_match, taskName: string, rawDate: string) =>
      `Your turn: "${taskName}" by ${formatNotificationDateToken(rawDate, true)}.`
  );

  // 4. Cleaning turn without date (concise)
  translated = translated.replace(
    /^À vous\s*:\s*"([^"]+)"\s+\(([^)]+)\)\.?$/i,
    'Your turn: "$1" ($2).'
  );

  // 5. Daily digest: 1 shopping item
  translated = translated.replace(
    /^Votre tour d'acheter\s+"([^"]+)"\s+aujourd'hui\.?$/i,
    'Your turn to buy "$1" today.'
  );

  // 6. Daily digest: N shopping items
  translated = translated.replace(
    /^Vous avez\s+(\d+)\s+achats?\s+à faire\s+aujourd'hui\.?$/i,
    (_match, count: string) =>
      `You have ${count} ${Number(count) === 1 ? 'item' : 'items'} to buy today.`
  );

  // 7. Daily digest: 1 overdue chore
  translated = translated.replace(
    /^Tâche en retard\s*:\s*"([^"]+)"\.?$/i,
    'Overdue chore: "$1".'
  );

  // 8. Daily digest: 1 upcoming chore with date
  translated = translated.replace(
    /^Ménage prévu\s*:\s*"([^"]+)"\s+le\s+(.+?)\.*$/i,
    (_match, taskName: string, rawDate: string) =>
      `Upcoming chore: "${taskName}" on ${formatNotificationDateToken(rawDate, true)}.`
  );

  // 9. Daily digest: N chores
  translated = translated.replace(
    /^Vous avez\s+(\d+)\s+tâches?\s+de ménage\s+à faire\.?$/i,
    (_match, count: string) =>
      `You have ${count} cleaning ${Number(count) === 1 ? 'chore' : 'chores'} to do.`
  );

  // 10. Daily digest: combined shopping + cleaning
  translated = translated.replace(
    /^Aujourd'hui\s*:\s*(\d+)\s+achats?\s+et\s+(\d+)\s+ménages?\s+à faire\.?$/i,
    (_match, shopCount: string, choreCount: string) => {
      const s = Number(shopCount);
      const c = Number(choreCount);
      const sLabel = s === 1 ? 'item' : 'items';
      const cLabel = c === 1 ? 'chore' : 'chores';
      return `Today: ${s} ${sLabel} to buy and ${c} ${cLabel}.`;
    }
  );

  // 11. Peer reminder shopping (concise)
  translated = translated.replace(
    /^(.+?)\s+vous rappelle d'acheter\s+"([^"]+)"\.?$/i,
    '$1 reminds you to buy "$2".'
  );

  // 12. Peer reminder cleaning (concise)
  translated = translated.replace(
    /^(.+?)\s+vous rappelle la tâche\s+"([^"]+)"\.?$/i,
    '$1 reminds you about chore "$2".'
  );

  // 13. Member joined (concise)
  translated = translated.replace(
    /^(.+?)\s+a rejoint\s+"([^"]+)"\.?$/i,
    '$1 joined "$2".'
  );

  // --- Legacy & AddCleaningTaskScreen templates ---

  // Shopping turn (legacy)
  translated = translated.replace(
    /"([^"]+)" a été acheté\. Il est maintenant en stock\./gi,
    '"$1" was purchased. It is now in stock.'
  );
  translated = translated.replace(
    /"([^"]+)" a été acheté\. C'est maintenant à votre tour pour le prochain achat\s*!/gi,
    '"$1" was purchased. It is now your turn for the next purchase!'
  );
  translated = translated.replace(
    /Le produit "([^"]+)" a été ajouté\. Vous êtes le premier responsable de cet achat\s*!/gi,
    'Product "$1" was added. You are first responsible for this purchase!'
  );
  translated = translated.replace(
    /L'administrateur a ajouté "([^"]+)" à la liste des courses partagées\./gi,
    'The administrator added "$1" to the shared shopping list.'
  );
  translated = translated.replace(
    /L'administrateur a ajouté "([^"]+)" à la colocation\./gi,
    'The administrator added "$1" to the flatshare.'
  );
  translated = translated.replace(
    /Un colocataire a acheté "([^"]+)"\./gi,
    'A roommate purchased "$1".'
  );
  translated = translated.replace(
    /C'est votre tour d'acheter\s*:\s*"([^"]+)"\.\s*Pensez-y lors de vos courses\s*!/gi,
    'It\'s your turn to buy: "$1". Remember it during your grocery shopping!'
  );

  // Cleaning turn & reminders (legacy + AddCleaningTaskScreen format)
  translated = translated.replace(
    /Le ménage "([^"]+)" \(([^)]+)\) a été validé\. C'est maintenant à votre tour d'ici le ([^!]+)\s*!/gi,
    (_match, taskName: string, area: string, rawDate: string) =>
      `Cleaning "${taskName}" (${area}) was verified. It is now your turn by ${formatNotificationDateToken(rawDate, true)}!`
  );
  translated = translated.replace(
    /Le ménage "([^"]+)" \(([^)]+)\) a été validé\. C'est maintenant à votre tour\s*!/gi,
    'Cleaning "$1" ($2) was verified. It is now your turn!'
  );
  translated = translated.replace(
    /La tâche "([^"]+)" \(([^)]+)\) a été planifiée\.\s*Vous êtes le premier (?:assigné|responsable)\s*\(échéance\s*:\s*([^)]+)\)\s*!/gi,
    (_match, taskName: string, area: string, rawDate: string) =>
      `Chore "${taskName}" (${area}) was scheduled. You are first assigned (due: ${formatNotificationDateToken(rawDate, true)})!`
  );
  translated = translated.replace(
    /La tâche "([^"]+)" \(([^)]+)\) a été planifiée\. Vous êtes le premier responsable\s*!/gi,
    'Chore "$1" ($2) was scheduled. You are first responsible!'
  );
  translated = translated.replace(
    /L'administrateur a programmé "([^"]+)" \(([^)]+)\)\./gi,
    'The administrator scheduled "$1" ($2).'
  );
  translated = translated.replace(
    /La tâche "([^"]+)" \(([^)]+)\) est en retard\s*!\s*Pensez à l'effectuer dès que possible\./gi,
    'Chore "$1" ($2) is overdue! Please complete it as soon as possible.'
  );
  translated = translated.replace(
    /N'oubliez pas\s*:\s*votre tâche "([^"]+)" \(([^)]+)\) est prévue pour le ([^!]+?)\.+$/gi,
    (_match, taskName: string, area: string, rawDate: string) =>
      `Don't forget: your chore "${taskName}" (${area}) is scheduled for ${formatNotificationDateToken(rawDate, true)}.`
  );

  // Restock (Inventory legacy)
  translated = translated.replace(
    /(.+) signale qu'il faut racheter\s*:\s*(.+)\.\s*C'est votre tour\s*!/gi,
    "$1 reported that restock is needed for: $2. It's your turn!"
  );

  // Peer reminders (legacy)
  translated = translated.replace(
    /(.+) vous rappelle gentiment qu'il faut acheter "([^"]+)"\./gi,
    '$1 gently reminds you to buy "$2".'
  );
  translated = translated.replace(
    /(.+) vous rappelle gentiment qu'il faut effectuer la tâche "([^"]+)"\./gi,
    '$1 gently reminds you to complete chore "$2".'
  );

  // Group events (legacy)
  translated = translated.replace(
    /Un nouveau membre a rejoint la colocation "([^"]+)"\./gi,
    'A new roommate joined the flatshare "$1".'
  );
  translated = translated.replace(
    /Vous avez été retiré de la colocation\./gi,
    'You have been removed from the flatshare.'
  );
  translated = translated.replace(
    /Vous êtes désormais le nouvel administrateur de la colocation\./gi,
    'You are now the new administrator of the flatshare.'
  );

  // Welcome / test
  translated = translated.replace(
    /Tu recevras un rappel direct quand c'est ton tour d'acheter ou de nettoyer\s*!/gi,
    'You will receive a direct reminder when it is your turn to buy or clean!'
  );
  translated = translated.replace(
    /Vous recevrez un rappel direct quand c'est votre tour d'acheter ou de nettoyer\s*!/gi,
    'You will receive a direct reminder when it is your turn to buy or clean!'
  );

  // Final pass: ensure no raw ISO YYYY-MM-DD or French month name leaks into English output
  translated = replaceIsoDateTokens(translated, true);
  translated = translateFrenchDatePhraseToEnglish(translated, true);

  return translated;
}
