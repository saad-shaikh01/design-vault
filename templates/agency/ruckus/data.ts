import { url } from "../../../lib/model";
export const link = (path = "/") => url("DMA-002", path);
export const cases = [
  {
    name: "Stride",
    tag: "Sport",
    alt: "A sprinter in mirrored glasses lunges through orange",
    line: "Chase the last train.",
    goal: "Stride’s first night running frame needed a reason to exist beyond race day. We followed London runners who train on the way home.",
    idea: "Six crews ran the final stretch of their commute. A glasses-mounted camera caught the changing light between station and doorstep.",
    media:
      "We cut six-second route films for Reels and matched station posters to local club nights. Each QR led to a crew-specific fitting slot.",
    stat: "81%",
    label: "of fitting slots filled",
    proof:
      "486 of 600 appointments booked over three weekends. We counted unique confirmed bookings, excluding cancellations.",
  },
  {
    name: "Relay",
    tag: "Music",
    alt: "Blue light splits a crowd at a warehouse set",
    line: "Pass the night on.",
    goal: "A new club series had a loyal opening crowd and a half-empty second room. Relay wanted listeners to take a chance on unfamiliar artists.",
    idea: "Each headliner recorded a voice note introducing the next room’s opener. The last beat of one set became the first beat of the trailer.",
    media:
      "Artist accounts premiered the handoffs at midnight. Ticket holders got a personalised running order with one guest pass for room two.",
    stat: "2.4×",
    label: "second-room visits",
    proof:
      "Door scans rose from 310 to 744 across two sold-out nights of equal capacity. Lineups differed, so this is directional.",
  },
  {
    name: "Pulp",
    tag: "Drinks",
    alt: "Wet black cherries suspended against pink",
    line: "Make a mess.",
    goal: "Pulp was launching a sour cherry soda into a fridge full of clean white cans. The team had four weeks to earn a second order.",
    idea: "We turned the telltale cherry stain into a tasting invitation. Food creators paired the drink with the messiest dish on their menu.",
    media:
      "Local paid cuts pointed to a map of stockists. A printed stain on each receipt unlocked a second tasting with a friend.",
    stat: "34/40",
    label: "shops reordered",
    proof:
      "Thirty-four of forty independent shops placed a paid repeat order inside 28 days. Complimentary samples were excluded.",
  },
];
export const pathFor = (i: number) =>
  link("/work/" + cases[i].name.toLowerCase());
export const offers = [
  [
    "Strategy",
    "Find the tension",
    "We interview buyers and non-buyers, audit category ads and test three propositions against real search language.",
    "Audience map, position and creative brief",
    "2 weeks · £6k",
  ],
  [
    "Production",
    "Shoot for the feed",
    "A director and creator team shoot one hero film and alternative openings in the same session. We clear talent rights for the agreed markets.",
    "30-second master, six cutdowns and stills",
    "4 weeks · £18k",
  ],
  [
    "Distribution",
    "Buy the right moments",
    "We split prospecting from retargeting, test hooks against a fixed landing page and move spend only after the agreed conversion window.",
    "Media plan, live tests and weekly readout",
    "4 weeks · £5k + spend",
  ],
];
