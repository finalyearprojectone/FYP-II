# Testing and presenting Areeba's module

## Repeatable verification

Use the workspace Node and pnpm dependencies. The local run used Node 22.14, Chrome and PostgreSQL. Ensure the test server is running. Set TEST_DATABASE_URL in the backend environment to a dedicated local PostgreSQL database named foundry_test without URL parameters. Keep credentials out of source control. The shared test helper rejects other targets and production mode.

Run the following in PowerShell from the repository root. The browser suite requires the production build, a free loopback port 3364 and Chrome. The workspace's Playwright Core installation is under .cache/qa/node_modules. On another computer set PLAYWRIGHT_CORE to the absolute path to an installed playwright-core package.

```powershell
Set-Location backend
npm.cmd run db:generate
node node_modules/prisma/build/index.js validate
npm.cmd run build
npm.cmd test
node node_modules/tsx/dist/cli.mjs --test src/modules/ariba/tests/market.test.mjs
Set-Location ..
npm.cmd run build
node node_modules/typescript/bin/tsc -p frontend --noEmit
Set-Location backend
$env:ARIBA_BROWSER = '1'
node node_modules/tsx/dist/cli.mjs --test src/modules/ariba/tests/market.test.mjs
Set-Location ..
git diff --check
```

The marketplace suite sets a random schema and signing key, deploys migrations, verifies current_schema, uses only temporary identities and drops its own schema on teardown. Browser mode starts the real Next server and proxies to the disposable API. It uses short-lived session cookies for synthetic accounts. The shared suite separately exercises real registration, login and administrator review. No account or project is seeded into the development schema.

The full browser run creates Asha, Bina, Cole and Dia, 20 default categories, two additional categories and 22 temporary listings across the run. These include Campus gardens, six status examples, one browser submission, thirteen paging examples and one media test. The suite creates temporary media, reports and conversation records. The database statuses used in fixtures are never accepted from the student API.

## Verification checklist

| Area | Checked behavior |
| --- | --- |
| Discovery | Healthcare rename and stable IDs, default technologies, custom tag visibility, C++ and C distinction, approved homepage cards, category, feature, summary, title, description and tag search, literal wildcard characters, combined price limits, sort in both directions, counts, previous/next and clearing filters |
| Ownership | Anonymous and buyer writes, wrong student edits and deletes, owner/status injection, missing confirmation, invalid category and links, suspended owners, draft and archived exclusions |
| Persistence | Browser create, reload, owner view, update, remove document, confirm deletion, independent database reads, rollback of a cross-project document write |
| Media | PNG, JPEG, WebP, Chrome-generated PDF and TXT, malformed files and size limits, gallery selection, re-encoding, downloads, replacement, removal, private and public reads, revoked sharing |
| Reviews | Pending, approved, rejected and archived states, rejection feedback, resubmission, status counts and personal technology filter |
| Integrations | Report target validation, Spam submission, duplicate feedback, existing conversation start and thread navigation |
| UI | Light and dark themes, 375 and 390 px phones, 768 px tablet and 1366 px desktop in Chrome, layout overflow checks, no results, empty portfolio, no screenshots and no documents |

The final local run passed the marketplace suite (9 Node test entries including its parent), the existing suite (17 including its parent), Next production build, backend TypeScript build, frontend no-emit check, Prisma validation and migration status. The repository provides no lint script. Chrome viewport tests do not verify physical device file pickers, Safari or Firefox. No accessibility certification, load test or external malware scanner is included.

## Demonstration

1. For a separate development installation, verify DATABASE_URL is the intended development schema. Run `npm.cmd run db:deploy` in backend to apply pending migrations. The workspace's foundry_dev schema already has migration 5. Never reset an existing database.
2. Run `npm.cmd run dev` in backend and `npm.cmd run dev` at the root in a second terminal. Use the configured web origin and ensure the Next API_INTERNAL_URL points at Express. Use verified demo accounts for a student, a second member and the existing reviewer.
3. Open /projects as a visitor. Use the search and category controls, clear filters and follow a project card. If there are no approved listings, continue to the submission step.
4. As a student, open /my-projects and choose Add project. Enter title, category, descriptions, two feature lines, tags, HTTPS demo/video links and an optional expected price. Upload a cover, two screenshots and two documents. Share only one document, check the integrity box and submit.
5. Reload My Projects and inspect Pending. Open View and confirm both documents are available to the owner. A different account must not find the submission publicly or retrieve its files.
6. Have the existing reviewer reject the demonstration project with a reason. Show the reason in My Projects, edit the listing, replace an image and resubmit. Use the existing review workflow to approve it.
7. As the second member, combine a technology, category and price range with a feature keyword. Open the project, select another screenshot and download the shared document. Confirm private documentation is absent. Use Contact Project Owner to open Messages.
8. In an isolated demonstration environment, submit a test report and repeat it to see duplicate feedback. Use only fictional targets. Finally, edit the demonstration listing to verify renewed review and delete only that disposable listing after confirmation.
