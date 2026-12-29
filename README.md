# D-Aron

A private digital closet on a server of your own: photos of your clothes without their backgrounds, one set chosen for
today, and tools that let an AI agent choose it with you.

**עברית:** ארון בגדים דיגיטלי פרטי. מצלמים בגד, הרקע יורד בשרת שלך, ומסך "היום" מראה סט אחד שאפשר להחליף בו כל בגד. אג'נט יכול לבחור את הסט לפי הוראות שכתבת במילים שלך.

- **Adding a garment:** a photo, a short form filled by pressing, and the background comes off. A yes puts it in the closet.
- **Today:** one set. Pressing a garment changes only it, and first shows what fits the rest, with a tag for each reason.
  Or a draw: a set by chance out of those that suit the day best.
- **What goes with what** is checked by plain rules: a shared style, related colours, the wash, and what was
  worn too recently. What suits the weather comes first, and nothing is kept out for it. The server never says what is prettier. ([docs/matching.md](docs/matching.md))
- **Agents** connect by MCP with a key of their own, look only until you allow more, and get pictures only if you say so:
  among them one finished picture of today's set with the weather, to show you in the conversation.
- **Private:** people join by invitation only. Photos are cleaned on your server and are not sent anywhere.

The site is in Hebrew, for phones first, with a light and a dark look.

## Try it

Node 24:

```bash
npm install
npm run model       # once: the model that removes backgrounds, 170 MB
npm run demo        # sample clothes on http://localhost:8090
```

## Use it

| You want | Read |
|---|---|
| To run a server | [docs/self-hosting.md](docs/self-hosting.md) |
| To connect an agent | [docs/agents.md](docs/agents.md), and the skills in [skills/](skills) |
| To call the API | `/api/v1/openapi.json` on any running server (OpenAPI 3.1) |
| To know how it is built | [docs/architecture.md](docs/architecture.md) |
| To change it | [CONTRIBUTING.md](CONTRIBUTING.md) |

This repository holds no personal data: closets live only on the servers that people run.

## Licence

[PolyForm Noncommercial 1.0.0](LICENSE): free to use, change and share for any noncommercial purpose. The model that
removes backgrounds is not part of the repository and has terms of its own: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
