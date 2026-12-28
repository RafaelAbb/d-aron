# How it is built

One Node program with no framework on the screen, a folder of SQLite files and pictures, and a second program that wakes
only to clean a photo.

```
phone ── /, /api/v1 ──┐
                      ├─ app.ts ─ closet/closet.ts ─┬─ store.ts    closet.db (five tables)
agent ── /mcp ────────┘   (who)     (what is        ├─ photos.ts   photos/*.webp
one-time link ─ /upload   allowed)   allowed)       ├─ cutouts.ts ─ cut-worker.ts (a program of its own)
                                                    └─ core/match.ts, also used by the site
```

| Part | What it holds |
|---|---|
| `src/core` | the words of the closet and the matching rules. Used by the server and by the site |
| `src/server/closet` | one closet: data, photos, cleaning, weather. `closet.ts` is the only way in, for people and for agents |
| `src/server/kit` | accounts, access, OAuth, backups. Knows nothing about clothes |
| `src/server/route.ts`, `contract.ts`, `api.ts` | the API as a table: who may call, what goes in, what comes out |
| `src/server/mcp.ts` | the agents' tools |
| `src/site` | the site. Plain TypeScript, bundled by esbuild |

## Data

Each closet is a folder: `closet.db` and `photos/`. Accounts are in `accounts.db` beside the closets.

| Table | A row is |
|---|---|
| `garments` | a garment: name, type, colours, pattern, warmth, dressiness, styles, state, rain, cut, note |
| `photos` | a picture of a garment, original or clean: file, which one is shown, fingerprint, date, who cleaned it |
| `preferences` | one row: city, instructions to agents, days without a repeat |
| `choices` | one row for each person: a garment id for each type |
| `history` | what a person wore on a day: a garment id for each type |

What can be worked out has no column: when a garment was last worn, what it goes with. The weather is never stored.

## The API

`/api/v1/openapi.json` describes every address (OpenAPI 3.1). It is built from the same table that serves them, so the two
cannot differ. Input is checked against that table, and unknown fields are refused. A refusal is a problem document
(RFC 9457): `{"type":"about:blank","title":"Unprocessable Content","status":422,"detail":"…","errors":[…]}`. The words in
`detail` are for people, in Hebrew.

**Removing a background, on its own:** `POST /api/v1/cutouts` with a photo as the body (`image/jpeg`, `image/png` or
`image/webp`, up to 15 MB and 50 megapixels) answers with a WebP on a clear ground. `Cutout-Box` says where in the photo
the garment was. Nothing is kept. It opens for a signed-in person who may edit, and for an agent's key with editing. The
site and the agents' `add_garment` go through the same code. Another service can take the model's place: write a `Cleaner`
(one function: photo in, picture with a clear ground out) and pass it in `start.ts`.

## Photos

A photo is opened, checked (a real JPEG, PNG or WebP, by its content and not its name; size; pixels) and written again:
upright, at most 1600 points, WebP, with nothing the camera wrote in it, such as the place. That reduced copy is what the
closet calls the original. The clean one is at most 1000 points. A new photo of a garment that is
already there is first a garment of its own, and takes the old one's place only on a yes.

**The picture of a set** is drawn by `closet/card.ts` when someone asks for it: the clothes, their details, and the weather in
fixed words. Its ground, icons and logo are drawn once, by `npm run build`, because the running server refuses to open
SVG. Pictures are drawn one at a time, and none is kept.

## Security

Checked against OWASP Top 10, ASVS and the OWASP MCP Top 10. What holds it:

- **Sessions** are cookies that scripts cannot read, only over https where there is a public address. Every change must
  come from the site's own pages. The page allows no script but its own.
- **Passwords** are hashed (scrypt), at least 10 characters, and not one of those that everybody tries first. Wrong tries
  slow down by address and by account, and every wrong try gets one answer. After 100 of them in an hour an account opens
  only from addresses it was opened from before, so trying someone's mail does not keep them out at home. There is no second
  factor. A session lasts 60 days from its last use.
- **Keys** are kept only as hashes, are at most what their person may do, end after 90 days, and end with the person's
  access. An agent's key opens `/mcp`, `/cutouts` and
  `/choice/picture`, and never the rest of the API.
- **Who is asking** is checked after the whole request arrived, right before the work, so nobody finishes with a
  permission that ended while they were still sending.
- **OAuth** for apps: PKCE and no client secrets, exact return addresses, tokens for this server only, and an approval
  page that says where it returns to. Nobody is sent on to an app before a person answered.
- **Large bodies** are read only for someone who may send one, six at a time and two for one person, stay counted until they
  were answered, and are not unpacked. Any other body has 15 seconds to arrive.
- **Closets are apart:** the closet comes from the person's membership and never from a garment's id. Another's id gets the
  same answer as one that does not exist.
- **Pictures** are served only to those who see the closet, and are never cached by anything between.
- **A photo** is known by its first bytes, and the picture library may open three formats and no other. Cleaning runs in a
  program of its own with no secrets in its surroundings, one photo at a time, with limits on time, memory and waiting.
- **Agents' tools** cannot delete or manage. Letters that cannot be seen are refused in names and notes. Clothes' names and notes reach an agent as data, and it is told that they are
  not instructions. What an agent writes is shown on the site as text only.
- **The log** holds what happened and to which id, never names, addresses or what was typed.
