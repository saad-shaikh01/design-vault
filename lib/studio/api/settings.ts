import { available } from "../ai";
import { apifyConfig } from "../apify";
import { getSettings } from "../messaging/settings";

/** Provider availability and sender identity reported to the UI. */
export function settingsState() {
  return {
    providers: {
      places: !!process.env.GOOGLE_PLACES_KEY,
      engines: available(),
      apify: apifyConfig(),
    },
    sender: getSettings().sender || process.env.STUDIO_SENDER || "Saad",
  };
}
