import { reserve } from "./usage";
import { z } from "zod";
import { profile } from "./model";
export function csv(source: string) {
  const rows: string[][] = [];
  let row: string[] = [],
    field = "",
    quoted = false;
  for (let i = 0; i <= source.length; i++) {
    const c = source[i] ?? "\n";
    if (c === '"') {
      if (quoted && source[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && (c === "," || c === "\n")) {
      row.push(field.trim());
      field = "";
      if (c === "\n") {
        if (row.some(Boolean)) rows.push(row);
        row = [];
      }
    } else field += c;
  }
  if (quoted) throw Error("Unclosed CSV quote");
  const keys = rows
    .shift()
    ?.map((k) => k.toLowerCase().replace(/^business[ _]name$/, "name"));
  if (!keys?.includes("name") || !rows.length || rows.length > 500)
    throw Error("Include a name column and 1–500 businesses");
  return rows.map((r, i) => {
    const item = profile.safeParse({
      source: "CSV",
      ...Object.fromEntries(keys.flatMap((k, j) => (r[j] ? [[k, r[j]]] : []))),
    });
    if (r.length !== keys.length || !item.success)
      throw Error(
        "Check CSV record " +
          (i + 2) +
          (item.success
            ? " column count"
            : " field " + item.error.issues[0].path.join(".")),
      );
    return item.data;
  });
}
const query = z.object({
  industry: z.string().trim().min(1).max(80),
  city: z.string().trim().min(1).max(120),
  rating: z.coerce.number().min(0).max(5),
  reviews: z.coerce.number().min(0),
  missing: z.boolean(),
});
export async function discover(data: unknown) {
  const key = process.env.GOOGLE_PLACES_KEY;
  if (!key) throw Error("Configure GOOGLE_PLACES_KEY or import a CSV");
  const q = query.parse(data);
  const done = reserve("places");
  const res = await fetch(
    "https://places.googleapis.com/v1/places:searchText",
    {
      method: "POST",
      signal: AbortSignal.timeout(15000),
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": key,
        "X-Goog-FieldMask":
          "places.id,places.displayName,places.formattedAddress,places.googleMapsUri,places.websiteUri,places.nationalPhoneNumber,places.rating,places.userRatingCount,places.businessStatus",
      },
      body: JSON.stringify({
        textQuery: q.industry + " in " + q.city,
        pageSize: 20,
      }),
    },
  );
  if (!res.ok)
    throw Error(
      "Places search failed (" +
        res.status +
        "). Check billing and key restrictions.",
    );
  done();
  const { places = [] } = (await res.json()) as {
    places?: {
      id: string;
      displayName: { text: string };
      googleMapsUri: string;
      websiteUri?: string;
      formattedAddress: string;
      nationalPhoneNumber?: string;
      rating?: number;
      userRatingCount?: number;
      businessStatus?: string;
    }[];
  };
  return places
    .filter((p) => !p.businessStatus || p.businessStatus === "OPERATIONAL")
    .map((p) => ({
      ...profile.parse({
        placeId: p.id,
        name: p.displayName.text,
        industry: q.industry,
        city: q.city,
        website: p.websiteUri,
        phone: p.nationalPhoneNumber,
        rating: p.rating,
        reviews: p.userRatingCount,
        source: "Google Maps",
      }),
      address: p.formattedAddress,
      map: p.googleMapsUri,
    }))
    .filter(
      (p) =>
        p.reviews >= q.reviews &&
        p.rating >= q.rating &&
        (!q.missing || !p.website),
    );
}
