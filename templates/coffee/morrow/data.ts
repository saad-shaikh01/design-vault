import { asset, url } from "../../../lib/model";
export const link = (path = "") => url("COF-001", "/" + path);
export const art = (key: string) => asset("COF-001", key + ".webp");
export const coffees = [
  {
    key: "dawn",
    name: "Dawn",
    origin: "Yirgacheffe, Ethiopia",
    notes: "Peach · Jasmine · Honey",
    roast: "Light",
    price: 22,
    process: "Washed",
    brew: "Pour-over",
    story:
      "A floral first sip gives way to ripe peach as the cup cools. Drink it black to catch the honey finish.",
  },
  {
    key: "noon",
    name: "Noon",
    origin: "Huila, Colombia",
    notes: "Cherry · Toffee · Almond",
    roast: "Medium",
    price: 19,
    process: "Honey",
    brew: "Filter",
    story:
      "Red cherry brings a gentle tang to a round, toffee-sweet cup. A little milk brings out the toasted almond.",
  },
  {
    key: "dusk",
    name: "Dusk",
    origin: "Cerrado, Brazil",
    notes: "Cocoa · Fig · Molasses",
    roast: "Dark",
    price: 18,
    process: "Natural",
    brew: "French press",
    story:
      "A slow, deep roast gives this coffee its velvet body. Try it with steamed milk for a bittersweet chocolate finish.",
  },
];
