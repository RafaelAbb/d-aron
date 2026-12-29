# What goes with what

`src/core/match.ts` is the one place that decides. The server uses it for agents and the site uses the same file, so both
always say the same. Every check answers yes or no and has a fixed tag. Nothing gives a score or an order: choosing the
better of two sets that pass is for the person, or for their agent.

| Tag | A set passes when |
|---|---|
| `style` | one style is shared by every garment that has a style written. A garment without one fits all |
| `color` | in every pair, one of the two is neutral, or their strong colours are one colour in its tones or neighbours |
| `wash` | nothing is in the wash or gone from the closet |
| `recent` | nothing was worn within the days set for its type. At first 7 for tops and dresses, 0 for the rest |
| `missing` | it has shoes, and a top with a bottom or a dress |

**Colours.** Neutral: white, black, grey, silver, navy, denim, beige, cream, brown, gold. The others stand on a colour
wheel of 12 parts: red, burgundy and pink at 0, orange 2, yellow 4, green 6, turquoise 7, blue and light blue 8, purple
10. Up to 2 parts apart are neighbours. This is the common "one colour, neighbouring colours, or colour on neutrals"
advice as a rule; colours far apart can look good on purpose, which is why this check can be left out.

**An exact colour** counts as the named colour that looks closest to it, by distance in OKLab, a space where equal steps look
equal. Each name has a few shades of its own in `src/core/color.ts`, so that a dark green is not taken for a brown. The
closest name is used for matching, for filters, for the garment's own name and for the question about a likeness.

**Weather** keeps nothing out. It is told beside a garment or a set, and what suits the day comes first: in a change of
one garment, in the sets that an agent gets, and in a draw. It goes by the hours 6 to 22: rain means a chance above 50%,
hot means above 25°.

- Below 10°, a difference of 8° or more, or rain that is not on a hot day: a set without a layer says so.
- Hot: a note on warmth 4 or 5, and on a layer unless the difference asks for one.
- Rain: a note on shoes and a layer that are not marked for rain. Nothing else is looked at: trousers, tops,
  dresses, hats and bags go in any rain.
- A note on a sun hat (warmth 1) below 20°.

When a layer is asked for, a set without one is found only where no layer goes with the rest of it as well for the day. The tag `weather`
is given only as a reason for, to a set that has something for the day and nothing against it. An agent gets the same
facts as `suitsTheDay`, `noLayer` and `notForToday`.

Without a forecast nothing is said about the weather, unless the person says that it is cold, mild or hot.

On a day that asks for a layer there are two searches, with a layer and without. A search looks at up to 300,000 combinations and keeps up to 20,000 sets; past that it searches
again with an equal part for each garment, so that none is left out for its place in the closet, and says that there may be more. Of more than 1,000 sets,
some from everywhere among them are shown, and up to 220 in all.
The searches that only explain why there are few sets stop at 50,000, so in a very large closet their counts are "at least".

**A draw** takes one of the sets that pass and suit the day best, each with the same chance, and other clothes than now if there are
others: from the next best when the best is the one that is on now. When the search was cut short, it is one of the sets that were found. A hat and a bag are not drawn. The person's instructions to agents are not checked by it: the server does not read them.

**What is missing.** A kind of garment that the closet has none of is shown as an outline on the site. It is worked out from
the garments, and nothing is kept about it. A kind that is all in the wash, or waits for its photo, is not missing.

**Not checked yet:** how dressy each garment is, and patterns together. Both are kept with every garment. An agent is told
to judge them itself.

## The same garment twice

A new photo gets a fingerprint of its shape and light (256 bits). In our trials with real photos, the same garment
turned and lit differently differed in 47 to 114 of them, and different garments in 86 or more, with a middle of 122. The
two overlap, so a likeness only ever asks a question, and only when the type is the same, a colour is shared and at most
104 bits differ.
