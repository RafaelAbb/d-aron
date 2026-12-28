# What goes with what

`src/core/match.ts` is the one place that decides. The server uses it for agents and the site uses the same file, so both
always say the same. Every check answers yes or no and has a fixed tag. Nothing gives a score or an order: choosing the
better of two sets that pass is for the person, or for their agent.

| Tag | A set passes when |
|---|---|
| `style` | one style is shared by every garment that has a style written. A garment without one fits all |
| `color` | in every pair, one of the two is neutral, or their strong colours are one colour in its tones or neighbours |
| `weather` | see below |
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

**Weather**, by the hours 6 to 22: rain means a chance above 50%, hot means above 25°.

- Below 10°, a difference of 8° or more, or rain that is not on a hot day: a layer is needed.
- Hot: nothing with warmth 4 or 5, and no layer unless the difference asks for one.
- Rain: shoes and layer that suit rain.
- A sun hat (warmth 1) only from 20°.

Without a forecast the weather is not checked, unless the person says that it is cold, mild or hot.

A search looks at up to 300,000 combinations and keeps up to 20,000 sets; past that it searches
again with an equal part for each garment, so that none is left out for its place in the closet, and says that there may be more. Of more than 1,000 sets,
some from everywhere among them are shown, and up to 220 in all.

**A draw** takes one of the sets that pass, each with the same chance, and other clothes than now if there are
others. When the search was cut short, it is one of the sets that were found. A hat and a bag are not drawn. The person's instructions to agents are not checked by it: the server does not read them.

**Not checked yet:** how dressy each garment is, and patterns together. Both are kept with every garment. An agent is told
to judge them itself.

## The same garment twice

A new photo gets a fingerprint of its shape and light (256 bits). In our trials with real photos, the same garment
turned and lit differently differed in 47 to 114 of them, and different garments in 86 or more, with a middle of 122. The
two overlap, so a likeness only ever asks a question, and only when the type is the same, a colour is shared and at most
104 bits differ.
