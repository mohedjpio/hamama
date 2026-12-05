# Printing

## The default path: the browser prints

The platform prints through whatever printer is installed on the cashier's machine. Any
thermal printer with a Windows driver works: 58mm or 80mm, USB, network, Bluetooth. Nothing is
configured per printer model, and nothing in the platform needs to know the make.

How a check prints:

1. Closing an order (collect, or a courier marking it delivered) writes one `ORDER_CHECK` job
   for the restaurant, inside the same database transaction as the order. One job per order per
   kind, enforced by a unique key, so a retry or a double click cannot queue two.
2. Every open dashboard page runs the print runner (mounted in the owner shell). It asks the
   server for the next due job, leases it for 60 seconds, renders the check, sizes the page to
   the slip, calls `window.print()`, then tells the server the check printed.
3. The lease is in the database (`UPDATE ... FOR UPDATE SKIP LOCKED`), so two open pages never
   print the same check. A page that dies mid-print leaves a lease that expires after 60
   seconds and the check goes to whichever page is open next. Closing the browser, reloading or
   losing the network loses nothing: the job is still on the server.
4. Failed checks and what is waiting are on the Printers page
   (`/dashboard/restaurants/<id>/printers`), with a Retry button. The orders board shows the
   same counts.

Auto-print is a restaurant setting (`RestaurantSetting.autoPrint`). With it off, closing an
order queues nothing and the cashier prints from the order card.

## One-time setup on the till, three steps

Do this once per till. No printer model is chosen anywhere in the platform.

1. **Install the printer.** Plug it in over USB, install the driver the printer came with (or let
   Windows find it), and let Windows print a test page. In the driver's preferences set the paper
   to the roll width (80mm or 58mm) and the margins to none.
2. **Make it the default printer.** Windows Settings, Printers and scanners, click the printer,
   Set as default. The printing mode below always uses the default printer.
3. **Start Chrome in printing mode.** Silent printing (no dialog for the cashier) needs Chrome
   started with `--kiosk-printing`. Put this line in the till's autostart so it comes back after
   a reboot:

   Linux till:

   ```
   google-chrome --kiosk-printing --app="https://<your-domain>/dashboard/restaurants/<restaurant-id>/orders" --user-data-dir="$HOME/.hamama-till"
   ```

   Windows till:

   ```
   "C:\Program Files\Google\Chrome\Application\chrome.exe" --kiosk-printing --app="https://<your-domain>/dashboard/restaurants/<restaurant-id>/orders" --user-data-dir="C:\HamamaTill"
   ```

   Its own `--user-data-dir` per till keeps that machine's profile, session and printer.

## What the check is, on paper

The check is laid out 72mm wide inside an 80mm page, and the page is measured from the slip
itself before printing: the page is exactly as tall as the content, so the roll does not feed
blank paper. Arabic is laid out by the browser, so it is shaped and joined by the same text
engine that renders the screen, and the printer receives the rendered page, not a byte string.

Without `--kiosk-printing` the browser opens its print dialog. It is already on the right paper
size (`@page { size: 80mm <height>mm }` matches the 80mm paper configured in the driver), and
the one thing to untick the first time is **Headers and footers**; Chrome remembers that per
profile. After that, pressing Enter prints.

Known limits of browser printing:

- The page cannot tell whether the printer is offline. `window.print()` hands the job to the OS
  spooler and returns; if the printer is off, the paper does not come out and the platform sees
  a successful print. The visible symptom is a queue that keeps moving while nothing prints.
- If the print dialog is left open (no `--kiosk-printing`), the check stays leased; after 90
  seconds the page reports it as printed so the queue keeps moving.

## Raw ESC/POS: per printer model, not supported by default

The folder also contains an older till agent (`agent.cjs`) that paired with a code, held a
server stream and wrote raw ESC/POS to a printer over TCP 9100. It is **not** the supported path
and it is not used by any restaurant today: a restaurant-level job has no paired device, so the
agent is offered nothing to print. Its server endpoints (`/api/v1/print-agent/*`) still exist.

Why it is not the default: raw ESC/POS printing depends on the printer model.

- The byte stream is interpreted in a **code page** selected with `ESC t <n>`, and the number
  differs per model and per firmware. The agent defaults to `0` (CP437) and lets the operator set
  another number in its config; its own comment names `22` as CP864 Arabic on some Epson models.
- The agent sends the text as **UTF-8 bytes** (`Buffer.from(s, 'utf8')`) without shaping or
  bidi reordering. Arabic reaches the printer unshaped and in the wrong encoding for the selected
  code page, which is how cheap printers end up printing squares or reversed letters.
- Its line padding counts UTF-16 code units, so column alignment drifts on Arabic text.

Making that path correct means shaping Arabic before sending, encoding to the printer's own code
page, and knowing each model's page number. That is per-model work, so it stays an optional
future path for a restaurant that explicitly wants it, never the default.

## What was verified, and what was not

Verified on the dev machine (headless Chromium driven by Playwright):

- The check renders from the real receipt composer with items, a discount line and a total.
- The page is sized from the slip: `@page { size: 80mm 82mm; margin: 2mm }` for that order, with
  the sheet 72mm wide and 77.4mm tall and nothing overflowing the sheet.
- The printed page carries embedded fonts (Noto Sans Arabic embedded as a CID TrueType subset)
  and the Arabic is joined and right-to-left in the rendered output.
- A PDF of that page was produced at 80.1 × 81.9 mm and rendered at 300 dpi: no clipping at the
  edges, discount line and total present.
- An order closed while only the analytics page was open printed the check on that page.
- Two pages open at once (analytics and orders) printed the check exactly once.
- With both pages closed and one job waiting, reopening a page printed the check once and the
  queue went to zero.
- Under `--kiosk-printing`, `window.print()` returned immediately (2 ms) and the page stayed
  responsive, which is the behaviour that removes the dialog.

Not verified, and it needs a real till before anyone relies on it:

- **A real receipt printer was never tested.** No physical printer and no OS print queue were
  involved here; headless Chromium has no printer to talk to. Whether a driver and a thermal
  head produce correct joined Arabic on paper has not been checked.
- The launch lines above were not run on a till with a printer driver installed, and the
  "Headers and footers" checkbox was not exercised in a real print dialog.

`scripts/print-proof.mjs` reproduces the PDF: it logs in, keys an order through the API, applies
a discount, opens the orders page, presses the order's print button with `window.print` stubbed,
and saves what the browser would send.

## This folder

`agent.cjs`, `sea-config.json`, `build-sea.mjs` and `package.json` are the old till agent. To
build the standalone binary anyway (not needed for printing):

```
node build-sea.mjs        # writes ./hamama-print for the current platform
```

Do not commit that binary.
