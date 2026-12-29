# Changelog

What changed for whoever uses it, the newest first. Versions follow [semantic versioning](https://semver.org).

## 0.3.0, 2026-12-29

- Rain, cold and heat no longer keep a garment or a set out. What suits the day comes first, and the rest can be chosen
  too, with a note such as "not for rain". Rain matters only for shoes and a jacket.
- The chosen set says in one line what it lacks for the day. A draw takes from the sets that suit the day best, so it works
  on a rainy day and in a closet without a jacket.
- An outline shows each kind of garment that the closet has none of, on "Today" and at the end of the closet. Pressing it
  opens the adding screen for that kind. What is only in the wash is not called missing.
- For agents: `match_sets` gives the sets that suit the weather first and says what in the others does not (`suitsTheDay`,
  `noLayer`, `notForToday`), `draw_set` and `set_choice` say the same, and `weather` is no longer a check that fails.
- "Good in rain" is shown only on shoes and jackets, where it is used.
- A search that cannot give a set, for example by a colour that only a bag has, ends at once and no longer holds the server.
- No change in the database.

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
