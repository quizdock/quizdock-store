# Bundle schemas

Copies of the JSON Schemas QuizDock publishes in its `schema/` folder, at the release tag below:

- `quiz-bundle.v11.json`, the quiz bundle manifest. The newest version validates every version up to its own, so the store keeps only that one, and reads up to that version.
- `theme-bundle.v1.json`, the theme bundle.

Tag: v0.20.0

QuizDock defines the format; this store never edits these files. To follow a new QuizDock release, replace them with the files at its tag and change the tag above: CI checks that each file is identical to QuizDock's at that tag (`npm run check:schemas`).
