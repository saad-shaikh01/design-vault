/**
 * Rule-based reply classification. It only SUGGESTS: the owner confirms every suppression and stage move.
 * Opt-out detection is deliberately generous (a false alarm costs one click, a miss costs a complaint):
 * any opt-out phrase anywhere in the text counts, in English, Spanish, French, German, Italian, Portuguese,
 * Dutch, Turkish, Russian, Arabic, Urdu and Hindi (native script and romanised Urdu/Hindi).
 */
import type { Lead } from "../model";

export type ReplyLabel =
  | "opt_out"
  | "out_of_office"
  | "not_interested"
  | "not_now"
  | "interested"
  | "question"
  | "other";

export type Classification = {
  label: ReplyLabel;
  /** Any opt-out phrase was found. Always shown first and cancels what is queued. */
  optOut: boolean;
  /** The whole message is just an opt-out keyword ("STOP"): safe to honour automatically. */
  bareOptOut: boolean;
  /** The first phrase that matched, for the owner to see why. */
  matched: string;
  /** Stage the owner probably wants. Never applied without a click. */
  suggestedStage: Lead["stage"] | null;
  meeting: boolean;
};

/** Lower case, canonical forms, no accents or combining marks (so "désabonner" and "desabonner" agree). */
export function normalise(text: string) {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed]/g, "")
    .replace(/[\u2018\u2019\u02bc`´]/g, "'")
    .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, "")
    .toLowerCase()
    .replace(/ß/g, "ss")
    .replace(/ı/g, "i")
    .replace(/\s+/g, " ")
    .trim();
}

const OPT_OUT = [
  // English
  "stop", "unsubscribe", "un subscribe", "opt out", "opt-out", "optout", "remove me", "remove my", "take me off",
  "delete my", "do not contact", "don't contact", "dont contact", "do not email", "don't email", "dont email",
  "do not message", "don't message", "dont message", "do not call", "don't call", "dont call", "no more emails",
  "no more email", "no more messages", "no more texts", "leave me alone", "no thanks", "no thank you", "never contact",
  "cease and desist", "cease contact", "gdpr", "report you", "reported as spam", "this is spam", "mark you as spam",
  "off your list", "off this list", "remove from your list", "remove from list", "not interested ever",
  // Spanish
  "darme de baja", "dame de baja", "dar de baja", "baja", "no me contacten", "no me contacte", "no me escriban",
  "no me escriba", "no gracias", "no molesten", "dejen de", "deja de escribir", "cancelar suscripcion",
  "cancelar la suscripcion", "no quiero recibir", "eliminen mis datos", "elimina mis datos", "borra mis datos",
  // French
  "desabonner", "desabonnez", "desinscri", "se desinscrire", "arretez", "arrete de", "ne me contactez", "ne me contacte",
  "ne plus me contacter", "non merci", "supprimez mes", "retirez moi", "retirez-moi", "ne m'ecrivez plus",
  // German
  "abmelden", "abbestellen", "austragen", "keine e-mails mehr", "keine emails mehr", "keine mails mehr",
  "nicht mehr kontaktieren", "kontaktieren sie mich nicht", "nein danke", "loschen sie meine", "loeschen sie meine",
  "horen sie auf", "hoeren sie auf", "bitte entfernen",
  // Italian
  "annulla iscrizione", "annullare l'iscrizione", "cancellami", "disiscrivi", "non contattarmi", "non contattatemi",
  "no grazie", "rimuovimi", "smettete di",
  // Portuguese
  "cancelar inscricao", "cancelar a inscricao", "remover meu", "me remova", "nao quero receber", "nao me contate",
  "nao me contacte", "nao obrigado", "nao, obrigado", "pare de", "parem de",
  // Dutch
  "afmelden", "uitschrijven", "nee bedankt", "nee, bedankt", "verwijder mij", "stuur mij geen",
  // Turkish
  "abonelikten cik", "abonelikten cikmak", "bana yazma", "bana mail atma", "istemiyorum", "rahatsiz etmeyin",
  // Russian
  "отписаться", "отпишите", "не пишите", "не звоните", "остановите", "нет спасибо", "нет, спасибо", "удалите меня",
  // Arabic
  "الغاء الاشتراك", "إلغاء الاشتراك", "توقف", "لا تراسلني", "لا تتصل", "لا شكرا", "لا شكراً", "احذفني", "ازلني",
  // Urdu (script)
  "بند کریں", "بند کرو", "مت بھیجیں", "مت بھیجو", "نہیں چاہیے", "رابطہ نہ کریں", "ان سبسکرائب",
  // Hindi (script)
  "बंद करो", "बंद करें", "मत भेजो", "मत भेजें", "नहीं चाहिए", "सदस्यता रद्द", "अनसब्सक्राइब",
  // romanised Urdu / Hindi
  "mat bhejo", "mat bhejein", "mat bhejen", "band karo", "band kijiye", "band kar do", "nahi chahiye", "nahin chahiye",
  "mujhe mat", "na karen", "na karein", "na bhejen", "tang mat", "hata do", "hataiye", "rabta na", "contact mat",
  "unsubscribe kar", "remove kar",
].map((p) => normalise(p));

/** Whole-message keywords: honoured without asking when they arrive by an automated source. */
const BARE = new Set(
  [
    "stop", "stop all", "stop please", "please stop", "unsubscribe", "unsub", "cancel", "quit", "end", "optout", "opt out",
    "remove", "remove me", "baja", "parar", "para", "stopp", "arret", "arretez", "abmelden", "stoppen", "basta", "pare",
    "توقف", "стоп", "dur", "band karo", "mat bhejo", "no more", "no thanks", "no thank you",
  ].map((p) => normalise(p)),
);

const isWordChar = /[\p{L}\p{N}\p{M}_]/u;
/** Stems that are meant to match the start of longer words (désinscription, désabonnement). */
const STEMS = new Set(["desinscri", "desabonn"]);
/** Phrase match that respects word boundaries ("stop" must not match "stopover"). */
function includesPhrase(haystack: string, phrase: string) {
  let from = 0;
  for (;;) {
    const at = haystack.indexOf(phrase, from);
    if (at < 0) return false;
    const before = at === 0 ? "" : haystack[at - 1];
    const after = haystack[at + phrase.length] ?? "";
    const leftOk = !before || !isWordChar.test(before);
    const rightOk = !after || !isWordChar.test(after) || STEMS.has(phrase);
    if (leftOk && rightOk) return true;
    from = at + 1;
  }
}

const OOO = [
  /out of (the )?office/, /automatic reply/, /auto[- ]?reply/, /autoreply/, /away from (my |the )?(desk|office|email)/,
  /on (annual |maternity |paternity |sick )?leave/, /on vacation/, /on holiday/, /currently (out|away|travell?ing)/,
  /will (be )?(back|return|respond|reply) (on|in|after|from|when)/, /limited access to (my )?email/,
  /fuera de la oficina/, /respuesta automatica/, /absent du bureau/, /reponse automatique/, /abwesenheitsnotiz/,
  /automatische antwort/, /nicht im buro/, /ausser haus/, /risposta automatica/, /resposta automatica/,
  /ردّ تلقائي|رد تلقائي|خارج المكتب/u,
];
const NOT_INTERESTED = [
  /not interested/, /no interest/, /not for us/, /not a fit/, /we('| a)re all set/, /already (have|got|work with|using)/,
  /(don't|do not|dont) need/, /no need/, /pass on this/, /not looking/, /no longer (need|looking|interested)/, /not relevant/,
  /we('| a)re (good|fine|happy) (with|as)/, /not (at all )?required/, /no budget/, /can't afford/, /too expensive/,
  /no me interesa/, /pas interesse/, /kein interesse/, /non mi interessa/, /nao tenho interesse/, /nahi chahiye/,
];
const NOT_NOW = [
  /not now/, /maybe later/, /later this/, /next (week|month|quarter|year)/, /circle back/, /in (a )?few (weeks|months)/,
  /(busy|swamped) (right now|at the moment|this)/, /(call|contact|reach out|email|message|ping) me (in|after|next|again)/,
  /get back to you/, /after (the )?(holidays|summer|eid|ramadan|christmas|new year)/, /not (a good time|ready yet|yet)/,
  /bad timing/, /revisit (this|later)/, /touch base (later|in)/,
];
const MEETING = [
  /let'?s (talk|chat|meet|speak|hop on|schedule|set up)/, /schedule (a |the )?(call|meeting|demo|chat)/,
  /book (a |the )?(call|meeting|demo|slot)/, /set up (a |the )?(call|meeting)/, /\b(call|ring|phone) me\b/, /free (on|at|tomorrow|today)/,
  /available (on|at|tomorrow|today|this)/, /when can we (talk|meet|speak|chat)/, /can we (talk|meet|speak|jump)/, /come (by|over|in)\b/,
  /\bmeeting\b/, /\bzoom\b/, /google meet/,
];
const INTERESTED = [
  /interested/, /sounds (good|great|interesting)/, /looks (good|great|nice|interesting)/, /love (it|this)/,
  /send (me )?(more|the )?(details|info|information|pricing|prices|a quote|the proposal|a proposal)/, /how much/,
  /what('?s| is| are) (the )?(price|cost|pricing|rate|fees?)/, /\b(pricing|quote|proposal)\b/, /^yes\b/, /\byes[ ,.!]*(please)?\b/,
  /\bkeen\b/, /tell me more/, /go ahead/, /i('| a)?m in\b/, /nice work/, /like (it|this|the)/, /impressed/,
];

/** Classifies one inbound text. `autoReply` is true when the message headers say it was machine-generated. */
export function classifyReply(text: string, opts: { autoReply?: boolean } = {}): Classification {
  const raw = text ?? "";
  const n = normalise(raw);
  const base = { optOut: false, bareOptOut: false, matched: "", suggestedStage: null, meeting: false };
  if (opts.autoReply || OOO.some((r) => r.test(n) || r.test(raw)))
    return { ...base, label: "out_of_office" };

  const trimmed = n.replace(/[^\p{L}\p{N}' ]+/gu, " ").replace(/\s+/g, " ").trim();
  const hit = OPT_OUT.find((p) => includesPhrase(n, p)) ?? OPT_OUT.find((p) => includesPhrase(trimmed, p));
  if (hit || BARE.has(trimmed))
    return {
      ...base,
      label: "opt_out",
      optOut: true,
      bareOptOut: BARE.has(trimmed),
      matched: hit ?? trimmed,
    };

  if (NOT_INTERESTED.some((r) => r.test(n))) return { ...base, label: "not_interested", suggestedStage: "Lost" };
  if (NOT_NOW.some((r) => r.test(n))) return { ...base, label: "not_now" };
  const meeting = MEETING.some((r) => r.test(n));
  if (meeting) return { ...base, label: "interested", meeting: true, suggestedStage: "Meeting" };
  if (INTERESTED.some((r) => r.test(n))) return { ...base, label: "interested", suggestedStage: "Interested" };
  if (/\?|؟/.test(raw) || /^(who|what|how|why|when|where|which|can you|could you|do you|does|is it|are you|will you)\b/.test(n))
    return { ...base, label: "question" };
  return { ...base, label: "other" };
}

export const LABELS: Record<ReplyLabel, string> = {
  opt_out: "Opt-out",
  out_of_office: "Out of office",
  not_interested: "Not interested",
  not_now: "Not now",
  interested: "Interested",
  question: "Question",
  other: "Reply",
};
