// `npm run schemas`: write schema/*.json from the lists the parser uses.
import fs from "node:fs";
import { schemaFiles } from "../dist/assets/schema.js";

for (const [name, text] of Object.entries(schemaFiles())) {
  fs.writeFileSync(new URL(`../schema/${name}`, import.meta.url), text);
  console.log(`wrote schema/${name}`);
}
