# Bundled application fonts

The application loads these files through `next/font/local`; building the app does not fetch Google Fonts. The files are unmodified copies of the Latin WOFF2 assets. No font substitution or re-encoding was performed.

| Family | Used for | Weights | CSS variable | Bytes | SHA-256 |
| --- | --- | --- | --- | ---: | --- |
| Space Grotesk | Headings and figures | 500 | `--font-display` | 22,320 | `a0d054c4af557de20afd6ca59f47ab353bcaec49c63ff04b6c9d39d0f8910557` |
| Geist | Text | 400, 500 | `--font-text` | 28,356 | `1b5ebfb3a01a97343ac96873e6d59a8cb285c66012b6a1ac509cb2765e995ba8` |

Both are variable fonts: one file covers every weight in the table. `manifest.json` records where each file comes from, its hash, font metadata, configured weights and license. The declared `latin` subset, normal style and `swap` display are retained. The words in the logo are IBM Plex Sans Medium, drawn as outlines in `src/components/blocks/Logo.tsx`, so that font is not loaded.

`fallbacks.css` gives Arial the ascent, descent, line gap and width of each font, so text does not move when the font arrives. Automatic fallback recalculation is disabled so it cannot replace those measurements.

The complete SIL Open Font License 1.1 texts are included in `licenses/`. The one for Space Grotesk was retrieved from the primary [Google Fonts repository at bf7c667ae010c0ffb39944ae85097021478cb91d](https://github.com/google/fonts/tree/bf7c667ae010c0ffb39944ae85097021478cb91d/ofl); the Geist text is the same license with the copyright line embedded in the font. Preserve these notices when redistributing the fonts.

To check asset integrity from the repository root:

```sh
node -e 'const fs=require("fs"),c=require("crypto"),m=require("./src/app/fonts/manifest.json");for(const f of m.fonts){const h=c.createHash("sha256").update(fs.readFileSync("src/app/fonts/"+f.file)).digest("hex");if(h!==f.sha256)throw Error(f.file);console.log(f.family,h)}'
```
