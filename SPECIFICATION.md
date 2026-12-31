# quizdock-store — specification

A community catalogue of quiz templates for [QuizDock](https://github.com/quizdock/quizdock).

**Status: open.** A collection is registered with the form in this repository's issues, once its first publication is green. What remains is in [TODO.md](TODO.md).

## Principles

1. **Optional satellite.** QuizDock works without this store. This store follows QuizDock's bundle format and never defines or extends it.
2. **Imitate, don't invent.**
   - A registry of author-hosted sources, as in Obsidian community plugins or Artifact Hub.
   - One source holds several packages, as in Helm chart repositories.
   - A fixed repository name, as in Homebrew taps (`<user>/homebrew-<name>`).
   - Contributors come in through a web form and create their repository from a GitHub template.
3. **Trust what the platform guarantees, nothing else.**
   - Ownership comes from write access to the source repository. The vendor in a quiz's identity is the account that owns that repository.
   - Whatever the bundle says (author, licence, credits) is the contributor's claim and the contributor's responsibility.
   - Acceptability comes from a human review of the source, and from reports afterwards.
4. **Shortest path for non-developers.** A contributor needs a GitHub account and a browser. No git, no command line, no file to write by hand. If a step needs explaining, the step is wrong.
5. **Clonable.** Any organization can run a closed copy on another forge, or with no forge at all. No hard-coded organization, host or URL pattern.

## Framework

### Repositories

| Repository | Role | Who writes in it |
| --- | --- | --- |
| `quizdock` | QuizDock. Reads the registries in its `QUIZ_STORE_URL`, shows the *Community* page, imports an independent copy | QuizDock's maintainers |
| `quizdock-store` | The store: `registry.json` (the admitted sources), the registration form, the authors' guide, this specification, the CLI and the action that wraps it | The store's maintainers |
| `quizdock-store-collection` | The GitHub template, holding no quiz. Every author creates `<vendor>/quizdock-store-collection` from it: their collection of quizzes and themes | Each author, in their own copy |
| `quizdock-store-samples` | QuizDock's sample quizzes, published as any author's. Generated from QuizDock's own samples at each release, never edited by hand | QuizDock's release |
| `quizdock.github.io` | The `/store` page, to browse the catalogue and learn to publish, and `store.json`, the merged catalogue. Built from the registry | The site's build |

The template's name is every author repository's name, so it names what an author's repository is. A repository with another name (as `quizdock-store-samples`) publishes all the same, with a warning.

### Roles

- **Author**: creates a collection from the template, uploads exports for publication into it, registers once through the form.
- **Store maintainer**: reviews a source when it registers, adds it to the registry, removes it on report.
- **Instance operator**: opens the flow or not (`QUIZ_STORE_URL`, off by default) and picks the registries.
- **Host**: browses *Community* in their instance, or `/store` on the site, and takes an independent copy.

### Flows

1. **Publish**: export for publication → the unzipped folder uploaded into the collection → the action validates it, builds the zips and `index.json` in the release `quizzes`.
2. **Admit**: the registration form → the maintainer's review → a pull request on `registry.json`.
3. **Take a copy**: the instance reads the registry, then the indexes, downloads the zip from the allowed hosts, checks its sha256 → QuizDock's ordinary importer → an independent draft.
4. **Browse without an instance**: the site's `/store` page and `store.json`, built from the registry daily, and by hand after a source is admitted. A visitor's browser calls no registry; instances read the registry, never `store.json`.

### Format

The format lives in `quizdock` ([quizdock/quizdock#21](https://github.com/quizdock/quizdock/issues/21) for the discussion). `quizdock-store` validates against the bundle JSON Schema QuizDock publishes, one file per manifest version (QuizDock's `schema/`, from [quizdock/quizdock#84](https://github.com/quizdock/quizdock/pull/84)). The newest validates every version up to its own: the store keeps that one, and publishes quizzes up to its version.

**Pinning.** `publish-action/schema/` holds QuizDock's schema files at one release tag, named in its `SOURCE.md`; CI checks each file is identical to QuizDock's at that tag. Following a new QuizDock release means copying its files and changing the tag.

## Identity

**`<forge host>/<vendor>/<repository>/<slug>`**, for example `github.com/alice/quizdock-store-collection/world-capitals`: where the quiz is, in full. It follows the form Go modules use. A theme is `…/<repository>/themes/<slug>`, a selection `…/<repository>/selections/<slug>`.

| Part | Source | Written by |
| --- | --- | --- |
| forge host | The forge's host name (`github.com`, or `forge.acme.local` in a closed store) | the CLI, from its configuration |
| vendor | The account that owns the repository | the CLI, from the CI context |
| repository | The repository's name | the CLI, from the CI context |
| slug | The bundle `slug`, confirmed by the author in QuizDock's publication export | QuizDock |

- **An account may have several collections**, one per repository, under any names. Each is a source of its own in the registry. Two of them may use the same slug.
- **Globally unique with no central counter and no list of providers.** Host names are unique, the forge guarantees unique vendors and repositories, and the CLI guarantees unique slugs within a repository.
- **A reader puts the address together**: `host` and `vendor` from the registry, the repository from the address of the index there when it is on that forge, else from the index's `source.repository`, and each entry's `slug`. The registry comes first because an author does not write it. The address is never used as a file name, and the contributor never types it.
- **Known limit:** renaming an account or a repository changes the address of all its quizzes. References from other collections must be corrected, and a copy already installed no longer finds its updates.

### The former address

**Temporary.** Addresses used not to say the repository: `github.com/alice/world-capitals`, `github.com/alice/selections/european-tour`. Readers from before check that form, and refuse any other. So, until it is dropped:

- **Every `id` in an index, and in `takedowns.json`, is the former address.** The one above is beside it, as `address`, where a reader cannot make it: the quizzes of a selection, a takedown.
- **A reference written the former way is still read**, with a warning in the author's report. A reader takes it for the quiz of that account's first source in the registry that has the slug.
- **An index without `repository`** is read by its `homepage`; without that either, its entries keep the former address.
- An older reader cannot tell two quizzes of one account with the same slug apart, and leaves out a selection that holds both.

## Author repository (created from `quizdock-store-collection`)

    alice/quizdock-store-collection
      quizzes/
        world-capitals.quizdock/
          quiz.json
          media/…
        80s-music.quizdock/
          quiz.json
          media/…
      themes/
        autumn.quizdock-theme/
          theme.json
          media/…
      selections/
        european-tour.quizdock-selection/
          selection.json
      README.md
      .github/workflows/publish.yml

- **One folder = one quiz**: a QuizDock export for publication, unzipped. The repository holds the quizzes as files, never as archives: `quiz.json` reads and diffs as text, and git stores an unchanged media file once, however many times the quiz is updated. **The zips are built by the release**, never committed.
- **Identity comes from the bundle `slug`, not the folder name.** A folder name can drift: a browser saves a second download as `world-capitals.quizdock (1).zip`, which unzips to `world-capitals.quizdock (1)/`. If two folders carry the same slug, the CLI publishes neither and reports the conflict: two versions of one quiz (delete the older folder) or two different quizzes with the same title (change the slug of one in QuizDock's publication export). It never guesses.
- **To add** a quiz, unzip the export and upload its folder into `quizzes/`. **To update** it, upload the new folder over the old one (delete the old one if its name differs). **To remove** it, delete the folder.
- A zip, or loose files, dropped into `quizzes/` are refused with a message saying what to upload instead.
- An author may sort a collection: under `quizzes/`, `themes/` and `selections/`, a folder that holds no manifest but other folders is a sorting folder, read up to three levels deep. The index is the same whatever the sorting.
- Media files the quiz no longer uses (left over from an earlier version) stay in the folder but are left out of the zip, with a note.
- The first run, with an empty `quizzes/` folder, publishes an empty index and does not fail.
- **Themes** follow the same rules in `themes/`: one folder = one theme exported from QuizDock's themes page, unzipped (`theme.json` and `media/`). Its short name is the theme's `slug`, else one made from its name as QuizDock names the export.
- **Selections** follow the same rules in `selections/`: one folder = one selection QuizDock published, unzipped (`selection.json`). It is a list of references to quizzes, never a copy of them, and has no licence of its own. A reference is written as an import is in JavaScript:
  - `./world-capitals`, or `./geography/world-capitals` with the sorting folder: a quiz of the same collection. **The short name decides**, a folder only helps a reader: a quiz sorted elsewhere since is still found, and the report says the path to correct. A short name the collection does not publish refuses the selection.
  - `github.com/bob/geography/rivers`: a quiz of another collection, the same author's or not, by its address. The action does not check that it exists: a reader leaves out what it does not find.
  - Never a version: a collection serves the current version of each quiz only.
- `publish.yml` only calls the shared action (`uses: quizdock/quizdock-store/publish-action@main`, until the store is stable). A fix to validation or to the index reaches every author with no change on their side.

## Media

- **The expected path is QuizDock's publication export** (see below), unzipped. QuizDock's media library converts in the browser to light, widely read formats: WebP, MP4 H.264, M4A AAC. It also enforces its own size limits. What it exports is what the store expects.
- **If the contributor's browser cannot convert**, it is up to the contributor to prepare the media with the tools of their choice before adding them to QuizDock. The store gives no support for that.
- **The CLI checks nothing about media quality, only sizes:**
  - the quiz ≤ 20 MB (configurable, and the same default as QuizDock's `PUBLICATION_MAX_MB`), checked on the folder before reading it and on the built zip;
  - each media file within GitHub's 25 MB web-upload limit, which the 20 MB total already guarantees.

## QuizDock's publication export

QuizDock's *Publish* window, *Community store* ([quizdock/quizdock#87](https://github.com/quizdock/quizdock/pull/87) made its first form, *Export for publication*). Separate from the ordinary export, which stays a neutral backup. It prepares exactly what the store expects:

- **Slug:** the quiz's own, derived from the title the first time and kept.
- **Licence:** required, one of the three allowed.
- **Language:** required, any there is. QuizDock says when the text does not look like it.
- **Category, audience and difficulty:** required, each from a closed list of codes that every reader shows in their own language. **Tags** are optional, three at most, for the search alone.
- **Credits:** warns for each media file without one, as a reminder that the contributor is responsible. It never blocks.
- **Size:** blocks above 20 MB and lists the heaviest media.
- **File name:** `<slug>.quizdock.zip`.

The CLI repeats the checks a bundle can prove, since a zip can come from anywhere: licence, language, a category (or, for a quiz made before it had one, at least one tag), size. More than three tags is a warning. Whether the quiz was *ready* only exists in QuizDock and is not checked again. Contributors who use this export should never see a red cross.

## Credits and rights

- **The contributor is responsible.** The CLI does not check credits. A media file without a credit shows up as a warning in the publication report, never as a failure.
- The guide warns about this clearly and points to reliable sources of open, free media.
- The licences the CLI checks: a quiz's and a theme's, against the allow-list `CC0-1.0`, `CC-BY-4.0`, `CC-BY-SA-4.0`; a font a theme imports, against the same list plus `OFL-1.1`. Credits for a theme's pictures, icons and sounds are a warning, as for a quiz's media.

## Publication (CLI, wrapped by the action)

On every push to the default branch:

1. **Validate each quiz folder, each theme folder, and each selection, on its own:**
   - bundle JSON Schema, at the pinned version;
   - every media the quiz uses is present;
   - total size;
   - quiz licence;
   - a valid language, and a category of the list or at least one tag.
2. **Isolate failures.** An invalid quiz is left out of the index and reported with a message that says what to fix *in QuizDock*. The others are still published: one broken quiz must not block a repository of ten.
3. **Build one reproducible zip per quiz** (`<slug>.quizdock.zip`) **and per theme** (`<slug>.quizdock-theme.zip`): entries sorted, a fixed date, everything deflated at QuizDock's level. The same files always give the same bytes, so the same sha256.
4. **Update a single rolling release** (tag `quizzes`). It uploads new or changed zips and deletes removed ones. Unchanged quizzes are never re-uploaded.
5. **Regenerate `index.json`** and attach it to the same release.

The CLI is a standalone Node script. It runs just as well in GitLab CI, Forgejo Actions or by hand, and it can write a plain static folder instead of a release. Only GitHub has a ready-made workflow today: the step that publishes the folder as a release on Gitea, Forgejo, GitLab or another forge is not written. Contributions are welcome.

### `index.json`

```json
{
  "format": "quizdock/index",
  "version": 1,
  "source": { "host": "github.com", "vendor": "alice", "repository": "quizdock-store-collection", "homepage": "https://…", "issues": "https://…" },
  "generatedAt": "2026-09-25T12:00:00Z",
  "quizzes": [
    {
      "id": "github.com/alice/world-capitals",
      "slug": "world-capitals",
      "url": "https://…/world-capitals.quizdock.zip",
      "preview": "https://…/world-capitals.quizdock.preview.webp",
      "sha256": "…",
      "size": 1843200,
      "bundleVersion": 3,
      "revision": 4,
      "title": "World capitals",
      "description": "…",
      "language": "en",
      "tags": ["geography"],
      "domain": "geography",
      "audience": "everyone",
      "difficulty": "easy",
      "license": "CC-BY-4.0",
      "questionCount": 20,
      "updatedAt": "2026-09-20T08:00:00Z",
      "kind": "quiz"
    }
  ],
  "themes": [
    {
      "kind": "theme",
      "id": "github.com/alice/themes/autumn",
      "slug": "autumn",
      "url": "https://…/autumn.quizdock-theme.zip",
      "preview": null,
      "sha256": "…",
      "size": 48200,
      "bundleVersion": 1,
      "name": "Autumn",
      "parent": "classic",
      "license": "CC-BY-4.0",
      "accessible": false
    }
  ],
  "selections": [
    {
      "kind": "selection",
      "id": "github.com/alice/selections/european-tour",
      "slug": "european-tour",
      "preview": null,
      "sha256": "…",
      "revision": 2,
      "updatedAt": "2026-12-29T20:00:00Z",
      "name": "European tour",
      "description": "…",
      "language": "en",
      "quizzes": [
        { "id": "github.com/alice/world-capitals", "address": "github.com/alice/quizdock-store-collection/world-capitals", "mode": "manual", "autoStart": true },
        { "id": "github.com/bob/rivers", "address": "github.com/bob/geography/rivers", "mode": "auto", "autoStart": true }
      ]
    }
  ]
}
```

Every entry says its `kind` (`quiz`, `theme`, `selection`); `themes` is empty in a source without themes. A quiz's `updatedAt` is its bundle's, and `null` for a bundle without one (the field is optional there): a reader must take both. An entry's `preview` is the address of its picture, or `null`: an author may put a `preview.webp`, or a `preview.png`, (500 kB at most) next to `quiz.json` or `theme.json`, which the action publishes beside the zip, never inside it. A reader shows its own default picture for an entry without one, and crops the picture to its own frame; an index published before the field has none, so a reader must take its absence. A reader of the first index version, which knows only `quizzes`, reads it unchanged. A theme's identity sits under `themes/`, so a quiz and a theme may share a slug.

A quiz's `domain` (its category), `audience` and `difficulty` came after the first indexes, which have none: a reader takes their absence, and `null`. A category it does not know counts as `other`; an audience or a difficulty it does not know says nothing.

A quiz's `revision` is its bundle's publication counter, or `null`; an index published before the field has none. It does not replace `sha256`, which alone says that a file changed: an author may publish a quiz again without moving its counter. It serves to compare a quiz with a copy that does not come from the store, one shipped with QuizDock.

A **selection**'s entry holds all of it, there is nothing else to download: its quizzes in order, as addresses only, each with its pace (`mode`, `manual` or `auto`) and whether it starts on its own (`autoStart`). Its `sha256` is that of what it says (its name, description, language and quizzes): a new number, another picture or a reference written another way do not change it. An index published before selections has no such list, and a reader from before ignores it.

URLs are absolute: QuizDock never builds a URL from a platform's naming scheme.

## Registry (`quizdock-store`)

`registry.json`, edited only by maintainers:

```json
{
  "format": "quizdock/registry",
  "version": 1,
  "sources": [
    {
      "host": "github.com",
      "vendor": "alice",
      "index": "https://github.com/alice/quizdock-store-collection/releases/download/quizzes/index.json",
      "addedAt": "2026-10-01"
    }
  ],
  "reports": "https://github.com/quizdock/quizdock-store/issues",
  "takedowns": "https://raw.githubusercontent.com/quizdock/quizdock-store/main/takedowns.json"
}
```

`reports` and `takedowns` are optional: a reader that knows neither reads the registry unchanged.

- **Registration, after the first successful publication.** The author fills the issue form (`.github/ISSUE_TEMPLATE/register.yml`, label `registration`) with their repository address and ticks the attestations: rights on the content and its media, credits given, licence among the three allowed, no guarantee on answers, removal only stops future downloads. The maintainer then reviews real quizzes, not an empty repository.
- **Reviewing a registration**, in the issue:
  1. The repository is public, and the last run of its *Publish quizzes* workflow is green.
  2. Its `index.json` (release `quizzes`) lists the quizzes; read them for acceptability only: nothing illegal or offensive, no obviously protected media. Answer accuracy is not reviewed.
  3. Accepted: add the source to `registry.json` in a pull request that closes the issue. Refused: say why in the issue and close it.
- **Known trade-off:** once a source is admitted, new quizzes in it are not reviewed, and an author can change a published quiz. Reports, takedowns and bans are the safeguard, as in Obsidian's model. A copy already imported by an instance is the instance's own: none of them changes it.

## Moderation (`quizdock-store`)

Each kind of decision has its own file, beside `registry.json`, so the registry every instance reads stays short.

- **Reports:** QuizDock's "Report a problem" link opens an issue on the registry's `reports` tracker, never the source's, with the quiz's address, source, registry and sha256 filled in: an author does not control where their own quizzes are reported. A registry without `reports` has no report link. Reports are issues, never a file: the forge carries their volume and their discussion, and nothing about a reporter is written in a file instances download.
- **Takedown** (`takedowns.json`, read by instances through the registry's `takedowns`): one quiz out, its author still a source. The common case: a doubtful picture from an author in good faith.

  ```json
  {
    "format": "quizdock/takedowns",
    "version": 1,
    "quizzes": [
      { "id": "github.com/alice/world-capitals", "address": "github.com/alice/quizdock-store-collection/world-capitals", "sha256": "…", "at": "2026-12-16", "reason": "Unlicensed photograph" }
    ]
  }
  ```

  With an `address`, that quiz alone is out (every one with that slug, when only its author's index names the repository); with the `id` alone, every quiz of the account with that slug. An older reader only knows the `id`. With a `sha256`, only that version is out, and the author's fixed version comes back by itself; without one, every version is. An instance that cannot read the file keeps the store open and logs it.
- **Ban** (`banned.json`, never read by instances): an account out for good, with its date and reason, kept as a public record. A ban is one pull request that adds the account to `banned.json` and removes its source from `registry.json`; the CI refuses a registry that lists a banned account, so a banned account cannot be admitted again.

  ```json
  {
    "format": "quizdock/banned",
    "version": 1,
    "accounts": [{ "host": "github.com", "vendor": "mallory", "at": "2026-12-16", "reason": "Offensive content" }]
  }
  ```

- **Removal without a ban** (an author leaving, a repository gone): the maintainer deletes the source from `registry.json`.

## On the QuizDock side: an inbound flow under a whitelist

- **`QUIZ_STORE_URL` is a whitelist of registries**, empty by default: **unset or empty, the flow is closed**, no store page, no outgoing request. The operator turns it on with the official registry, `https://raw.githubusercontent.com/quizdock/quizdock-store/main/registry.json`, or a closed store's.
- **Downloads may only reach the hosts on a second list**: the registry hosts plus the hosts named by the administrator, for example GitHub's release asset host. Every redirect is checked against this same list, and private or loopback addresses are refused.
- Everything read from a registry, an index or a zip is untrusted input: sha256 checked against the index, then the importer and its archive limits.

## Contributor guide

The step-by-step guide lives in [`CONTRIBUTING.md`](CONTRIBUTING.md). It stays on one screen: validation details, formats and CI internals belong in this specification, not in the guide.

## Running a closed store

See [`SELF-HOSTING.md`](SELF-HOSTING.md).

## To verify before writing the final guide

Run these tests with a brand-new GitHub account:

- [x] Workflows run in a repository created from the template, with no manual activation. *(2026-09-25: the initial commit of the new repository triggers the first run.)*
- [x] `permissions: contents: write` in the workflow is enough to create and update the release. *(2026-09-25, with a real QuizDock export: release created, unchanged zips kept by digest, errors annotated on the files.)*
- [ ] Whether two-factor authentication is required at once or after a grace period, for an account that pushes.
- [ ] After sign-up, GitHub brings the user back to the page they came from.
- [ ] Dragging a folder (with its `media/` sub-folder) onto GitHub's *Upload files* keeps its structure, in the common browsers.
- [ ] Whether "Use this template" proposes the template's name or leaves the field empty (the guide assumes the author types `quizdock-store-collection`).

Also note: the history keeps every version of `quiz.json` and each distinct media file once. Updating a quiz whose media did not change adds almost nothing.

## Out of scope for now

- Authenticated registries or sources.
- Signed indexes.
- Editorial curation, ratings.
- Pushing to an author repository from QuizDock.
