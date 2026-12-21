# TERRAFORM · ARC-001

Fictional architecture and interiors studio. Draft. All projects are unbuilt concept studies.

## Audience, decision and primary action
- Buyer: a private landowner or a small hospitality operator, often abroad from the site.
- Market: design-led villas, private residences and small resorts.
- Business model: staged design fees, few commissions.
- Objection: "I cannot picture living in it, and I do not know what I commit to by writing."
- Primary action: prepare a site brief (/enquire). Demonstration only, nothing is sent.

## Research (2026-12-18)
HTML fetched with a text fetcher. Visual design and motion were not observed on any of these sites, and no reference is treated as licensed.

| URL | Observed in markup | Decision |
| --- | --- | --- |
| https://johnpawson.com/johnpawson-projects | Projects / Words / Office. Project list with name, place, years. No filter in markup. | Give type a visible filter. |
| https://vincentvanduysen.com | Homepage markup holds only navigation. Projects split by discipline then type in the URL. | State what the studio makes on the first screen. |
| https://www.saota.com/project/montauk/ | Data block (status, areas, type, team), gallery, next project. Only visible form is a newsletter. | Keep short facts and a next link. Give enquiry its own guided route. |
| https://olsonkundig.com/projects/nike/ | Type filter by query string, long project pages, a motion toggle banner. | Honour reduced motion with a distinct still layout. |
| https://www.aman.com/resorts/amanvari | Destination pages group place, rooms, getting there, map. | Explain arrival as part of the hospitality concept. |
| https://www.kellywearstler.com/pages/project/lupine | Location, type, year, size, image run, related projects. | Interiors need room-level views, not one hero. |
| https://www.studioko.fr/en/project/home | Numbered lists by type including unbuilt work. | Label unbuilt work plainly. |

studio-mk27.com did not resolve. Pinterest was not used.

## Direction
Warm bone paper, basalt ink, fired clay. Instrument Serif with Manrope. Photographs of nothing: every image is rendered from one Blender scene family so geometry stays consistent between the hero, plan viewpoints, walkthrough and interiors.

## Page and section rationale
| Section | Customer question | Treatment |
| --- | --- | --- |
| threshold | What do you make? | Full-bleed villa opening from a doorway slot |
| walk | What is living there like? | 36 rendered frames scrubbed along one camera path, with a synced plan marker |
| plan | How is it organised? | Clickable viewpoints on a plan drawn from scene dimensions |
| matter | What is it made of? | Six rendered samples, use, feel and upkeep |
| works | Have you done my type? | Three differently shaped apertures: door, slot, arch |
| ground | Will it work on my site? | Four conditions with a redrawn section |
| process | What happens after I write? | Five stages on a drawn line, each with a stop point |
| studio | Who do I deal with? | What is taken on, declined and how fees work |
| invite | How do I start? | Interior at dusk and the brief link |

Routes: /work (type filter), /work/casa-aloe (plan-led), /work/marlow-house (outside/inside slider), /work/sarai (arrival sequence), /materials (two samples side by side), /enquire (five steps, local download).

## Differences from the nearest vault designs
- COF-001 also scrubs rendered frames, for one product on a fixed stage. Here the camera travels through a site and the plan shows where the visitor stands.
- COO-001 and ELE-001 are shops with baskets and product pages. This has no commerce: navigation is three items and projects are places.
- DMA-001/DMA-002 are agency editorial layouts built on case stories and type. Here drawings and viewpoints carry the structure.
- AGE-001 is a three-page system pilot. Nothing is imported from it.

## Assets and permissions
- Renderings: original procedural geometry and materials in animations/studio.py, Blender 4.5 Cycles. No external models, textures, HDRIs or generated images.
- Fonts: Instrument Serif and Manrope from github.com/google/fonts, SIL OFL 1.1, licences beside the files.

## Known limits
- The renders are architectural studies. Furniture is simplified, terrain and planting are stylised, and close inspection does not pass as photography.
- The three projects share one massing generator. Marlow and Sarai differ by material, light, ground and arcade, not by plan.
- Sample renders are illustrative and are not supplier references.
- The brief asked for photorealistic visualisation. This set does not meet it. The Studio gate scored 83.65 (needs 90, assets 68) with that and the shared massing as blockers. See research/studio/terraform-review.json.
- Project names, places, fees policy and studio statements are fictional.
