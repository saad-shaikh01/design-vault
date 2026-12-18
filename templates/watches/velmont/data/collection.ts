import { url, asset } from "../../../../lib/model";
export const link = (path = "/") => url("WAT-001", path);
export const photo = (name: string) => asset("WAT-001", name + ".webp");
export const collection = [
  {
    slug: "grenat",
    name: "Grenat",
    ref: "01.RG",
    dial: "Garnet red",
    case: "Rose gold",
    strap: "Oxblood",
    price: "48,000",
    copy: "In low light, the dial is almost black. Turn your wrist and a narrow fan of red travels from the pinion to the minute track.",
  },
  {
    slug: "minuit",
    name: "Minuit",
    ref: "02.WG",
    dial: "Midnight blue",
    case: "White gold",
    strap: "Midnight",
    price: "51,000",
    copy: "White gold catches the last of the daylight along each hour marker. Against the blue dial, the moon is the only note of warm gold.",
  },
  {
    slug: "ivoire",
    name: "Ivoire",
    ref: "03.RG",
    dial: "Ivory",
    case: "Rose gold",
    strap: "Espresso",
    price: "48,000",
    copy: "A pale dial brings the engine turning into full view. The dark minute track and the shadow under each hand make this the easiest Nocturne to read in daylight.",
  },
];
export type Watch = (typeof collection)[number];
export const viewing = (watch: Watch) =>
  link("/appointment") + "?edition=" + watch.slug;
