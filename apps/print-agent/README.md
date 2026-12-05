# Till printing

## How a check prints now

The browser on the till is the printer. Nothing has to be installed on the machine.

1. Closing an order (collect, or a courier marking it delivered) writes one `ORDER_CHECK`
   job for the restaurant, inside the same database transaction as the order. One job per
   order per kind, enforced by a unique key, so a retry or a double click cannot queue two.
2. Every open dashboard page runs the print runner (mounted in the owner shell). It asks the
   server for the next due job, leases it for 60 seconds, renders the check and calls
   `window.print()`, then tells the server the check printed.
3. The lease is in the database (`UPDATE ... FOR UPDATE SKIP LOCKED`), so two open pages never
   print the same check. A page that dies mid-print leaves a lease that expires after 60
   seconds and the check goes to whichever page is open next. Closing the browser, reloading
   or losing the network loses nothing: the job is still on the server.
4. Failed checks and what is waiting are on the Printers page (`/dashboard/restaurants/<id>/printers`),
   with a Retry button. The orders board shows the same counts.

Auto-print is a restaurant setting (`RestaurantSetting.autoPrint`). With it off, closing an
order queues nothing and the cashier prints from the order card.

## Silent printing: no dialog for the cashier

Chrome prints without the dialog only when it is started with `--kiosk-printing`. That flag
is per browser launch; a normal Chrome window still opens the print dialog.

Linux till (exact line):

```
google-chrome --kiosk-printing --app="https://<your-domain>/dashboard/restaurants/<restaurant-id>/orders" --user-data-dir="$HOME/.hamama-till"
```

Windows till (exact line, one line):

```
"C:\Program Files\Google\Chrome\Application\chrome.exe" --kiosk-printing --app="https://<your-domain>/dashboard/restaurants/<restaurant-id>/orders" --user-data-dir="C:\HamamaTill"
```

Setup on the till:

- Make the receipt printer the **default printer** of the operating system. `--kiosk-printing`
  prints to the default printer with the default settings; it does not choose a printer.
- Set the paper size and margins in the printer driver (72mm roll), not in the page. The check
  is laid out at 72mm.
- Use its own `--user-data-dir` per till, so the profile, the session and the default printer
  stay with that machine.
- Any dashboard page works in the `--app` URL: orders, stats, shift. The orders page is the
  usual one because the cashier watches it.
- Put the line in the till's autostart so the browser comes back after a reboot.

## What was verified, and what was not

Verified on the dev machine (headless Chromium driven by Playwright):

- An order closed while only the analytics page was open printed the check on that page.
- Two pages open at once (analytics and orders) printed the check exactly once.
- With both pages closed and one job waiting, reopening a page printed the check once and the
  queue went to zero.
- Under `--kiosk-printing`, `window.print()` returned immediately (2 ms) and the page stayed
  responsive, which is the behaviour that removes the dialog.

Not verified, and it needs a real till before anyone relies on it:

- **A real receipt printer was never tested.** No physical printer and no OS print queue were
  involved here; headless Chromium has no printer to talk to. The silent path is verified only
  as far as "the page calls print and does not block".
- The launch lines above were not run on a till with a printer driver installed.
- Arabic on paper: the browser now renders the Arabic text itself, so the old ESC/POS code page
  problem does not apply the same way, but whether the driver and the printer produce correct
  joined Arabic has not been checked on paper.

Known limits of browser printing:

- The page cannot tell whether the printer is offline. `window.print()` hands the job to the OS
  spooler and returns; if the printer is off, the paper does not come out and the platform sees
  a successful print. The visible symptom is a queue that keeps moving while nothing prints,
  and nothing on the Printers page can say "printer offline" from the browser side.
- If the print dialog is left open (no `--kiosk-printing`), the check stays leased; after 90
  seconds the page reports it as printed so the queue keeps moving. The dialog on screen is
  then the one to close or cancel.

## This folder

`agent.cjs`, `sea-config.json`, `build-sea.mjs` and `package.json` are the old till agent: a
Node program that paired with a code, held a server stream and printed over ESC/POS. It is kept
in the tree, unused, because the direction changed to printing from the browser. Its server
endpoints (`/api/v1/print-agent/*`) still exist and still authenticate paired devices, but a
restaurant-level job has no device, so a paired agent is offered nothing to print.

To build the standalone binary anyway (not needed for printing):

```
node build-sea.mjs        # writes ./hamama-print for the current platform
```

Do not commit that binary.
