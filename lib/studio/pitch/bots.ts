/**
 * Link-preview fetchers, crawlers and scripted clients are not prospects.
 * Matching is by user agent only; a missing agent counts as a bot.
 * Limitation: mail security scanners that present a normal browser agent cannot be told apart.
 */
const BOT =
  /bot|crawl|spider|slurp|preview|fetch|scan|monitor|headless(?!chrome)|curl|wget|python|axios|go-http|java\/|libwww|okhttp|httpclient|node-fetch|undici|postman|whatsapp|telegram|slack|discord|skype|facebookexternalhit|embedly|quora|pinterest|vkshare|w3c_validator|lighthouse|pagespeed|chrome-lighthouse|googleimageproxy|yahoomailproxy|barracuda|proofpoint|mimecast/i;
export function isBot(userAgent: string | null | undefined) {
  const ua = (userAgent ?? "").trim();
  return ua.length < 8 || BOT.test(ua);
}
