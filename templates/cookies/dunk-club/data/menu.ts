import { asset, url } from "../../../../lib/model";
export const link = (path = "") => url("COO-001", "/" + path);
export const art = (name: string) => asset("COO-001", name + ".webp");
export const flavors = [
  {
    key: "gold",
    name: "Golden Hour",
    note: "Brown butter · Sea salt",
    text: "The first bite cracks. The middle pulls. Brown butter and a pinch of flaky salt keep the dark chocolate in check.",
    pair: "Cold whole milk",
    color: "#ffcc38",
  },
  {
    key: "dark",
    name: "Blackout",
    note: "Dark cocoa · Chocolate",
    text: "A brownie in cookie clothing. Black cocoa brings a little bite to a soft center packed with pools of chocolate.",
    pair: "A short espresso",
    color: "#f6a0b5",
  },
  {
    key: "green",
    name: "Pistachio Pop",
    note: "Pistachio · White chocolate",
    text: "Roasted pistachios cut through sweet white chocolate. The green bits go all the way through.",
    pair: "Iced matcha",
    color: "#bddc91",
  },
];
