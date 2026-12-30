# SNUC Assignments

An independent Chrome extension that shows assignments awaiting submission in your ongoing SNU Chennai Digiicampus classes. It puts the earliest deadlines first and displays cutoff times in Indian Standard Time (IST).

## Install from source

1. Clone or download this repository. If you download the ZIP, extract it.
2. In desktop Chrome, open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the folder containing `manifest.json`.
4. Open the Extensions menu and select **SNUC Assignments**. You can pin it for quick access.

Keep the selected folder on your device. After updating the files, use **Reload** on the extension card at `chrome://extensions`.

## Use the extension

1. Sign in to [SNU Chennai Digiicampus](https://snuc.digiicampus.com/classroom) in Chrome.
2. Open **SNUC Assignments** and click **Refresh**. You can start from Classroom without opening each subject individually.
3. Select an assignment card to open it in Digiicampus. The popup groups pending work into **Overdue**, **Due today**, **Due tomorrow**, **This week**, and **Later**. Assignments without a readable deadline appear in **Later**.

Use the class filter when results include at least two classes. From **⋯**, choose **Scan current class** to update one class or **Clear list** to remove the results. **Undo** is available for five seconds after clearing. **Open Classroom** returns you to Digiicampus.

## How the scan works

1. **Find ongoing classes.** A Manifest V3 service worker opens Classroom in a temporary background tab. The class cards are clickable controls, so the worker opens each card and reads the class ID from the resulting URL.
2. **Read assignment lists.** The worker opens each class’s **Ongoing** Assignments tab in Digiicampus and reads the rendered titles, due dates, and submission statuses. It keeps assignments that show a pending status or an available submission action. Assignments with unclear status are omitted and counted in the scan report.
3. **Look up exact cutoffs.** If a card shows only a date, the worker opens the assignment detail page and reads its due time. If only the date is available to the scanner, the popup marks the time as unavailable.
4. **Display the results.** The worker closes its temporary tabs and keeps the results in Chrome session storage. The popup sorts and groups the results in IST and links to the assignment detail page when available, or the class’s Assignments page otherwise.

These are two scan passes after one click on **Refresh**. The first finds classes and the second reads their assignments. Deadline lookups can open additional temporary tabs.

## Permissions and data

| Permission | Why it is used |
| --- | --- |
| Access to `https://snuc.digiicampus.com/*` | Open and read Classroom and assignment pages on the SNU Chennai portal. |
| `scripting` | Run the page readers in Digiicampus tabs. |
| `storage` | Keep scan results, progress, and the temporary Undo state in Chrome session storage. |

The extension uses the Chrome session you already signed in with. It does not ask for or store your password, send assignment data to another service, or include analytics. Chrome clears the session storage when the browser restarts.

## Troubleshooting

- **Sign in to Digiicampus** — Sign in through the portal in the same Chrome profile and refresh the extension.
- **Scan incomplete** — Try **Retry**. To check one class, open its Assignments page and use **⋯ → Scan current class**. An incomplete scan may show partial results.
- **Time unavailable** — Open the assignment’s detail page in Digiicampus and reopen the popup so it can read the cutoff from that page.
- **An assignment is missing** — Check whether the course and assignment are both ongoing and whether Digiicampus shows that submission is still pending. The scanner depends on Digiicampus’s rendered page layout, so portal changes can affect what it reads.

## Project layout

| File | Purpose |
| --- | --- |
| `manifest.json` | Chrome extension configuration and permissions |
| `worker.js` | Class discovery, scan coordination, deadline lookups, and session state |
| `portal.js` | Readers for Digiicampus Classroom and assignment pages |
| `model.js` | Portal URLs and deadline parsing |
| `presentation.js` | IST group boundaries, urgency labels, and short class names |
| `popup.html`, `popup.css`, `popup.js` | Popup interface, rendering, and actions |
| `icons/` | Chrome extension icons |

Built with plain HTML, CSS, and JavaScript. There are no package dependencies or build steps.
