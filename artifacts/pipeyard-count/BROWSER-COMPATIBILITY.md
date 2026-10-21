# Browser compatibility and smoke checks

Pipeyard Count targets modern browsers with ECMAScript 2022 support:

| Browser | Minimum supported version |
| --- | --- |
| Chrome | 94 |
| Edge | 94 |
| Firefox | 93 |
| Safari (macOS and iOS) | 15.4 |

The Vite production build targets ES2022 for JavaScript and CSS. The layout
includes `vh` fallbacks for dynamic viewport units, and the sticky header stays
opaque when backdrop filtering is unavailable. Mobile pages do not disable
pinch-to-zoom.

## Repeatable smoke check

Run `pnpm --filter @workspace/pipeyard-count run build`, then use a non-production
yard account to complete these steps in each supported desktop browser. Use
390 × 844 for the mobile checks in Safari on iOS and Chrome on Android.

1. Open the app, follow **Sign in**, authenticate, and confirm the saved sessions
   page loads. Navigate to **Item catalog** and back.
2. Add or edit an item, upload a JPG/PNG/WEBP photo, save, reload, and confirm
   the details and image remain. Remove the photo and save again.
3. Start a session, count an item with a 20 ft unit length using 2 singles,
   three 5-piece bundles, 4 overstock singles, and two 10-piece lifts. Confirm
   the exact totals are 41 pieces and 820 linear feet. Save the count, reload,
   and confirm both values remain unchanged.
4. Export the session as XLSX and ODS. Confirm both downloads open and contain
   the item row and the exact piece/feet totals. Use **Print / save as PDF** and
   confirm the landscape print output contains the count table without the
   navigation, input controls, or other screen UI.
5. At mobile width, open and close navigation, edit a catalog item, enter and
   save a count, and open the export menu. Confirm controls remain reachable
   without horizontal page overflow and pinch-to-zoom remains available.

Browser print dialogs, PDF destinations, and download prompts are controlled by
each browser and operating system; their labels and presentation can differ.
Internet Explorer, obsolete browser releases, and embedded webviews are not
supported.

## Validation record

The build and smoke checks should be rerun after browser-sensitive changes. The
Replit development environment used for this task provides Chromium only; it
does not include Firefox, Safari, or Edge, so this change has not been
independently exercised in those engines. Test those entries in their native
browsers before treating the browser matrix as fully verified.
