# AfghanScholar interface

Start locally with Node.js 22, then run `npm ci` and `npm run dev`. Open `http://localhost:3000`. Use `npm run build` to check the production build.

## Visual system

| Element | Design decision |
| --- | --- |
| Display type | Source Serif 4 for Latin headings and Noto Naskh Arabic for Dari and Pashto. Large, compact titles keep academic content readable and distinct from interface controls. |
| UI and body | Inter or Noto Sans Arabic, with 16 px body text and form labels near 14 px. Titles and identifiers use language and direction isolation. |
| Color | Parchment canvas `#f8f8f3`, white surfaces, ink `#172c27`, scholarly green `#1f5748`, and a limited gilt accent `#e5c58d` on dark green. Access states use text and icons as well as color. |
| Spacing and layout | Fluid page gutters and a 78 rem content cap. Search, detail and workspace screens use two columns on desktop. The filter sidebar becomes an inline disclosure on tablet and mobile. Detail and dashboard panels stack on phones. |
| Elevation | Fine borders define most panels. Low shadows lift search and paper cards slightly. Stronger shadows are reserved for the language menu and citation dialog. |
| Interaction | Shared inputs, buttons and links use visible focus styles. Forms submit via shareable URLs. The citation dialog uses native modal focus behavior and supports APA copy and BibTeX download. |

The token source is the locale stylesheet in `src/app/[locale]/globals.css`. Shared form primitives live in `src/components/ui`. Paper cards, entity cards, page headings, empty states and workspace navigation are shared across the routes. The self-hosted fonts and their OFL license texts are in `public/fonts`.

## Routes and integration

| Surface | Route |
| --- | --- |
| Landing, English, Dari and Pashto | `/en`, `/fa-AF`, `/ps-AF` |
| Discovery and advanced filters | `/[locale]/search` |
| Paper detail | `/[locale]/works/[id]` |
| Researchers and university profiles | `/[locale]/researchers`, `/[locale]/institutions`, and their detail routes |
| Personal workspace | `/[locale]/account/library` and `/[locale]/account` |
| Staff workspace | `/[locale]/admin` and the review, institutions, sources and audit sections |

Search, filters, title variants, citation output and profile relationships use the manually curated, source-linked catalog in `src/lib/catalog-data.ts`. The search and citation logic sits in `src/lib/catalog.ts`. Imported publication metadata retains its source wording and language when available. The pilot uses local slugs and simple ranking. During backend integration, read services should resolve canonical IDs and expose server-authoritative results through the established application contracts in [API_DOCUMENTATION.md](API_DOCUMENTATION.md).

The library uses account-backed PostgreSQL bookmarks. The site includes localized authentication and researcher account forms, with server-side access checks for member and administrator pages. See [AUTHENTICATION.md](AUTHENTICATION.md) for configuration and mail delivery.

## Landing illustration

`public/reading-room.webp` was generated with the built-in image tool and encoded as WebP. It depicts an illustrative reading room.

> Use case: photorealistic-natural. Asset type: AfghanScholar landing page image, landscape 3:2 cropped near square. Create an editorial still-life photograph of an open aged but clean scholarly book resting diagonally on two closed dark olive and charcoal academic volumes, close up in the lower third, inside an understated historic Central Asian reading room. A single tall slightly pointed window and carved wooden lattice in the upper right let in soft warm amber daylight; blurred shelves and a deep ink teal shadow at the left. Olive green, dark petrol teal, parchment, muted brass only. Old scholarly journal cover, expensive restrained analog film texture, realistic architecture and paper, architectural photography mood. The composition fills the rectangle and keeps the books clearly legible as objects when cropped to a square. No people, no legible text, no logos, no framing border, no watermark. This is a generic illustration, not a specific real library.
