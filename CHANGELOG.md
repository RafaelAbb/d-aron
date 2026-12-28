# Changelog

What changed for whoever uses it, the newest first. Versions follow [semantic versioning](https://semver.org).

## 0.2.0, 2026-12-28

- An exact colour for a garment, from the phone's colour picker, also with an agent (`#rrggbb`). It is shown as it is, and
  counts as the named colour it is closest to, so matching and filters work as before.
- "Today" can draw a set by chance out of all that pass the checks. It says that it was a draw, and the set from before is
  one press away. For agents: `draw_set`, which writes nothing.
- A picture of the chosen set, with what each garment is and the day's weather. The server draws it when it is asked for,
  always in the same way, and does not keep it. For agents with the pictures permission: `get_choice_picture`, or the same
  picture as a file from `/api/v1/choice/picture`.
- A page that stayed open while the server was updated loads itself again when they come back to it.
- No change in the database.

## 0.1.0, 2026-12-28

The first version.

- A closet of clothes with photos: a short form filled by pressing, the background removed on the server, straightening
  and cropping, and the original kept beside the clean one.
- A question when a new garment looks like one that is already there.
- "Today": one chosen set, a change of one garment at a time with only what fits first, and a history of what was worn.
- Matching by a shared style and related colours, with the weather, the wash and days without a repeat for each type.
- Instructions for agents in the person's own words.
- Sign-in by email and password, invitations to look at a closet, a closet of their own for others on the same server.
- Agents by MCP: a key or an approval page, looking only until more is allowed, pictures as a permission of its own, and
  one-time links for photos.
- An API with an OpenAPI description, and an address of its own for removing a background.
- A daily backup of data and pictures, and a command that puts one back.
