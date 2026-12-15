# Remaining actions

For `quizdock/quizdock-store` and the author template `quizdock/quizdock-store-collection`, until the store opens. The template gets no TODO file of its own: everything in it is copied into every author repository.

## Waiting on QuizDock

- [x] A QuizDock release whose community page reads quizzes of every version (its page, since v0.13.0, reads up to version 6). Until then the released instances cannot show the quizzes QuizDock exports now.

## Checks with a brand-new GitHub account

- [x] Dragging a folder with its `media/` sub-folder onto *Upload files* keeps its structure, in the common browsers. Checked 2026-12-15.
- [x] Two-factor authentication: not asked of a new account publishing its first collection (2026-12-15).
- [ ] After sign-up, GitHub brings the user back to the page they came from. Not checked yet; the guide does not rely on it.
- [x] *Use this template*: the name field is empty, as the guide assumes (2026-12-15).

Each answer updates `CONTRIBUTING.md`, the template's `README.md` and the checklist at the end of `SPECIFICATION.md`.

## Samples and site

- [x] `quizdock-store-samples`, created from the template, publishes QuizDock's sample quizzes (generated at each QuizDock release).
- [x] An end-to-end trial: a trial registry on a branch, read by a QuizDock dev instance; `main`'s registry stays empty.
- [x] The site's `/store` page and `store.json`, built from the registry.

## Opening

- [x] quizdock-store: remove "Submissions are not open yet" from `README.md` and `CONTRIBUTING.md`.
- [x] Both repositories: drop "(in preparation)" from their GitHub description.
- [x] Seed `registry.json` with `quizdock-store-samples`, so the catalogue is not empty on day one.

## After opening

- [ ] Robustness at scale: a repository with many quizzes, quizzes near 20 MB, GitHub API limits on release assets.
- [ ] Practise the review procedure on the first registrations and adjust the form if needed.
