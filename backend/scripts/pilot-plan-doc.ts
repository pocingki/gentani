import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { pilotPlanMarkdown } from "../src/pilot-plan";
const out = join(import.meta.dirname, "..", "..", "docs", "PILOT-TEST-PLAN.md");
writeFileSync(out, pilotPlanMarkdown());
console.log(`Ditulis: ${out}`);
