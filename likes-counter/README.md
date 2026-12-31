# The likes counter

Counts the likes of a store's quizzes. A host likes a quiz from QuizDock; the counter keeps the quiz's address, the day and the hash of a random number, nothing about the host nor their server.

The public store runs it as a Cloudflare Worker. A closed store may run its own with Docker:

```sh
cd likes-counter
REGISTRY_URL=https://forge.acme.local/quizzes/registry.json docker compose up -d
```

It listens on port 8080 (`PORT` changes it) and keeps its database in the `likes` volume. Behind a reverse proxy of yours, set `BEHIND_PROXY=true`, so that the daily limit (`DAILY_LIMIT`, 200 likes per address) counts each server and not the proxy.

Its registry's quizzes are read when it starts, then every hour, and when it is asked for one it does not know, every five minutes at most.

## Requests

| Request | Answer |
| --- | --- |
| `PUT /likes/<token>`, body `{ "address": "<address>" }` | `204`, counted once however often it is sent; `404` for a quiz the store does not offer, `429` past the daily limit, `503` while the store cannot be read |
| `DELETE /likes/<token>` | `204`, whether it was there or not |
| `GET /likes.json` | the totals, of the quizzes liked at least once |

A QuizDock from before addresses said the repository sends `{ "quiz": "github.com/alice/world-capitals" }`. Such a like is counted under that name, which a newer QuizDock adds to the other. This is temporary.

`<token>` is 128 random bits in base64url (22 characters), drawn by the caller for that one like. Whoever holds it may withdraw the like.

```json
{
  "format": "quizdock/likes",
  "version": 1,
  "generatedAt": "2027-01-10T04:00:00.000Z",
  "quizzes": { "github.com/alice/quizdock-store-collection/world-capitals": 12 }
}
```

## Addresses

A sender's address is only used for the daily limit: hashed with bytes drawn each day, and erased with them the next. An IPv6 sender is its /64. No request is logged.

## The public one

`run.sh` handles it with wrangler in a container: `run.sh test`, `run.sh d1 migrations apply quizdock-store-likes --remote`, `run.sh deploy`. Its database is in the European Union. `.github/workflows/likes.yml` brings its totals beside the registry every day, in `likes.json`.
