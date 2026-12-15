import { url, asset } from "../../../lib/model";
export const href = (path = "/") => url("DMA-001", path);
export const projects = [
  {
    slug: "sola",
    name: "Sola",
    category: "Fragrance",
    channel: "Paid social",
    image: asset("DMA-001", "sola.webp"),
    alt: "A deep red Sola perfume bottle on a terracotta surface",
    title: "Selling a scent through a screen.",
    result: "32%",
    metric: "lower cost per first order",
    period: "8 weeks",
    spend: "£34,000",
    problem:
      "People saved the campaign photography but rarely bought a full bottle without trying it.",
    action:
      "We put a discovery vial at the centre of the campaign. Short films paired each note with a familiar place, then offered a credit towards the full bottle.",
    evidence:
      "Cost per first order fell from £50 to £34 compared with the previous eight weeks. Sample orders count here. A lower entry price could explain much of the change.",
  },
  {
    slug: "tone",
    name: "Tone",
    category: "Home audio",
    channel: "Email strategy",
    image: asset("DMA-001", "tone.webp"),
    alt: "A cobalt Tone speaker with twin circular grilles and silver controls",
    title: "A second listen.",
    result: "18%",
    metric: "more revenue per subscriber",
    period: "6 weeks",
    spend: "£12,500",
    problem:
      "Listeners compared speaker specifications for weeks. Reminder emails answered none of their questions about living with the product.",
    action:
      "We organised the welcome series by room size. Each email showed placement, a listening distance and a short setup guide before asking for an order.",
    evidence:
      "Revenue per subscriber rose from £5.00 to £5.90 against the previous six weeks. A restock during the test may also have lifted sales.",
  },
];
