# Publish your quizzes, themes and selections to the QuizDock community store

For now, you need a GitHub account and [QuizDock](https://github.com/quizdock/quizdock): collections are published from GitHub, and other forges may follow.

Stuck, or new to all this? Ask in [Help with the store](https://github.com/orgs/quizdock/discussions/321): no question is too basic.

**Before you start (once)**

1. Create a GitHub account.
2. Open [quizdock/quizdock-store-collection](https://github.com/quizdock/quizdock-store-collection) → **Use this template** → **Create a new repository**. Keep the name `quizdock-store-collection` or choose your own, and keep it **Public**. Renaming it later breaks the links other authors made to your quizzes.

**Publish a quiz**

1. In QuizDock, open your quiz, choose **Publish**, switch **Community store** on, then **Done**. QuizDock asks for what is missing (licence, category, audience, difficulty) and gives you a `.quizdock.zip` file. In an older QuizDock, choose **Export for publication** in the quiz's menu instead.
2. **Unzip** it on your computer (double-click it, or right-click → *Extract all*). You get a folder.
3. In your repository, open the **quizzes** folder, click **Add file → Upload files**, drag **the whole folder** onto the page, then **Commit changes**.
4. A green check means it is published. A red cross links to a message saying what to fix in QuizDock.

**Publish a theme**

1. In QuizDock, open **Themes**, open your theme and choose **Export**. Give it a licence the store accepts (CC0, CC BY or CC BY-SA); a font you imported needs its own licence (OFL, CC0, CC BY or CC BY-SA).
2. **Unzip** the `.quizdock-theme.zip` file.
3. In your repository, open the **themes** folder (create it with **Add file → Upload files** the first time), drag **the whole folder** onto the page, then **Commit changes**.
4. The same green check or red cross tells you how it went.

**Publish a selection**

A selection is an ordered list of quizzes. It says where they are and holds no copy of them.

1. In QuizDock, open your selection, choose **More → Publish**, switch **Community store** on, then **Done**. QuizDock says first what each quiz still needs, then gives you a `.quizdock-selection.zip` file.
2. **Unzip** it.
3. In your repository, open the **selections** folder (create it with **Add file → Upload files** the first time), drag **the whole folder** onto the page, then **Commit changes**.
4. Your own quizzes must be in **quizzes** too: a red cross names the one that is missing. Quizzes by other authors stay in their collections.

**Join the store (once, after your first green check)**

Fill in the [registration form](https://github.com/quizdock/quizdock-store/issues/new?template=register.yml). A maintainer looks at your quizzes, usually within a week. After that, everything you publish in this repository appears in the store.

**A second collection:** make another repository from the template, under another name, and fill in the form for it too.

**Update a quiz, a theme or a selection:** make its file again, unzip it, and upload the folder over the old one (delete the old folder if its name differs). **Remove it:** delete its folder.

**Add a picture (optional):** put a file named `preview.webp` in the quiz's or the theme's folder, next to `quiz.json` or `theme.json` (`preview.png` works too; WebP is much lighter for a photograph). A store shows it on the card, cropped to its frame, so keep the subject in the middle; 1280 × 720 is plenty, 500 kB the most. Without one, the store shows its own default picture. A selection brings its own from QuizDock, or shows its quizzes'.

**Sort your collection (optional):** inside **quizzes**, **themes** and **selections** you may make folders of your own, up to three levels deep (`quizzes/geography/europe/…`), and put the quiz and theme folders in them. Nothing changes for the store.

> ⚠️ **You are responsible for every image, icon, sound and video you publish.**
> Only use media you made yourself, or media under an open licence that allows
> reuse (CC0, CC BY, CC BY-SA; avoid "NC" and "ND"), and credit them in QuizDock.
> Reliable sources: [Wikimedia Commons](https://commons.wikimedia.org),
> [Openverse](https://openverse.org), [Freesound](https://freesound.org)
> (check each sound's licence), [NASA Image Library](https://images.nasa.gov).
> A quiz reported for infringing media is removed. An account that publishes illegal or offensive content is banned from the store.

**Media:** export from QuizDock, which makes them light. If your browser can't convert a file, prepare it with the tool of your choice before adding it to QuizDock.

**Good to know:**
- Nobody checks that the answers are right.
- A removed quiz is no longer offered, but copies already imported stay.
