# Running your own server

One program, one data folder. It runs on anything that can run a container or Node 24.

## What the machine must give

| Need | Why |
|---|---|
| About 1.5 GB of memory free while a photo is cleaned, about 200 MB otherwise | the model works in a program of its own that ends after each photo |
| Runs all the time, and starts again after a restart | phones and agents reach it whenever they ask |
| Keeps its files across restarts and updates | the data folder holds every photo and account |
| An https address reachable from outside | the site on a phone, the camera, and agents |
| A copy of the data folder kept elsewhere | a lost disk would otherwise lose everything |

A garment takes under 1 MB with both of its pictures.

## Run it

**Container**, from the repository:
```bash
docker build -t daron .
docker run -d --name daron --restart unless-stopped -p 127.0.0.1:8080:8080 -v daron-data:/data \
  -e DARON_PUBLIC_URL=https://closet.example.com -e DARON_PROXIES=1 daron
```
`docker compose up -d` does the same from `docker-compose.yml`, with the settings in a file named `.env` beside it, and with
less that the container may do.

**Node 24**, no container:
```bash
npm ci && npm run model && npm run build
DATA_DIR=/path/to/data DARON_PUBLIC_URL=https://closet.example.com DARON_PROXIES=1 npm start
```

Put https in front with any reverse proxy or the host's own address. The proxy must pass the `Host` header. On a host
that mounts volumes owned by root, run the container as root or give the folder to the `node` user.

## First start

A new server has nobody in it. It writes a one-time link into `first-setup.txt` in the data folder, so that a stranger who
finds the address first cannot take the server:
```bash
docker exec daron cat /data/first-setup.txt
```
Where you cannot open a file, set `DARON_SHOW_SETUP_LINK=1`, read the link in the log, and remove the setting again. The
link dies with the first account, which manages the server. Everyone else joins by an invitation from the settings.

## Settings

All are environment variables, all optional.

| Name | Default | What it does |
|---|---|---|
| `DATA_DIR` | `./data` (`/data` in the container) | where everything is kept |
| `PORT` | `8080` | the port |
| `HOST` | `127.0.0.1` (`0.0.0.0` in the container) | who can reach the port |
| `DARON_PUBLIC_URL` | none | the server's https address. With one that is not https the server does not start. Turns on sign-in for AI apps, https-only cookies and right links |
| `DARON_PROXIES` | `0` | how many proxies stand in front. Set `1` behind one, or the limits on guessing count everyone as one |
| `DARON_AUTH_SECRET` | made once, in `auth-secret` | signs the sessions; at least 32 characters. Changing it signs everyone out |
| `DARON_SHOW_SETUP_LINK` | off | `1`: the first-setup link is also written to the log |
| `DARON_CITY` | תל אביב | whose forecast a new closet shows until its owner picks a city |
| `DARON_WEATHER` | on | `0`: no forecast is asked for; the site asks how it is outside |
| `DARON_TIME_ZONE` | `Asia/Jerusalem` | whose midnight ends a day |
| `DARON_MODEL` | `model/isnet-general-use.onnx` | the file of the background model |
| `DARON_CLEANER_MB` | `1800` | the most memory that cleaning one photo may take; past it the cleaning stops and the photo stays as it was |

What the server reaches by itself: Open-Meteo, for a city's place and forecast, and nothing else. It sends the city's name
and its position to two decimals. The library that runs the background model can record how it is used for its maker; the
server turns that off. Phones load everything, the typeface included, from the server.

## People, closets and agents

- A **person** has an account: email and password. The email is only a name to sign in with; the server sends no mail.
- Each person who opens an account of their own gets a **closet**. Its owner can invite others to look at it; they see the
  clothes and today's set, not the notes, the instructions or what was worn.
- The **server's admin** can invite people to closets of their own. They see that a closet exists, whose it is and how
  much room it takes, and not what is in it. But the admin can make a link that replaces a person's password, and whoever
  holds the machine can reach the files; say so to those you invite.
- An **agent** has its own connection. See [agents.md](agents.md).

## A forgotten password

The admin makes a one-time link in הגדרות → השרת. It works once, for a day, and signs the person out everywhere. An admin
who is locked out makes one on the machine:
```bash
docker exec daron node dist/cli.js reset-link name@example.com
```

## Command line

`npm run cli -- <command>`, or `docker exec daron node dist/cli.js <command>`:

| Command | Does |
|---|---|
| `setup-link` | the link for the first account, while there is none |
| `reset-link <email>` | a one-time link for a new password |
| `people`, `closets` | who and what is on the server |
| `check` | makes and checks a copy now |
| `restore <backup>` | puts a daily copy back, while the server is stopped (see Backups). What was there moves aside |

## Backups

Two kinds, in `backups/` inside the data folder:
- `daily-<date>`: data and pictures of one moment, opened and counted after it was written. The newest 14. A picture that
  did not change takes room once.
- `start-<time>`: the database files as they were before this start, so an update can be undone. The newest 10, and none
  when nothing changed since the last.

**To put a copy back**, stop the server and run the command on the same data:
```bash
docker stop daron
docker run --rm -v daron-data:/data daron node dist/cli.js restore daily-2027-01-31
docker start daron
```
On a host that runs one container and no commands beside it, make `node dist/cli.js restore daily-…` the start command
for one run, and then put the usual one back.

A `start-…` copy is put back the same way: the database files come from it, and the pictures that are there now stay. After
either, people sign in again and connect their agents again. A password that was changed since the copy stays the changed
one. The command names whoever was taken out since the copy and is in again, so that you can take them out again.

A garment that was deleted stays in the daily copies until newer ones take their place, 14 days on a server that always
runs. What a restore replaced waits in `backups/before-restore-<time>/`, pictures too, until you delete it.

They are on the same disk. **Copy `backups/` and `auth-secret` to another machine on a schedule.** A closet that was
removed waits in `removed-spaces/`.

## Updating

Pull the new code, build again, restart. To go back after a problem, run the older code and restore the
`start-…` copy from the time of the update: the new version made it at its first start, before it touched anything. Later
ones are already its own. That day's `daily-…` copy may already be the new version's.
