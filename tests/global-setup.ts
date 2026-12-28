import { buildAll } from "../scripts/build.mjs";
/** The site's files and the cleaning program, from the source as it is now. */
export default async function setup() { await buildAll(); }
