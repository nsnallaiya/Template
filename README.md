# NSN Farms ERP v2.5.0

Offline-first, locally encrypted farm management, crop operations, labour, payroll and financial ERP.

## Included modules

- **Encrypted local vault:** AES-256-GCM with PBKDF2-SHA256 (250,000 iterations), IndexedDB storage, automatic rolling snapshot and separate timestamped manual snapshots.
- **Farm infrastructure:** Farm Block and Gate Valve masters with deletion safeguards and crop/block/valve cross-link explorer.
- **Crop management:** Crops, cultivation cycles, ten activity types, crop issues, fertigation planning, harvest tracking and crop economics.
- **Transactions:** Crop-tagged expenses, revenue and receivables, payment modes, quick entry, split expenses and reusable templates.
- **Labour and payroll:** Employee master, batch attendance, copy yesterday's crew, tap-to-cycle attendance codes, daily/monthly payroll, period batch settlement, FIFO advance recovery, loans, partial settlements and payslips.
- **Enterprise reports:** Crop unit economics, cash and spend analysis, buyer aging, payroll reconciliation, balance sheet and land utilization.
- **Farm operations:** Task board, inventory ledger, crop budgets, equipment and maintenance records.
- **Optional AI:** Bring-your-own Gemini API key stored inside the encrypted vault; voice/text entry, receipt scanning, farm Q&A and crop scouting. AI features require the user's own key and an internet connection.
- **Data portability:** JSON backup/restore, CSV migration/export and legacy NSN Farms backup conversion.
- **Home ledger:** Personal/home expenses remain separate from farm operating results.

## Run locally

Requirements: Node.js 22 or later and npm.

```bash
npm install
npm run dev
```

Production build:

```bash
npm run build
```

## GitHub Pages deployment

1. Upload the contents of this project folder to the root of your GitHub repository.
2. Push to the `main` branch.
3. In **Settings → Pages**, select **GitHub Actions** as the deployment source.
4. Open the **Actions** tab and wait for `Deploy NSN Farms ERP to GitHub Pages` to finish successfully.
5. Open the published URL in Safari or Chrome. On iPhone, use **Share → Add to Home Screen**.

The included workflow builds the project and deploys the `dist` folder.

## Important data and security notes

- The vault is stored locally in the browser's IndexedDB. There is no mandatory cloud database.
- The Gemini key, if configured, is encrypted at rest inside the local vault. When AI features are used, requests are sent to Google's Gemini API.
- Automatic snapshots are stored on the same device and are not protection against device loss or browser-data deletion.
- Download manual backups regularly and store them somewhere separate from the device.
- A forgotten passphrase cannot decrypt an existing vault. The recovery panel can restore a separately exported backup under a new passphrase or wipe the local vault.
- Legacy backups with a `transactions` array are converted into the current expense/revenue, crop activity and employee structures. Historical payroll cannot be reconstructed when the legacy backup's payroll array is empty.

## Project documentation

- `docs/NSN_Farms_ERP_Requirements.md` – consolidated functional and technical requirements.
- `docs/RELEASE_NOTES.md` – changes in this integration release.
- `docs/VERIFICATION.md` – checks performed and remaining build verification.



## v2.4.0 interface refresh
The v2.4.0 release refreshes the interface for a more professional, consistent, mobile-first experience while preserving the existing ERP workflows and local encrypted data model. See `docs/RELEASE_NOTES.md` for the design changes.


## v2.5.0 transaction editing and farm reports
- Expense and harvest-revenue ledger entries can be edited from the transaction list; edits retain the original transaction ID.
- The existing finance reports are retained. Additional reports provide crop-wise performance, block-wise allocation, gate-valve-wise allocation, and a cultivation activity register.
- Block and valve allocations split crop-linked financial values equally across the crop's linked blocks or valves where more than one is linked. These are estimates; directly tagged cultivation activity costs remain traceable to their recorded valve.

## v3.0 development status
The current development build is `3.0.0-dev.1`, based on the v2.5.0 application. See `docs/V3_DEVELOPMENT_STATUS.md` for included changes, verification limits and the remaining release gates. This is not yet a production-complete v3.0 release.


### v3.0.0-dev.2
The Masters section now includes a read-only Data Integrity Check with CSV export. Run the focused checks with `npm run test:data-quality` on Node.js 22 or newer. This development build is not yet a production release; see `docs/V3_DEVELOPMENT_STATUS.md` and `docs/VERIFICATION.md`.


### v3.0.0-dev.3 additions
- All Modules navigation hub and dedicated Backup & Restore tab.
- Crop-specific expense register, dated crop photo timeline and crop subsidy register.
- Cash subsidies and in-kind subsidy benefits are included in crop performance calculations.
- Crop photos are compressed locally and stored inside the encrypted vault; export regular backups.

### v3.0.0-dev.4 TypeScript correction
- Added explicit database availability guards to crop photo and subsidy creation handlers.
- Changed crop photo and subsidy state updates to functional setters, preserving the latest complete database state and safely handling a null database during asynchronous operations.
- Corrected the crop photo limit notice to consistently state 50 photos.
