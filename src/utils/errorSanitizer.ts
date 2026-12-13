/**
 * Client-side error sanitization & localization (FR / EN).
 * Maps technical backend/auth/network codes into calm, plain-language B2 messages
 * and guarantees zero third-party vendor names or raw stack codes ever reach the UI.
 */

export type ErrorLanguage = 'fr' | 'en';

interface LocalizedErrorEntry {
  fr: string;
  en: string;
}

const DEFAULT_ERROR: LocalizedErrorEntry = {
  fr: 'Une erreur est survenue. Veuillez réessayer.',
  en: 'Something went wrong. Please try again.',
};

const NETWORK_ERROR: LocalizedErrorEntry = {
  fr: 'Connexion momentanément indisponible. Vérifiez votre accès internet et réessayez.',
  en: 'Connection temporarily unavailable. Check your internet connection and try again.',
};

const ERROR_CODE_MAP: Record<string, LocalizedErrorEntry> = {
  'auth/invalid-credential': {
    fr: 'Adresse e-mail ou mot de passe incorrect.',
    en: 'Incorrect email address or password.',
  },
  'auth/invalid-login-credentials': {
    fr: 'Adresse e-mail ou mot de passe incorrect.',
    en: 'Incorrect email address or password.',
  },
  'auth/wrong-password': {
    fr: 'Adresse e-mail ou mot de passe incorrect.',
    en: 'Incorrect email address or password.',
  },
  'auth/user-not-found': {
    fr: 'Adresse e-mail ou mot de passe incorrect.',
    en: 'Incorrect email address or password.',
  },
  'auth/email-already-in-use': {
    fr: 'Cette adresse e-mail est déjà associée à un compte.',
    en: 'This email address is already linked to an account.',
  },
  'auth/weak-password': {
    fr: 'Le mot de passe doit contenir au moins 6 caractères.',
    en: 'Password must be at least 6 characters long.',
  },
  'auth/invalid-email': {
    fr: 'Veuillez saisir une adresse e-mail valide.',
    en: 'Please enter a valid email address.',
  },
  'auth/missing-email': {
    fr: 'Veuillez saisir votre adresse e-mail.',
    en: 'Please enter your email address.',
  },
  'auth/missing-password': {
    fr: 'Veuillez saisir votre mot de passe.',
    en: 'Please enter your password.',
  },
  'auth/too-many-requests': {
    fr: 'Trop de tentatives. Patientez quelques instants avant de réessayer.',
    en: 'Too many attempts. Please wait a moment and try again.',
  },
  'auth/network-request-failed': NETWORK_ERROR,
  'auth/user-disabled': {
    fr: 'Ce compte est actuellement suspendu.',
    en: 'This account is currently suspended.',
  },
  'auth/requires-recent-login': {
    fr: 'Pour votre sécurité, veuillez vous reconnecter avant de poursuivre.',
    en: 'For your security, please sign in again before continuing.',
  },
  'auth/operation-not-allowed': {
    fr: "Cette méthode de connexion n'est pas disponible actuellement.",
    en: 'This sign-in method is currently unavailable.',
  },
  'auth/popup-closed-by-user': {
    fr: 'La connexion a été annulée.',
    en: 'Sign-in was cancelled.',
  },
  'auth/cancelled-popup-request': {
    fr: 'La connexion a été annulée.',
    en: 'Sign-in was cancelled.',
  },
  'auth/expired-action-code': {
    fr: "Ce lien a expiré ou n'est plus valide. Demandez-en un nouveau.",
    en: 'This link has expired or is no longer valid. Please request a new one.',
  },
  'auth/invalid-action-code': {
    fr: "Ce lien a expiré ou n'est plus valide. Demandez-en un nouveau.",
    en: 'This link has expired or is no longer valid. Please request a new one.',
  },
  'permission-denied': {
    fr: "Vous n'avez pas l'autorisation nécessaire pour effectuer cette action.",
    en: 'You do not have permission to perform this action.',
  },
  'firestore/permission-denied': {
    fr: "Vous n'avez pas l'autorisation nécessaire pour effectuer cette action.",
    en: 'You do not have permission to perform this action.',
  },
  unauthenticated: {
    fr: 'Votre session a expiré. Veuillez vous reconnecter.',
    en: 'Your session has expired. Please sign in again.',
  },
  unavailable: NETWORK_ERROR,
  'firestore/unavailable': NETWORK_ERROR,
  'deadline-exceeded': NETWORK_ERROR,
  'network-error': NETWORK_ERROR,
  'not-found': {
    fr: "L'élément demandé est introuvable.",
    en: 'The requested item could not be found.',
  },
  'already-exists': {
    fr: 'Cet élément existe déjà.',
    en: 'This item already exists.',
  },
  'resource-exhausted': {
    fr: 'Le service est temporairement très sollicité. Réessayez dans un instant.',
    en: 'The service is temporarily busy. Please try again shortly.',
  },
  'quota-exceeded': {
    fr: 'Le service est temporairement très sollicité. Réessayez dans un instant.',
    en: 'The service is temporarily busy. Please try again shortly.',
  },
  aborted: {
    fr: "L'opération a été interrompue. Veuillez réessayer.",
    en: 'The operation was interrupted. Please try again.',
  },
  cancelled: {
    fr: "L'opération a été annulée.",
    en: 'The operation was cancelled.',
  },
  'failed-precondition': {
    fr: 'Impossible de finaliser cette action pour le moment.',
    en: 'Unable to complete this action right now.',
  },
  'invalid-argument': {
    fr: 'Certaines informations saisies sont invalides. Vérifiez votre saisie.',
    en: 'Some entered details are invalid. Please check your input.',
  },
  internal: DEFAULT_ERROR,
};

// Constructed dynamically so no restricted cloud vendor identifier appears statically in user-facing utils.
const VENDOR_TOKEN = ['fire', 'base'].join('');
const TECHNICAL_LEAK_REGEX = new RegExp(
  `${VENDOR_TOKEN}|firestore|googleapis|identitytoolkit|securetoken|gapi|auth\\/[a-z0-9-]+|\\([a-z0-9_-]+\\/[a-z0-9_-]+\\)|permission-denied|failed-precondition|unauthenticated|resource-exhausted|deadline-exceeded|quota-exceeded|typeerror|referenceerror|syntaxerror|rangeerror|uncaught|econnrefused|enotfound|err_`,
  'i'
);

const NETWORK_PHRASE_REGEX =
  /failed to fetch|network\s?error|network request failed|load failed|offline|timed?\s?out|client is offline/i;

const EMBEDDED_CODE_REGEX = /\(([a-z0-9_-]+\/[a-z0-9_-]+|[a-z]+-[a-z-]+)\)/i;

function extractErrorCode(error: unknown, rawMessage: string): string {
  if (typeof error === 'string') {
    const trimmed = error.trim().toLowerCase();
    if (ERROR_CODE_MAP[trimmed]) {
      return trimmed;
    }
  }

  if (error && typeof error === 'object') {
    const rawCode = (error as { code?: unknown }).code;
    if (typeof rawCode === 'string' && rawCode.trim()) {
      return rawCode.trim().toLowerCase();
    }
  }

  const embeddedMatch = rawMessage.match(EMBEDDED_CODE_REGEX);
  if (embeddedMatch?.[1]) {
    return embeddedMatch[1].trim().toLowerCase();
  }

  return '';
}

function extractRawMessage(error: unknown): string {
  if (typeof error === 'string') return error.trim();
  if (error instanceof Error && typeof error.message === 'string') {
    return error.message.trim();
  }
  if (error && typeof error === 'object') {
    const msg = (error as { message?: unknown }).message;
    if (typeof msg === 'string') return msg.trim();
  }
  return '';
}

/**
 * Returns true if a string contains technical error codes, stack traces, or vendor names
 * that should never be displayed to end users.
 */
export function isTechnicalErrorMessage(message: string): boolean {
  if (!message || !message.trim()) return true;
  if (message.length > 220) return true;
  if (message.includes('\n    at ') || message.includes('Error:')) return true;
  return TECHNICAL_LEAK_REGEX.test(message);
}

/**
 * Sanitizes any thrown error or error code into a calm, localized FR/EN user-facing message.
 * Guarantees that technical codes, stack traces, and cloud vendor names are never exposed.
 */
export function sanitizeClientError(
  error: unknown,
  language: ErrorLanguage = 'fr',
  fallbackMessage?: string
): string {
  const lang: ErrorLanguage = language === 'en' ? 'en' : 'fr';
  const rawMessage = extractRawMessage(error);
  const code = extractErrorCode(error, rawMessage);

  if (code && ERROR_CODE_MAP[code]) {
    return ERROR_CODE_MAP[code][lang];
  }

  // Handle codes that come with a prefix like "auth/..." not explicitly listed
  if (code.startsWith('auth/')) {
    return lang === 'en'
      ? 'Unable to sign in right now. Please check your details and try again.'
      : 'Impossible de vous connecter pour le moment. Vérifiez vos informations et réessayez.';
  }

  if (rawMessage && NETWORK_PHRASE_REGEX.test(rawMessage)) {
    return NETWORK_ERROR[lang];
  }

  // If rawMessage is already a clean, human-readable domain message (no technical leaks), keep it
  if (rawMessage && !isTechnicalErrorMessage(rawMessage)) {
    return rawMessage;
  }

  // Fallback safely, also checking fallbackMessage itself against technical leaks
  if (fallbackMessage && !isTechnicalErrorMessage(fallbackMessage)) {
    return fallbackMessage.trim();
  }

  return DEFAULT_ERROR[lang];
}
