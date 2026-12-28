# kit: accounts, access, sign-in for AI apps, backups

The parts of a small self-hosted server that are the same in every project. Nothing here knows about clothes, so
they can move to another server as they are.

| File | What it does |
|---|---|
| `accounts.ts` | One account per person (Better Auth: email, password, sessions), password resets without email |
| `access.ts` | Spaces (here: closets), who is in each and with which level, invitations, agent keys (hashed, never more than their person may do) |
| `oauth.ts` | Sign-in for AI apps (OAuth 2.1, PKCE, dynamic registration). A signed-in person approves |
| `http.ts` | Session and key checks for Express, same-origin check, slowing down guesses, one form for every refusal |
| `start-backup.ts`, `daily-backup.ts` | A copy of the data before each start, and one a day that is opened and counted after it was written |
| `log.ts` | The server's log, and `kind()`, which says what kind of error it was without its words |
