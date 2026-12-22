import { available } from "../ai";
import { apifyConfig } from "../apify";

/** Provider availability and sender identity reported to the UI. */
export function settingsState() {
  return {
    providers: {
      places: !!process.env.GOOGLE_PLACES_KEY,
      engines: available(),
      apify: apifyConfig(),
    },
    sender: process.env.STUDIO_SENDER || "Saad",
  };
}
