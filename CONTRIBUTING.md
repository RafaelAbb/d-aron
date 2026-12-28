# Contributing

Bug reports, fixes and improvements are welcome.

## Never share a real closet

Not in issues, pull requests, tests, screenshots or logs: no real person's photos, names, keys or server addresses. Tests
draw their own photos, and the demo uses the public-domain ones in `demo/`.

## Set up

```bash
npm install          # Node 24
npm run model        # once; without it the tests of the real cleaning are skipped
npm run demo
npm test
```

## Before a pull request

```bash
npm run typecheck && npm test
```
- One thing per change, with a test, and a line in [CHANGELOG.md](CHANGELOG.md).
- The screen, the database and the skills change together.
- A released step in `closet/store.ts` is never changed; a new one is added.
- A new address goes through `route.ts`, so that its input is checked and it is in the description.
- Screens: an open window freezes the page behind it and closes on a tap outside; pulling down at the top refreshes; a
  sheet closes by dragging its top edge down; no red dots, no page that jumps after a press.
- Skills ask for kinds of data, not for one product, and name no particular AI product.
- Code copied from elsewhere needs a licence that allows it, named in the pull request and in THIRD_PARTY_NOTICES.md.

By contributing you agree that your contribution is under the project's licence and that you have the right to give it.

## Security

Never report a hole in a public issue. See [SECURITY.md](SECURITY.md).
