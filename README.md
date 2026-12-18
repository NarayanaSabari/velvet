# Work-Log Ticketing

A self-hosted ticketing and work-log system for a small team.
Each project runs its own sprints, sprints contain milestones, and milestones contain issues. The issues a person worked on, together with the comments they wrote, are the record of work done.
GitHub pull requests attach to issues as proof of that work, not as a controller of it.

Linear is the reference for feel and speed, not for feature scope.
Self-hosting is the point: the team owns the data and the deployment.

## Native macOS preview

[`desktop/`](desktop/README.md) contains an online-first Rust/GPUI Apple Silicon preview, not a webview wrapper.
It provides a native issue workspace, browser-approved desktop sign-in, macOS Keychain storage, issue creation and editing, explicit status changes, and progress comments.
Dashboard, projects, sprints, reports, team feed, mentions, unlinked pull requests and the personal work log render natively from the same API. Write actions beyond issues and comments still open in the web app. See the [parity and verification ledger](desktop/parity.md) for tested paths and remaining limitations.
Run `cargo run --locked --manifest-path desktop/Cargo.toml -- --demo` for read-only sample data.
Local packaging is ad-hoc signed only, not notarized, and does not deploy the server or publish a release.

## The model

**Project** is the durable thing work belongs to: a client engagement, a product area, something worked on for months.
A milestone dies with its sprint, so it cannot name that; a project outlives the sprints its issues are scheduled into.
A repository can be mapped to a project, which is what lets a commit on a branch that names no issue still be attributed to the work it belongs to.

**Sprint** belongs to exactly one project and is a time window, usually a calendar month, in state `upcoming`, `active`, or `completed`.
Each project runs its own sprints, so two projects can each have a September sprint, and each project has at most one active sprint at a time.
Activating a project's next sprint completes that project's current one and leaves every other project alone.
Closing a sprint freezes a snapshot - milestones completed against planned, issue counts per status, per-person activity totals - so later edits cannot silently rewrite last month's report.
Incomplete issues move to the same project's next sprint.

**Milestone** belongs to a sprint and carries a name, description, owner, target date, and status.
Its comment thread is the periodic narrative: where this stands, and why.

**Issue** belongs to a milestone, a project, or to nothing at all.
A milestone belongs to one project through its sprint, so an issue's project and milestone always agree.
Choosing a milestone moves the issue to that milestone's project, and choosing a different project clears a milestone from another one.
The unfiled backlog is deliberate, because work arrives before anyone has filed it under a goal, and requiring a milestone at creation makes people skip logging entirely.
An issue has a human-readable key (`ENG-142`), a title, a Markdown description, a status, a priority from 0 to 4, an assignee, and labels.
Sub-issues nest exactly one level.

`status` is a fixed enum - `backlog`, `todo`, `in_progress`, `in_review`, `done`, `cancelled` - and is not user-configurable, so a status means the same thing across every issue in every report.
There is no time tracking and there are no estimates or story points: this is a record of work, not a planning tool.

**Comments** are the progress log. They hang off an issue, a milestone, or a project, thread one level deep, and parse `@mentions` on write so a "mentions of me" view never scans every body.
An entry records whether a person or an agent wrote it, derived from how the request authenticated rather than from anything the client sent.
A project entry can be promoted into a ticket later, so low-friction logging does not become a place things go to be forgotten.

**Activity** is one append-only stream, written in the same transaction as the change it describes, so the feed can never disagree with the underlying data.

## Agents log their own work

The failure this exists to prevent is work that never gets written down.
An agent working on a branch that names no ticket has somewhere to log anyway: the repository's project.
Skipping the log because no ticket exists is never the right answer.

```bash
velvet log "Fixed the dropped retry in the token refresh path."
velvet log ENG-142 --kind decision "Keep retries in the client, not the proxy."
velvet attach ENG-142 https://github.com/acme/widgets/pull/42
```

Evidence is attached by whatever reference is to hand - a pull request URL, `owner/repo#42`, or a commit sha - because a UUID is what the database uses and not what anyone has after finishing a piece of work.
Nothing is ever created to satisfy a reference: an unsynced pull request is a 404 rather than an invented row.

### Connecting an agent

Agents write to Velvet with the [`velvet` CLI](cli/README.md), a single Go binary served by the Velvet server itself.
Any agent that can run a shell command can use it, and there is nothing to configure in the agent.

```bash
curl -fsSL https://velvet.example.com/install.sh | VELVET_SERVER=https://velvet.example.com sh
velvet login --server https://velvet.example.com
cd my-repo
velvet init --server https://velvet.example.com
```

`velvet login` opens the browser, where the person compares the terminal code and approves account setup access.
The browser does not select an organisation or project.
`velvet init` then selects or creates an organisation and project in the terminal, using that saved login without another browser approval.
It writes `velvet.yaml` in the current directory and stores a separate project key in the system keychain.
For scripts, use `velvet init --server URL --organisation SLUG --project KEY --non-interactive` after login.
`velvet.yaml` names the server, organisation, and project, holds no secret, and is committed so teammates link the same project with their own key.

The saved login can list and create setup resources and issue project keys, but cannot read tickets or work logs.
Each repository key is bound to one project on the server.
Every request is checked against an allowlist of the routes the CLI needs, and each one against the key's project, so the key can read and write that project's tickets, sprints, milestones, images, and work log and nothing else.
Editing `velvet.yaml` cannot widen this: a private directory binding rejects changed server, organisation, or project fields before selecting a credential, and the server refuses each key outside its own project.
Use `velvet init --relink --yes` only when deliberately changing the directory's project.
Repositories linked by older CLI versions need one terminal-only `velvet init` to confirm their private directory binding.
A valid cached project key needs no new browser login for that confirmation.
Explicit project-scoped `VELVET_TOKEN` credentials for CI remain supported after server-side identity and scope validation.
Self-hosted CI must also set `VELVET_SERVER` to the trusted server URL, so editable YAML cannot redirect a token to another origin.
Tickets with no project are out of reach for every repository key. A repository key may assign tickets within its project but cannot move a ticket between projects.
The user's current role and the active project are checked when a repository key is issued, and no raw key is ever stored on the server.

A new account is walked through this after sign-in at `/onboarding`: an organisation named after the person, its first project, then the install and link commands.
The screen notices the link and the key's first use without a reload.
Anyone who skips that step finds the same setup in Profile under Agent config at `/w/{slug}/settings/profile/agent-config`, which also lists the repositories linked to the organisation.
Profile has separate General, GitHub, Agent config, and API tokens pages, with the same section navigation as Administration.
Old Profile links still open General, and `#agent-config` bookmarks open Agent config.

If the instance enables hosted MCP, Agent config also offers Claude Code, Claude web and desktop, and Codex setup for an active project. The browser approval grants read-only access to that project, without sharing any CLI key. Disconnecting in Agent config revokes the connection. The three tools search tickets, read one ticket with its recent work log, and recap project activity. Use the existing CLI for writes.

Agent config also generates a "Velvet work log" section for `AGENTS.md`, `CLAUDE.md`, or a Cursor rule, which tells agents to use the CLI and how to choose where each entry goes: the ticket in the branch first, then the project.
It names no project or key, so it is the same for every repository and safe to commit.

`velvet logout` revokes the saved login and every repository key issued through it, then removes the saved login from the machine.
It leaves `velvet.yaml` intact. Individual keys can also be revoked under API tokens.
Personal API tokens made there are not limited to a project and suit scripts that work across projects.

### Agent plugins

The [`plugins/velvet`](plugins/velvet) plugin adds skills that teach Claude Code and Codex when and how to use the CLI: logging work, ticket edits and assignment, comments, evidence, sprint and milestone planning, image management, recaps, reports, mentions, and separately consented administration.
This repository is the marketplace for both:

```
/plugin install velvet --marketplace NarayanaSabari/velvet
```

```bash
codex plugin marketplace add NarayanaSabari/velvet
codex plugin add velvet@velvet
```

The plugin holds no key and configures nothing; its `setup` skill walks the person through installing the CLI, running `velvet login`, and linking a repository with `velvet init`.
`cli/cmd/velvet/main_test.go` fails when a skill names a command the CLI does not have, or when a command has no skill.

Project commands include `velvet edit` for supplied ticket fields, `velvet comments` for threads and replies, and `velvet evidence KEY list` for GitHub evidence.
`velvet sprint` and `velvet milestone` inspect and edit planning, while `velvet images` lists attachment metadata and `velvet image ID delete --yes` removes a confirmed attachment.
These actions never imply a ticket status change. Sprint transitions and milestone status changes require the person's explicit request too.
Labels, cross-project ticket moves, image downloads, and sprint deletion are not exposed by these commands.
See the [CLI command reference](cli/README.md) for supported flags.

### Explicit account administration

`velvet admin login` asks for separate browser consent to a personal management credential.
Unlike setup and project keys, that credential permits account-wide administration subject to the person's current roles.
Never reuse setup/project credentials, repository YAML, or `VELVET_TOKEN` for this wider access.
Every organisation operation requires explicit `--server URL --account USER_ID --organisation SLUG`.
`velvet admin --help` lists members, invitations, organisation settings, projects, GitHub integration, organisation reports, and mentions.
Destructive operations require the person's explicit approval and `--yes`, not an autonomous cleanup decision.
GitHub connect/link still require the person to finish browser OAuth or installation.
`velvet admin logout --server URL --account USER_ID --yes` revokes management access only, leaving setup and project keys unchanged.
Ordinary `velvet logout` does not revoke separately consented management access.

### Preserving important images

An agent can attach a user-shared reference, bug screenshot, or result image to an existing ticket or milestone, with a caption explaining why it matters.
Images appear in the page's Images section, separate from GitHub evidence, and uploading never changes a status.

```bash
velvet upload-image ENG-142 /path/to/reference.png --caption "The user shared this to show the missing error message."
velvet upload-image --milestone "$MILESTONE_ID" /path/to/design.webp --caption "Reference for the milestone's accepted layout."
```

The CLI accepts an explicit local file path, a caption, and exactly one ticket key or milestone ID, and sends the file as multipart HTTP, so image bytes never pass through the model's context.

Only upload relevant images to a clearly identified ticket or milestone, not every image in a conversation.
If the destination is unclear, or the agent can see an image but cannot access its actual file, ask instead of inventing a target or claiming it was saved.
Do not upload unrelated sensitive material.

PNG, JPEG, and static WebP uploads are limited to 10 MiB and 20 megapixels, with a 512 MiB image-storage limit per organisation.
Each ticket or milestone can hold up to 100 images, and each organisation up to 1000.
Identical retries by the same uploader on the same target and with the same caption reuse the existing attachment without spending quota.
The API validates image contents rather than trusting an extension or MIME declaration, rejects animations, and strips private metadata while preserving compressed pixels, colour profiles, and EXIF orientation.
Image bytes and metadata live in Postgres and are included in the existing database backups.
Authenticated members can view full images and download them, but there are no public image URLs.
Members and admins can upload, viewers can only read, and an uploader who still has write access or an admin can delete an image after confirmation.
Deletion of the parent ticket, milestone, or organisation removes its attachments too.
The first release provides agent upload and portal viewing/removal, not a browser upload picker.

## Being told what to work on

A manager names a sprint and a goal. Neither has to exist yet, and none of it requires administration: running a sprint is the work, not administration of it, so a member can do it and every change names who made it.

```bash
velvet sprints new "September 2026" 2026-09-01 2026-09-30
velvet milestones new "$SPRINT_ID" "Ship the billing rewrite"
velvet new "Migrate the invoice schema" --milestone "$MILESTONE_ID"
```

Planning commands use the repository's linked project.
A new sprint starts `upcoming` rather than activating itself, because activating one completes the project's current sprint and that is a decision, not a side effect.

## What did I work on last week

```bash
velvet recap --days 7
```

The CLI recap is limited to the repository's linked organisation and project: it sends both filters, and the server enforces the project key's scope.

The account-wide web work log and unfiltered `GET /api/v1/me/worklog`, authenticated with a browser session or personal API token, gather the notes written, the tickets touched, and the pull requests and commits that prove it, from **every** organisation the caller belongs to, grouped by day and then by organisation.
`.md` returns the same record as prose, because the question usually arrives as a message and the answer has to be pasteable into one.

Membership bounds that account-wide view, so a recap never shows another person's work and drops an organisation the moment someone leaves it.

## One person, one GitHub account per organisation

Someone working for several clients often has a separate GitHub account for each.
Velvet keeps one email-based login across organisations, and GitHub linking is optional.
Members can create tickets, comment, and follow project updates without any GitHub account or repository access; viewers can read but not edit.

There are two separate GitHub connections:

- **Profile → GitHub** at `/w/{slug}/settings/profile/github` chooses the personal account that attributes your work in that organisation.
  Select the organisation first, then Link account or Change account.
  An organisation-specific account takes precedence over the global fallback, and changing it never changes your global account or another organisation's link.
  Global-account controls are a separate section and provide a fallback only where no override or another member's account claim takes precedence.
- **Administration → Repositories** at `/w/{slug}/admin/repositories` connects the GitHub App to the repository-owning user or GitHub organisation.
  A Velvet admin with the required GitHub permissions connects it once, chooses the repositories in GitHub, and maps the synced repositories to Velvet projects.
  Each Velvet organisation supports one installation, and an installation cannot be shared between Velvet organisations.

Repeat those steps for each client, using the appropriate personal identity and repository installation.
GitHub authorisation uses the account currently signed into GitHub, so switch there before linking if necessary.
Switching organisations inside Velvet never requires switching GitHub accounts.
Linking a personal identity does not grant repository access and is not required to join or work in Velvet.

Synced GitHub evidence is visible to that Velvet organisation's members and viewers even when they cannot open the private repository in GitHub.
Only connect repositories whose evidence can be shared with everyone in the Velvet organisation; GitHub's own permissions still control opening the original links.

Linking an organisation-specific identity back-fills the pull requests and reviews already synced under that login, because evidence usually arrives before anyone links an account.
Two people cannot claim one account inside an organisation, and removing an organisation link keeps existing evidence while restoring an available global fallback.
An invitation is never blocked because of GitHub identity: if another member already has an organisation link for the joining person's global account, that fallback is not used here, and the person can still work without GitHub or link a different account.

## Pull requests are evidence, never a controller

The worker links a PR to an issue by branch name first, then PR title or body, then manual attachment.
A PR that matches nothing is still stored and shows up in **Unlinked PRs**, because silently dropping unmatched work is how a team stops trusting the tool.

**Attaching or merging a PR never changes issue status.**
On merge the assignee is prompted - "PR merged, is ENG-142 done?" - and that is all it is: a prompt, never a transition.
The record should reflect what the person decided, not what a branch name implied.

Because webhooks are missed in practice, an hourly job re-fetches PRs updated since each repo's last successful sync and a nightly pass covers all open PRs.
A system whose correctness depends on never missing a webhook is quietly wrong within a month.

### Suggested issue links

With a TypeSafe API key, the worker asks Jev, TypeSafe's decision model, which open issue each unlinked PR and each project work-log note belongs to.
A confident answer appears on **Unlinked PRs** as a suggestion with **Link to** or **File under** and **Dismiss**.
Nothing is linked or filed until a person chooses, and accepting a suggestion never changes an issue's status.
An accepted PR link is recorded with the `suggested` source, and a filed note keeps its author, time, and replies.

The worker sends the PR title, description, branch, repository, author, and recent commit messages, or the note body and its project, together with up to 40 open issues and their titles, descriptions, projects, milestones, assignees, and labels.
It asks again only when the work changes, a suggested issue closes, or a recent "no match" might be answered by a newer issue.
Suggestions are on for every organisation by default, and an admin can turn them off under **Administration > General**, which hides existing suggestions and stops new requests at once.
Without `TYPESAFE_API_KEY` nothing is sent, and the switch says that suggestions are not running.

A suggestion is shown only when Jev gives one issue a probability of at least 0.6.
To check that threshold against your own history, run `ticket eval-suggestions` with the worker's environment.
It replays up to 100 pull requests already linked by branch name, hides the branch, and prints how many suggestions each threshold would show and how many are right.
It only reads the database, but it does send those pull requests and open issues to TypeSafe.

## Repository Blueprint

### System Overview

The API owns persisted work and authentication. Web, CLI, and desktop clients use that API. The contracts below supplement the product model and operational guidance in this README.

### Interface

- [API](./api/README.md): HTTP server, migrations, worker, and internal packages.
- [Web](./web/README.md): React workspace SPA.
- [CLI](./cli/README.md): commands, repository bindings, and credentials.
- [Desktop](./desktop/README.md): native macOS client, updater, and packaging.
- [Plugins](./plugins/README.md): agent manifests and CLI skills.
- [Deployment](./deploy/README.md): Compose, Caddy, backups, and rollout scripts.
- [Browser verification](./e2e/README.md): Playwright and guarded disposable stack.

### Invariants

- Component contracts below own their detailed invariants and source references.
- Repository binding and separate management consent follow the [CLI contract](./cli/README.md).
- The [disposable browser stack](./e2e/README.md) is not a production deployment target.

### Side Effects

- API and worker operations persist data and background work in Postgres. See the [API contract](./api/README.md).
- Clients make API requests and may store credentials. See the CLI and desktop contracts for storage boundaries.
- Deployment scripts can restart services, migrate data, and write backups. Documentation generation does not authorize those actions.

### Verification

Run from the repository root. These are entry points, not a claim that every suite ran during documentation generation.

```bash
(cd api && go test ./...)
(cd cli && go test ./...)
(cd web && pnpm run test && pnpm run build)
(cd desktop && cargo test)
node --test deploy/rollout.test.mjs e2e/stack-safety.test.mjs
```

Follow [browser setup and safety requirements](./e2e/README.md) before running Playwright. API integration tests require Docker.

## Layout

```
api/     Go: HTTP API, queue worker, migrations - one binary, four subcommands
web/     React SPA (Vite, TanStack Query and Router, Tailwind)
cli/     Go CLI with browser consent and repository-scoped credentials
desktop/ Native Rust/GPUI Apple Silicon client and local packaging
plugins/ Agent skills and manifests for the CLI
e2e/     Playwright suite, run against the real Compose stack
deploy/  Compose file, Caddyfile, backup script
```

Compose runs four long-lived containers: `caddy`, `api`, `worker`, and `postgres`.
The `migrate` and `web` services are one-shot setup containers that apply the schema and copy the built SPA into Caddy's shared volume.
Caddy terminates TLS, serves the built SPA, and proxies `/api` and `/webhooks`, so the browser sees a single origin and the session cookie needs no cross-site handling.
Postgres stores both domain data and the durable background-job queue.

The binary has four subcommands:

```
ticket migrate           apply schema migrations
ticket serve             run the HTTP API
ticket worker            run the queue consumer
ticket eval-suggestions  evaluate suggestion thresholds against linked PRs
```

## Running it

### With Docker Compose

```bash
cd deploy
cp .env.example .env.local          # .env.local is git-ignored
# fill in .env.local, then:
docker compose --env-file .env.local up -d --build
curl -fsS http://localhost/api/v1/health   # {"status":"ok"}
```

Migrations run as a one-shot `migrate` service that both `api` and `worker` wait on, so the schema applies exactly once instead of racing between two starting containers.
Every required variable is referenced as `${VAR:?message}`, so a missing secret fails the deploy loudly at startup rather than producing a half-configured system.

The remote deployment script pulls images before stopping the API and worker, then applies migrations before restarting them. This creates a maintenance window but prevents old writers from using a changed schema. For manual Compose upgrades, also stop `api` and `worker` before applying migrations, and start the new services only after migration succeeds. Migration `0020_repo_scoped_commits.sql` preserves existing commits while changing their identity to `(repo_id, sha)`; older worker binaries are incompatible with that schema. Before an approved rollout, take and verify a database backup. Do not roll back only the image after `0020`; restoring an older schema requires a separately approved restore and reconciliation of later writes. The migration cannot reconstruct repository copies previously discarded by the global SHA key; recovering those requires a separately scoped GitHub resync.

For a real deployment set `SITE_ADDRESS` to a bare hostname such as `worklog.example.com` and Caddy provisions a Let's Encrypt certificate on its own.
Set `SITE_ADDRESS=http://localhost` for local work, where there is nothing to certify.

### Without Docker

```bash
# API
cd api
DATABASE_URL=postgres://... go run ./cmd/ticket migrate
DATABASE_URL=postgres://... BASE_URL=http://localhost:5173 go run ./cmd/ticket serve

# SPA at localhost:5173, proxying /api to localhost:8080
cd web && pnpm install && pnpm run dev
```

`BASE_URL` must match the browser's origin for mail links and same-origin mutation checks.
Vite reserves port 5173 and exits if it is occupied; stop the conflicting process before starting the SPA.

Tests: `cd api && go test ./...` and `cd web && pnpm exec vitest run && pnpm exec tsc --noEmit`.
The Go tests use testcontainers, so Docker must be running for them.

## Accounts and organisations

Open `/signin`, enter your email, and follow the mailed link to the confirmation page.
Click **Sign in** to create the session; opening the link alone never consumes it.
Links expire after 15 minutes and work once.
A reused or expired link offers a fresh sign-in request.
Email addresses are normalized to lowercase, and GitHub is optional.

A new account can create an organisation with a name, unique slug, and 2-6 letter uppercase issue prefix.
The creator becomes its first admin.
The organisation switcher remembers the last selection in the session.
Admins invite colleagues by email and role from Administration, resend invitations with a replacement token, revoke invitations, and manage existing members.
Invitations expire after seven days.
The recipient can accept while signed in with the matching address, or complete a separate mailed sign-in confirmation to join.
A different signed-in address cannot accept it.
People without memberships also see their pending invitations after ordinary sign-in and can accept without reopening the invitation mail.

Roles are `admin` (membership, GitHub, and sprint administration), `member` (create and edit work), and `viewer` (read).
Leaving, removing, or demoting a member cannot leave the organisation without an admin.
Deleting an organisation requires typing its slug and deletes its work and evidence.

Sessions use a random opaque bearer token in an HttpOnly, SameSite=Lax cookie; only its SHA-256 hash is stored.
Sign-in and invitation tokens arrive in URL fragments and are submitted only after a confirmation click.
Sign-in issuance is limited to five requests per normalized address and 20 per client IP in 15 minutes.
Production requires `RESEND_API_KEY` and `MAIL_FROM` from a verified sending domain.
On HTTP localhost without a Resend key, the log mailer writes confirmation links to the API container log.

## GitHub configuration

### App settings and credentials

Use a GitHub App that can be installed by any account or organisation.
Configure these settings on the App:

1. Setup URL: `https://YOUR_HOST/api/v1/github/setup`.
2. User-authorization callback URL: `https://YOUR_HOST/api/v1/auth/github/callback`.
3. Disable **Request user authorization (OAuth) during installation** and **Redirect on update**.
4. Webhook URL: `https://YOUR_HOST/webhooks/github`, with a matching webhook secret.
5. Repository permissions: Contents read-only, Metadata read-only, Pull requests read-only.
6. Subscribe to Pull request, Pull request review, and Push events.
   Installation lifecycle and repository-selection events are delivered automatically.
7. Generate a private key and configure the App's user-authorization client secret.

Set `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_APP_SLUG`, `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, and `GITHUB_WEBHOOK_SECRET` on the API deployment.
The worker needs the App ID and private key.
The App client credentials are distinct from the old OAuth App's `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`; those legacy values no longer enable sign-in.
Quote the complete multiline PEM, retaining its BEGIN and END lines.

### Connect and verify ownership

An organisation admin clicks **Connect GitHub** in Administration, selects the installation, and completes GitHub user authorization.
The server verifies both access to that installation and ownership: the personal account owner or an active GitHub organisation owner.
Read access and delegated installation management alone are insufficient in this release.
Each organisation supports one live installation, and an installation cannot belong to several organisations.
The temporary user token is discarded after verification, and this flow does not link the admin's profile.

Repositories are discovered from the App's complete granted repository list.
There is no manual repository connection form or setup script.
Existing installations migrated from the old release show **Verify GitHub ownership** and preserve existing evidence until that verification permits further discovery.
After verification, **Retry sync** retries a failed repository sync.
Repository ownership conflicts are reported in Administration and never move another organisation's repository.
The worker backfills 90 days of PRs on first synchronization and reconciles active repositories hourly.

### Access changes and evidence

Removing repository access marks the repository **Disconnected** and stops synchronization while retaining PRs, commits, reviews, links, and issue evidence.
Adding access again reconnects the same repository row.
Suspended installations stop syncing until GitHub reports them active again.
If Administration shows a suspended installation with a state-check error (`sync_failed`), use **Retry sync** to check GitHub's current state after resolving the provider error.

**Disconnect GitHub** explains how to uninstall the App on GitHub and links to its settings.
Only a correctly signed `installation.deleted` delivery permanently marks that installation deleted and releases its organisation binding.
A current-state API 404 fails closed, preserves the binding and evidence, and does not prove deletion.
Restore provider access or recover the signed deletion delivery through GitHub; follow the [rollout runbook](docs/operations/organisations-rollout.md) for operational recovery.
Deleting an organisation itself still deletes its evidence.

### Profile linking

Open Profile inside an organisation to link or unlink a personal GitHub account.
Linking uses the App's user-authorization flow, does not create a session, and refuses an account already linked to another user.
User tokens are not retained.
Email-only members appear by name when available, otherwise by email.
Linked GitHub logins support existing mentions and PR-author attribution within the organisation.

### Local development and verification

A webhook URL on localhost cannot receive GitHub deliveries.
For a local trial, active, verified repositories can reconcile PR evidence hourly without deliveries.
Installation deletion still requires a signed webhook; polling cannot release a stale binding after an uninstall.
Expose localhost through a tunnel when testing real lifecycle deliveries, and update the App's webhook URL to that public address.
The setup and user-authorization callback URLs can use `http://localhost:8088` because those redirects run in the user's browser.

`GITHUB_INSTALLATION_URL`, `GITHUB_AUTHORIZATION_URL`, `GITHUB_TOKEN_URL`, and `GITHUB_API_URL` are optional test-provider or GitHub Enterprise overrides.
Ordinary GitHub.com use leaves them empty and uses the App slug for the installation URL.
The browser must reach installation and authorization endpoints; the API and worker must reach token and REST endpoints.

After configuring a deployment, `cd deploy && ./preflight.sh your-slug` checks health, the sign-in page, mail/App configuration, signed and invalid webhook handling, the PEM, and active repositories and memberships.
It sends diagnostic ping webhooks but does not send mail or perform signup.
It cannot prove mail delivery, owner authorization, or App dashboard settings; complete the runbook's smoke checks.

`./deploy/verify-setup.sh` runs the shared isolated browser onboarding suite: email confirmation, organisation creation, invitations, owner verification, signed evidence, sync retry, and retention/reconnection.
`./deploy/verify-localhost.sh` is an alias for the same suite, including signed webhooks.
Both accept browser-runner arguments such as `--list` and preserve the disposable stack.
Polling without any delivery is covered separately by the Go worker test `TestReconcileAloneLinksWithoutAnyWebhook`.

## Environment variables

| Variable | Required | Purpose |
| --- | --- | --- |
| `SITE_ADDRESS` | yes | Hostname Caddy serves and certifies |
| `BASE_URL` | yes | Origin for mail links, App callbacks, and same-origin mutation checks |
| `DATABASE_URL` | yes | Postgres connection string |
| `POSTGRES_USER` | yes | Postgres superuser for the container |
| `POSTGRES_PASSWORD` | yes | Its password |
| `POSTGRES_DB` | no | Database name, default `worklog` |
| `PORT` | no | API listen port, default `8080` |
| `RESEND_API_KEY`, `MAIL_FROM` | for HTTPS API | Mail delivery key and sender on a verified domain; required only by `serve` |
| `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET` | for GitHub authorization | GitHub App user-authorization credentials for owner verification and profile linking |
| `GITHUB_APP_SLUG` | for GitHub connection | App URL slug used by the default installation redirect |
| `GITHUB_WEBHOOK_SECRET` | for webhooks | HMAC secret verifying deliveries |
| `GITHUB_APP_ID` | for the worker | GitHub App ID |
| `GITHUB_APP_PRIVATE_KEY` | for the worker | App private key, PEM contents |
| `GITHUB_INSTALLATION_URL`, `GITHUB_AUTHORIZATION_URL`, `GITHUB_TOKEN_URL`, `GITHUB_API_URL` | no | Test-provider or Enterprise overrides; leave empty for GitHub.com |
| `HTTP_PORT`, `HTTPS_PORT` | no | Host ports Caddy binds, default 80 and 443 |
| `CADDY_HTTP_PORT`, `CADDY_HTTPS_PORT` | no | Container ports matching `SITE_ADDRESS`, default 80 and 443 |
| `PROXY_SUBNET`, `PROXY_CADDY_IP`, `PROXY_API_IP` | no | Private proxy network and fixed addresses, default `172.30.75.0/24`, `172.30.75.2`, `172.30.75.3` |
| `TRUSTED_PROXY_CIDRS` | outside Compose | Explicit trusted proxy CIDRs; Compose derives the API value from `PROXY_CADDY_IP/32` |
| `BACKUP_S3_URL` | no | Object-storage destination for dumps |
| `TYPESAFE_API_KEY` | for suggestions | Worker-only TypeSafe key for Jev suggested issue links; Compose tells the API only whether it is set |
| `TYPESAFE_MODEL`, `TYPESAFE_API_URL` | no | Model, default `jev-latest`, and an endpoint override for a local test double |

Secrets are supplied through the environment and never committed.
Use the table above for the feature's required settings; existing environment templates may predate email sign-in and App authorization.
For coexisting Compose stacks, choose a distinct project, available ports, a non-overlapping `PROXY_SUBNET`, and both fixed addresses `PROXY_CADDY_IP` and `PROXY_API_IP` inside that subnet.
Caddy's address is the only trusted source of forwarded client IPs, so updating only the subnet is insufficient.

## Tests

```
cd api  && go test ./...            # domain and integration, real Postgres via testcontainers
cd cli  && go test ./...            # CLI, project scope, and plugin command coverage
cd web  && pnpm exec vitest run           # components
cd e2e  && env -u NO_COLOR pnpm exec playwright test  # the whole system, in a browser
```

The Playwright suite starts or reuses the disposable `worklog-e2e-organisations` Compose stack on port 18399, with the local provider on 18599, and leaves it running.
Install its dependencies and Chromium first; see [the browser test guide](e2e/README.md) for focused runs, safety checks, rebuilds, and explicit cleanup.
It runs against the real deployment rather than a dev server because several of this project's worst bugs lived there and nowhere else: a worker that crash-looped when no GitHub App was configured, a Caddy port mismatch that refused every request, and timestamps a browser could not parse.
None of those were visible to a unit test.

The onboarding suite drives email confirmation and both GitHub callbacks through a local provider, using the real API, worker, database, and log mailer.
Existing work/evidence specs use seeded email accounts and sessions to focus on their respective workflows.
Run deployment wiring and guarded entrypoint regressions from the repository root with `node --test deploy/rollout.test.mjs e2e/stack-safety.test.mjs` after the disposable test environment has been generated.

### CI

`.github/workflows/ci.yml` runs four suites on main pushes, pull requests, and manual dispatch: API, web, CLI, and end-to-end.
The end-to-end job depends on all three of `api`, `web`, and `cli`, so a broken unit test fails fast instead of paying to build the whole stack.
For non-PR runs, `images` depends on `api` and `web`; `deploy` depends on both `images` and `e2e`, which also gates deployment on CLI success.
Go vulnerability checks cover the API and the CLI, and web dependency audits also run in CI.
See the [security remediation ledger](docs/security/2026-10-05-remediation.md) for per-finding fixes, authorization race regressions, and the unimported OpenPGP advisory classification.

The gate was checked against a deliberate regression, not just a green tree: reintroducing the timestamp bug on a branch turned CI red in the Go job with the expected message and skipped end-to-end, then the branch was deleted.

**`main` is not yet protected.** Branch protection and rulesets need GitHub Pro or a public repository, and this one is private on the free plan, so a red run reports but does not block a merge. Enable "Require status checks to pass" for `Go API`, `Web app`, `CLI`, and `End to end` once either applies.

## Backup and restore

`deploy/backup.sh` writes a timestamped `pg_dump -Fc` into `deploy/backups/`, uploads it when `BACKUP_S3_URL` is set, and prunes local dumps older than 14 days.
It runs under `set -euo pipefail` and treats an empty dump as a failure, because a backup that fails silently is worse than none.

Nightly, from cron on the host:

```
0 3 * * * /srv/worklog/deploy/backup.sh >> /var/log/worklog-backup.log 2>&1
```

Restore into a running stack:

```bash
cd deploy
docker compose --env-file .env.local exec -T postgres \
  pg_restore -U "$POSTGRES_USER" -d worklog --clean --if-exists \
  < backups/worklog-20260904T030000Z.dump
```

Restore drops and recreates the objects it carries, so run it against an intended target and confirm which dump you are holding first.
Check a restore periodically against a scratch database: an untested backup is a hypothesis, not a backup.

## Upgrading

Every push to `main` deploys itself, once the Go, web, and end-to-end jobs are green.
The `images` job in `.github/workflows/ci.yml` builds both images for x86 and pushes them to GitHub Container Registry tagged with the commit, and the `deploy` job then connects to the host over SSH and runs `deploy/remote-deploy.sh` for that tag.
The host never builds: it pulls the images and restarts what changed, and the job fails unless the API answers over the public URL afterwards.
A pull that fails leaves the previous containers running.

For schema-compatible application rollback, Actions can rebuild and redeploy a selected commit through Run workflow.
After `0006_email_identity.sql` commits, selecting an old commit is unsafe: rollback requires stopping writers and restoring the verified pre-contract backup before running the foundation release.
Follow the [two-release organisations runbook](docs/operations/organisations-rollout.md) before either organisations release, including the approved email backfill, ownership preflights, stopped legacy writers, and fresh verified backup immediately before `0006`.
Merging to `main` authorizes the automatic production deployment and requires separate operator approval from opening a review PR.

The login/init split adds `0016_cli_setup_tokens.sql`, which makes token kinds and parent-child revocation explicit.
After that migration, an older API binary cannot issue scoped repository keys because its inserts omit the required project kind.
New API binaries still support legacy CLI init sessions, but application-only rollback across this migration is not supported.
Any rollback requires an operator-approved, coordinated database recovery plan and a verified compatible backup, not an automatic image rollback.
Setup credentials use a separate hash domain, so older API binaries cannot authenticate them as personal tokens.

The host side is one restricted SSH key.
Its `authorized_keys` entry forces a single command that accepts a commit sha, checks it out, and runs the deploy script, so the key can do nothing else:

```
command="/home/ubuntu/worklog-deploy-entry.sh",no-port-forwarding,no-X11-forwarding,no-agent-forwarding,no-pty ssh-ed25519 AAAA...
```

The repository holds three secrets: `DEPLOY_SSH_KEY`, the private half of that key; `DEPLOY_HOST`; and `DEPLOY_KNOWN_HOSTS`, the host's public key from `ssh-keyscan`, so the job refuses to talk to an impostor.
The registry credential is the job's own short-lived token, passed to the host on stdin, so nothing that can pull the private images is stored on the host.

A host that can build for itself can still upgrade by hand, only after operator approval and a fresh, verified compatible database backup as described above. Keep the same Compose project and environment throughout. Build the target images while old writers still run, then stop writers and require an explicit one-shot migration to succeed before starting new writers:

```bash
cd deploy
git pull &&
docker compose --env-file .env.local build migrate api worker web &&
docker compose --env-file .env.local stop api worker &&
docker compose --env-file .env.local run --rm migrate &&
docker compose --env-file .env.local up -d --no-build
```

For prebuilt images, replace the `build migrate api worker web` command with `pull migrate api worker web`, pinning the approved `IMAGE_TAG` consistently for every command. Never stop writers until the build or pull succeeds.
The `&&` chain leaves writers stopped if the one-shot migration fails. Investigate before retrying; do not start old or new writers against a failed migration. The final `up` retains Compose's successful-migration dependency gate for `api` and `worker`; it is not a substitute for the explicit migration success check. Migration `0020` makes old worker binaries incompatible, so application-only rollback is unsafe. No deployment is authorized by reading or editing these instructions.
