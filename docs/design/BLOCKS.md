# The blocks design

The look of shares.resystem.org since 25 December 2026: the public site and the signed-in dashboard. The product owner supplied the public design (`resystem-investment-blocks.zip`, demo at resystem-investment.vercel.app). The dashboard was designed in the same language. It replaces the Figma screens listed in `docs/testing/INVESTOR_SCREEN_COVERAGE.md`.

## The idea

A project is always 100 blocks, so one block is 1% of it. Every drawing is made of these blocks, and a drawing of a real thing always shows real numbers:

- a project's symbol: as many blue blocks as there are shares on sale, in percent;
- `Holding`: the chosen or owned shares in blue, inside the project;
- `NetworkTowers`: the wallet's USDT, one block for each percent, stacked on its network.

Shares that fit in one block are drawn inside that block, so the line from `holdingCaption` under the drawing says whether it shows 1% or the whole project.

A number that is not known is never drawn or guessed. It is shown as "—", and the drawing falls back to a plain symbol. There are no photographs and no sample figures.

The project's category chooses the symbol: Identity is a key, Finance is a bank, and everything else is a solid block (`symbolOf` in `src/lib/blocks.ts`).

## The rules

- Phones first. Most investors use one, so design at 390 px and then use the space on wide screens. Check 320 px too, a low screen (375 × 553), and a phone held sideways (667 × 331, and 844 × 390 with the camera at one side).
- Side margins are `--edge`, which also keeps clear of the camera. On a phone held sideways the dock stands at the right and is `--side` wide, with the words to its left.
- A page ends above the dock. Its height is `--dock`, and more where it shows an offer.
- Canvas `#f7f7f2`, white surfaces, ink `#101113` and one blue, `#0091ff`. Blue means on sale, yours, or ready for you. It is not decoration.
- Space Grotesk for headings and figures, Geist for text. The words in the logo are outlines, not a font. Size and space make the hierarchy, not boxes inside boxes.
- Corners are 4 px. No gradients, and shadows only under things that float (the dock, a message).
- One loud thing on a page: the balance, the amount to claim, the referral code, or the total of an order.
- Tap targets are at least 44 px, also for a link within a sentence, and no text is smaller than 12 px.
- One message at a time. In a sheet it comes below the title and the close button. When the screen already says the same, it is only read out (`spoken`).
- Nothing keeps moving by itself. The opening picture lands, takes one breath and then waits for a scroll or a touch. With reduced motion it stands still.
- Dialogs come up from below on phones and stand at the right on wide screens. The result comes first, then the next step, then a picture if there is room.

## Where things are

| What | Where |
| --- | --- |
| Colours, type, spacing | `src/styles/base.css` |
| Buttons, dock, sheets, switches, sign-in | `src/styles/chrome.css` |
| Public sections and one project's details | `src/styles/hero.css`, `src/styles/sections.css` |
| Dashboard | `src/styles/invest/`: `shell.css` for what pages share, then one file for each page |
| Drawing | `src/components/blocks/` (`Blocks`, `Holding`, `Pixel` icons, `Segmented`, `Stepper`, `Sheet`) and `src/lib/{blocks,iso}.ts` |
| Public pages | `src/components/site/`, words in `src/lib/site-content.ts` |
| A project, from live data | `src/lib/platform/site-product.ts`, `src/components/project/ProjectDetail.tsx` |
| Dashboard pages | `src/components/invest/`: one file for each page; `Shell.tsx` is the header, the dock and the account and notification sheets |
| Icons and the picture for shared links | `src/app/{icon.svg,apple-icon.png,favicon.ico}`; `public/images/social-share.png`, made from `docs/design/social-share-image.html` |
| Transaction review | `src/components/invest/Review.tsx`, the same for purchases and claims |

Next.js keeps a page's CSS after the visitor leaves it, so every class name is shared by the whole app. Dashboard classes start with `iv-`.
Pages that were left stay mounted but hidden. Ids and radio names that can repeat come from `useId()`.
