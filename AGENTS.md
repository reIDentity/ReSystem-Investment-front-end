<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## reSystem platform continuation

Before platform implementation, read `START_HERE.md`, `docs/planning/RE_SYSTEM_IMPLEMENTATION_PLAN.md`, `docs/planning/tasks.json`, and `docs/planning/notion-tracker.json`.

Track each authorized implementation task in the linked Notion workspace: **To do -> In progress -> Done**. Start status when work actually begins. Mark Done only after acceptance criteria and relevant checks pass and a real GitHub commit URL is attached. Do not invent evidence, assume a local commit is published, or mark unfinished work complete. If Notion is unavailable, record the pending update locally and reconcile it later.

Keep the investor frontend, admin frontend, backend, contracts and indexer in separate repositories. Preserve existing uncommitted work. This handoff does not authorize automatic implementation, pushing, or contract deployment in a later session without an applicable user request.

Archive all project documents in the private Notion [Documents library](https://app.notion.com/p/02d0e65d064b4316b6fbe3a9c466434f) and keep the [Services inventory](https://app.notion.com/p/772a663cc1334f269b73e144c998f089) current as tools or services are added or changed. Follow the [Maintenance workflow](https://app.notion.com/p/3fb3b21ac9258126a8cdf47262d97fb2). Record hosting targets separately from verified runtime/deployment status. The investor frontend targets Vercel; the admin frontend, NestJS backend, PostgreSQL, Redis/workers, indexer and any separately approved optional GraphQL service target the FP server accessed through Teleport. The user confirmed FP as `footprint.frontend`; preserve its unrelated explorer and Fractionaire services. Read `docs/planning/IMPLEMENTATION_STATUS.md` for observed deployment and readiness evidence. REST/OpenAPI remains the initial API plan. Current INFRA work is testnet/UAT.

The user has authorized storing this project's actual development/testnet credential values in the dedicated private Notion [Development Credentials](https://app.notion.com/p/3fb3b21ac925812da705f4394432fe55) page. Keep literal credentials out of Git, local handoffs, the client PDF, general documentation, task bodies and logs; general pages may link to that private page. Runtime secrets still use protected environment injection. Existing development/testnet credentials may be used for authorized development; rotate them before live production rather than treating rotation as a blocker for current testnet work. Preserve the private project's access boundary and do not publish or share its documents or credentials.

## Preserve the approved UI

The user explicitly instructed: **“do not ever change UI.”** Preserve the approved Figma design and the user's accepted blue/white branding corrections. The current visual restoration is authorized to undo integration-driven redesigns; it is not permission to invent a new interface.

- Bind live data and backend actions to the existing approved components and layout. Do not replace designed screens with generic technical panels, change their hierarchy, remove form controls, or add implementation prose during integration.
- Preserve spacing, typography, icons, images, colours, button shape and placement, navigation, responsive behavior and copy unless the user explicitly requests that visual change. Use the supplied Figma assets at their intended geometry.
- Retain the shared homepage logo/blue, white text on blue, the original green Fractionaire logo and the user's requested Coming soon treatment for unavailable card/bank payments.
- An unavailable API value uses the same designed slot with an honest empty/unavailable state. Never restore fabricated balances, revenue, forecasts, identities, wallet addresses or successful transaction states to imitate sample Figma data. Financial review and approval must remain truthful.
- Compare all affected screens with their original Figma references at desktop and phone widths before publishing. Record explicit user-requested exceptions and verified evidence. Future backend work must preserve the visual baseline.
- **Approved exception — 5 December 2026:** the user approved new screens and slots for the referral system (the `/invest/referrals` page, a Referrals item in the account menu, the checkout referral-code line, and the minimum-purchase, KYC, HNI and Coming soon notices in the existing checkout slots), built only from the existing investor shell, cards, tables, buttons, inputs, badges, typography, colours and spacing. It allows no change to the layout of any existing screen and no new visual language, colours or fonts.
- **Approved exception — 7 December 2026 (shares.resystem.org only):** the user asked for Referrals in the main navigation bar. With `INVESTMENT_PORTAL_ENABLED` on, the investor header shows a **Referrals** tab after My earnings (seven tabs), using the existing tab style and `aria-current`; the duplicate Referrals link was removed from the account menu, which returns to its `dev` links. Between 1,280px and 1,359px wide, where seven tabs do not fit on one row, the header uses its existing tablet wrap (tabs on their own centred row); phones keep the existing horizontally scrolling tab row. With the flag off the six-tab header is unchanged at every width. No other screen, colour, font or spacing changes.
- **Approved exception — 7 Dec 2026 — product owner approved usability items Q1–Q24 and L2–L6 from the investor UX audit (shares.resystem.org only).** The audit is `output/plans/INVESTOR_UX_AUDIT_20261207.md` in the workspace root. Q1–Q24 change only copy, states, enabled/disabled logic and link targets in existing slots, using one glossary: shares, early access, Deposit, fee coin (TRX / BNB / ETH), projects, earnings, the same short network names, and "test network" for the BNB Smart Chain testnet, Ethereum Sepolia and TRON Nile. The approved layout items, built only from existing components, classes and styles:
  - **L2 Home:** the Figma holdings section is restored (project, networks, shares, to claim, claimed, My earnings and Manage) in the existing holding-card style, and the fourth KPI slot shows Pending, linking to Activity.
  - **L3 Wallet:** the Quick actions panel is restored with its old markup and links (Deposit funds, Buy shares, Claim, Withdraw, and Sell shares with the existing Coming soon tag).
  - **L4 Referrals ledger and My earnings (phones, 767px and below):** each row is a stacked card with project and date, status, then full-width 44px action buttons; desktop tables are unchanged.
  - **L5 Explore and Deposit (phones):** no text below 12px (tags 11px), the price line is 13px bold, the deposit address is 12px, and Explore shows one card per row below 480px.
  - **L6 phone tap targets:** the bell, avatar and small buttons get a 44px tap area from invisible padding with no visible size change; the dialog close button is 44px.
  L1 is the 7 December navigation exception above. L7–L12 were not approved and are not built. No other screen, colour, font or spacing changes.
