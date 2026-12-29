# Connecting an agent

Any AI app that takes an MCP server over HTTP can work with a closet. The address is `https://<your server>/mcp`; the
site's settings show it.

**With a key:** הגדרות → אג'נטים → לחבר אג'נט. The key is shown once, goes in the app's Bearer field, and works for 90
days.
**With an approval page:** where the server has `DARON_PUBLIC_URL`, an app that supports OAuth opens a page on the server,
and the signed-in person approves there.

## What it may do

| Permission | What it gives | At first |
|---|---|---|
| Looking | clothes, today's set, instructions, what was worn and what matches, as text | on |
| Editing | choosing the set, adding and correcting clothes, writing what was worn | off |
| Pictures | pictures of the sets it asks about, and the finished picture of the chosen set. They go to whoever runs the agent | off |

The owner changes these in the settings at any time. An agent of someone who was only invited to look gets the clothes and
today's set, as text. No agent deletes a garment, replaces the photo of one that is in the closet, or manages people, keys
or settings. A person has up to 20 agents in each closet. All of a person's agents
together make up to 240 calls a minute, one in each request, and see pictures 60 times in ten minutes.

## The tools

| Tool | Does |
|---|---|
| `get_preferences` | the city, the person's instructions to agents, days without a repeat |
| `match_sets` | sets that pass every check, with a tag for each reason. Those that suit the weather come first; beyond that, no order of quality |
| `list_garments`, `get_choice`, `get_history` | the clothes, today's set, what was worn |
| `draw_set` | one set by chance out of those that pass and suit the day best. Nobody weighed it, and nothing is written |
| `get_set_photos` | one picture for each set it asks about, up to six |
| `get_choice_picture` | the chosen set as one finished picture to pass on: the clothes, what each is, the day's weather |
| `set_choice`, `mark_worn` | writes the set for today; writes that it was worn, when the person said so |
| `add_garment`, `upload_link`, `update_garment` | adds a garment, gives a one-time link for a photo, corrects details |

A photo reaches the closet in one of two ways: inside `add_garment`, where the app can pass it, or through a link that
works once and for 30 minutes, which the person opens on their phone or the agent sends the file to. The link ends with
the agent's permission.

## The picture of the chosen set

The server draws it from the clothes, their details and the forecast, with no AI in it, and keeps no copy. It comes inside
the answer of `get_choice_picture`. An app that cannot pass a picture on from there can fetch the same file, a JPEG 1080
wide, with the same key: `GET /api/v1/choice/picture` with `Authorization: Bearer <key>`. The key goes to the address of the
MCP server and to no other. There is no address that opens without a key. It counts as one of the 60 pictures in ten minutes, and up to three wait
in line for each person. An agent of someone who was invited to look gets no
pictures.

## Skills

[skills/choose-outfit](../skills/choose-outfit/SKILL.md) says how to choose well from what the server allows, and
[skills/add-garment](../skills/add-garment/SKILL.md) how to fill the details from a photo. They are plain Markdown
instructions for any agent that reads skills. The tools explain themselves without them.
