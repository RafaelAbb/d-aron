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
| Pictures | pictures of the sets it asks about. They go to whoever runs the agent | off |

The owner changes these in the settings at any time. An agent of someone who was only invited to look gets the clothes and
today's set, as text. No agent deletes a garment, replaces the photo of one that is in the closet, or manages people, keys
or settings. A person has up to 20 agents in each closet. All of a person's agents
together make up to 240 calls a minute, one in each request, and see pictures 60 times in ten minutes.

## The tools

| Tool | Does |
|---|---|
| `get_preferences` | the city, the person's instructions to agents, days without a repeat |
| `match_sets` | sets that pass every check, with a tag for each reason, in no order of quality |
| `list_garments`, `get_choice`, `get_history` | the clothes, today's set, what was worn |
| `get_set_photos` | one picture for each set it asks about, up to six |
| `set_choice`, `mark_worn` | writes the set for today; writes that it was worn, when the person said so |
| `add_garment`, `upload_link`, `update_garment` | adds a garment, gives a one-time link for a photo, corrects details |

A photo reaches the closet in one of two ways: inside `add_garment`, where the app can pass it, or through a link that
works once and for 30 minutes, which the person opens on their phone or the agent sends the file to. The link ends with
the agent's permission.

## Skills

[skills/choose-outfit](../skills/choose-outfit/SKILL.md) says how to choose well from what the server allows, and
[skills/add-garment](../skills/add-garment/SKILL.md) how to fill the details from a photo. They are plain Markdown
instructions for any agent that reads skills. The tools explain themselves without them.
