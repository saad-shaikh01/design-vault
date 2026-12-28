/**
 * The local engine: deterministic text from templates. No network, no cost, works with every lead
 * (including leads that must never be sent to a provider). Also the fallback library for objections.
 */
import type { Language, Tone } from "./settings";
import type { ReplyLabel } from "../inbox/classify";

export type Facts = { name: string; industry: string; city: string; services: string; finding: string };

const lower = (s: string) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s).replace(/[.\s]+$/, "");
const firstService = (s: string) => s.split(/[,;\n]/)[0]?.trim() ?? "";

function focuses(f: Facts, lang: Language) {
  const out: string[] = [];
  if (f.finding) out.push(lower(f.finding));
  const service = firstService(f.services);
  if (service)
    out.push(
      lang === "ur"
        ? `آپ کی ${service} کی خدمات آن لائن مزید نمایاں ہو سکتی ہیں`
        : lang === "mixed"
          ? `aap ki ${service} ki services online mazeed nazar aa sakti hain`
          : `your ${service} could be easier to find online`,
    );
  out.push(
    lang === "ur"
      ? "آپ کا کاروبار آن لائن مزید گاہکوں تک پہنچ سکتا ہے"
      : lang === "mixed"
        ? "aap ka business online mazeed customers tak pahunch sakta hai"
        : f.city
          ? `more ${f.city} customers could find you online`
          : "more customers could find you online",
  );
  return out;
}

const lineTemplates: Record<Language, Record<Tone, (n: string, x: string) => string>> = {
  en: {
    formal: (n, x) => `I reviewed the website of ${n} and noted that ${x}.`,
    friendly: (n, x) => `I had a quick look at ${n}'s website and noticed that ${x}.`,
    short: (n, x) => `Quick note on ${n}'s website: ${x}.`,
  },
  ur: {
    formal: (n, x) => `میں نے ${n} کی ویب سائٹ کا جائزہ لیا اور دیکھا کہ ${x}۔`,
    friendly: (n, x) => `میں نے ${n} کی ویب سائٹ پر ایک نظر ڈالی اور مجھے لگا کہ ${x}۔`,
    short: (n, x) => `${n} کی ویب سائٹ کے بارے میں ایک مختصر بات: ${x}۔`,
  },
  mixed: {
    formal: (n, x) => `Maine ${n} ki website ka jaiza liya aur dekha ke ${x}.`,
    friendly: (n, x) => `Maine ${n} ki website par nazar dali aur mujhe laga ke ${x}.`,
    short: (n, x) => `${n} ki website ke baare mein ek chhoti baat: ${x}.`,
  },
};

export function localFirstLines(f: Facts, tone: Tone, lang: Language) {
  return focuses(f, lang)
    .slice(0, 3)
    .map((x) => lineTemplates[lang][tone](f.name, x));
}

const subjectTemplates: Record<Language, Record<Tone, ((n: string) => string)[]>> = {
  en: {
    formal: [(n) => `Website review for ${n}`, (n) => `Regarding the ${n} website`, (n) => `A proposal for ${n}`],
    friendly: [(n) => `A quick idea for ${n}`, (n) => `${n}: your website`, (n) => `Question about ${n}'s website`],
    short: [(n) => `${n} website`, () => "Quick idea", () => "Your website?"],
  },
  ur: {
    formal: [(n) => `${n} کی ویب سائٹ کا جائزہ`, (n) => `${n} کی ویب سائٹ کے بارے میں`, (n) => `${n} کے لیے تجویز`],
    friendly: [(n) => `${n} کے لیے ایک آئیڈیا`, (n) => `${n}: آپ کی ویب سائٹ`, (n) => `${n} کی ویب سائٹ کے بارے میں سوال`],
    short: [(n) => `${n} ویب سائٹ`, () => "ایک آئیڈیا", () => "آپ کی ویب سائٹ؟"],
  },
  mixed: {
    formal: [(n) => `${n} ki website ka jaiza`, (n) => `${n} website ke mutaliq`, (n) => `${n} ke liye proposal`],
    friendly: [(n) => `${n} ke liye ek idea`, (n) => `${n}: aap ki website`, (n) => `${n} ki website ka sawal`],
    short: [(n) => `${n} website`, () => "Ek idea", () => "Aap ki website?"],
  },
};
export const localSubjects = (name: string, tone: Tone, lang: Language) =>
  subjectTemplates[lang][tone].map((t) => t(name).slice(0, 90));

type L3<T> = Record<Language, T>;
export const OBJECTIONS: { id: string; title: string; text: L3<string> }[] = [
  {
    id: "have-website",
    title: "“We already have a website”",
    text: {
      en: "That's great, and I'm not suggesting you start over. I only noticed a couple of things on the current site that may be costing you enquiries. Would it help if I sent a short list so you can judge for yourself?",
      ur: "یہ اچھی بات ہے، اور میں نئی شروعات کا نہیں کہہ رہا۔ مجھے موجودہ سائٹ پر چند چیزیں نظر آئیں جن سے شاید آپ کے آرڈرز یا انکوائریز کم ہو رہی ہیں۔ کیا میں مختصر فہرست بھیج دوں تاکہ آپ خود دیکھ لیں؟",
      mixed: "Yeh achi baat hai, aur main naye sire se shuru karne ko nahi keh raha. Mujhe maujooda site par chand cheezein nazar aayin jin se shayad enquiries kam ho rahi hain. Kya main chhoti si list bhej doon taake aap khud dekh lein?",
    },
  },
  {
    id: "too-expensive",
    title: "“It's too expensive”",
    text: {
      en: "Understood. Budget matters. I can scope a smaller starter option that covers only what brings you customers first, and we can add the rest later. Would you like me to outline that?",
      ur: "سمجھ گیا، بجٹ اہم ہے۔ میں ایک چھوٹا ابتدائی پیکج تجویز کر سکتا ہوں جس میں صرف وہ چیزیں ہوں جو سب سے پہلے گاہک لاتی ہیں، باقی بعد میں شامل ہو سکتا ہے۔ کیا میں اس کا خاکہ بھیج دوں؟",
      mixed: "Samajh gaya, budget ahem hai. Main ek chhota starter option bana sakta hoon jis mein sirf wohi cheezein hon jo pehle customers laati hain, baqi baad mein add ho sakta hai. Kya main uska outline bhej doon?",
    },
  },
  {
    id: "send-details",
    title: "“Send me details”",
    text: {
      en: "Of course. To keep it useful, could you tell me the one thing you most want the website to do (more calls, bookings or orders)? I'll send details that match that.",
      ur: "ضرور۔ تاکہ تفصیل کارآمد ہو، بتائیں کہ آپ ویب سائٹ سے سب سے زیادہ کیا چاہتے ہیں (زیادہ کالز، بکنگ یا آرڈرز)؟ میں اسی کے مطابق تفصیل بھیجوں گا۔",
      mixed: "Zaroor. Taake details kaam ki hon, bata dein ke aap website se sab se zyada kya chahte hain (zyada calls, bookings ya orders)? Main usi ke mutabiq details bhejta hoon.",
    },
  },
];

const drafts: Partial<Record<ReplyLabel, L3<string>>> = {
  interested: {
    en: "Thank you for getting back to me. I'd be glad to walk you through it. Would a short call or a message thread suit you better, and what time works this week?",
    ur: "جواب دینے کا شکریہ۔ میں خوشی سے تفصیل بتاؤں گا۔ مختصر کال بہتر رہے گی یا پیغامات؟ اور اس ہفتے کون سا وقت مناسب ہے؟",
    mixed: "Jawab dene ka shukriya. Main khushi se details bataunga. Chhoti call behtar rahegi ya messages, aur is hafte kaunsa waqt theek hai?",
  },
  question: {
    en: "Good question, and thanks for asking. Here is a short answer: [add your answer]. If it helps, I can also send a few examples. What matters most to you?",
    ur: "اچھا سوال ہے، پوچھنے کا شکریہ۔ مختصر جواب یہ ہے: [اپنا جواب لکھیں]۔ اگر مفید ہو تو میں چند مثالیں بھی بھیج سکتا ہوں۔ آپ کے لیے سب سے اہم کیا ہے؟",
    mixed: "Achha sawal hai, poochne ka shukriya. Mukhtasar jawab yeh hai: [apna jawab likhein]. Agar mufeed ho to chand examples bhi bhej sakta hoon. Aap ke liye sab se ahem kya hai?",
  },
  not_now: {
    en: "No problem at all, and thanks for letting me know. I'll check back in a couple of months. If things change sooner, just reply here.",
    ur: "کوئی بات نہیں، بتانے کا شکریہ۔ میں چند ماہ بعد دوبارہ رابطہ کروں گا۔ اگر پہلے ضرورت ہو تو یہیں جواب دے دیں۔",
    mixed: "Koi baat nahi, batane ka shukriya. Main chand mahine baad dobara rabta karunga. Agar pehle zaroorat ho to yahin reply kar dein.",
  },
  not_interested: {
    en: "Understood, thank you for the honest reply. I won't follow up. Wishing you and the business all the best.",
    ur: "سمجھ گیا، صاف جواب کا شکریہ۔ میں دوبارہ رابطہ نہیں کروں گا۔ آپ اور آپ کے کاروبار کے لیے نیک تمنائیں۔",
    mixed: "Samajh gaya, saaf jawab ka shukriya. Main dobara rabta nahi karunga. Aap aur aap ke business ke liye nek khwahishat.",
  },
  other: {
    en: "Thanks for your reply. Could you tell me a little more about what you have in mind? I'll make sure my answer is useful.",
    ur: "جواب کا شکریہ۔ کیا آپ تھوڑا مزید بتا سکتے ہیں کہ آپ کے ذہن میں کیا ہے؟ میں مفید جواب دوں گا۔",
    mixed: "Jawab ka shukriya. Kya aap thoda mazeed bata sakte hain ke aap ke zehan mein kya hai? Main mufeed jawab dunga.",
  },
};

const firstSentence = (t: string) => t.split(/(?<=[.؟۔?!])\s/)[0] ?? t;
/** Reply drafts per label. Opt-outs and out-of-office replies get no draft: the owner acts on them elsewhere. */
export function localReplyDrafts(label: ReplyLabel, tone: Tone, lang: Language) {
  const set = drafts[label];
  if (!set) return [];
  const full = set[lang];
  return tone === "short" ? [firstSentence(full)] : [full];
}

const slow = (n: number) => (n < 50 ? "slow" : n < 90 ? "average" : "fast");
/** Plain-language owner summary and a client-safe version without scores or internal notes. */
export function localAuditSummary(
  a: { name: string; findings: string[]; mobile?: number; desktop?: number },
  lang: Language,
) {
  const top = a.findings.slice(0, 4);
  const speed = a.mobile != null ? slow(a.mobile) : "";
  if (lang === "en") {
    return {
      owner: `${a.name}: ${top.length} issue${top.length === 1 ? "" : "s"} found${speed ? `; the mobile site feels ${speed}` : ""}. ${top.length ? "Main points: " + top.join("; ") + "." : "No specific issues were recorded."}`.slice(0, 900),
      client: `We took a look at your website and found ${top.length ? "a few things that could help more customers contact you" : "nothing urgent"}${top.length ? ": " + top.map(lower).join("; ") : ""}. These are usually quick to improve.`.slice(0, 700),
    };
  }
  if (lang === "ur")
    return {
      owner: `${a.name}: ${top.length} مسائل ملے۔ ${top.length ? "اہم نکات: " + top.join("؛ ") : "کوئی خاص مسئلہ درج نہیں۔"}`.slice(0, 900),
      client: `ہم نے آپ کی ویب سائٹ دیکھی${top.length ? " اور چند ایسی باتیں ملیں جن کو بہتر بنا کر زیادہ گاہک رابطہ کر سکتے ہیں: " + top.map(lower).join("؛ ") : "، کوئی فوری مسئلہ نہیں ملا"}۔ انہیں عموماً جلد بہتر کیا جا سکتا ہے۔`.slice(0, 700),
    };
  return {
    owner: `${a.name}: ${top.length} issues mile. ${top.length ? "Ahem points: " + top.join("; ") : "Koi khaas masla darj nahi."}`.slice(0, 900),
    client: `Humne aap ki website dekhi${top.length ? " aur chand cheezein milin jinhein behtar bana kar zyada customers rabta kar sakte hain: " + top.map(lower).join("; ") : ", koi foori masla nahi mila"}. Inhein aam taur par jaldi behtar kiya ja sakta hai.`.slice(0, 700),
  };
}
