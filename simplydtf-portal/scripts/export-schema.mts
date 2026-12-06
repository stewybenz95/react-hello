// Writes docs/sdtf-order-v1.schema.json from the zod source of truth.
// Run: npm run schema
import { writeFileSync } from "node:fs";
import { z } from "zod";
import { OrderEmailSchema } from "../src/lib/order-schema.ts";

const schema = z.toJSONSchema(OrderEmailSchema, { target: "draft-2020-12", unrepresentable: "any" });
writeFileSync(
  new URL("../docs/sdtf-order-v1.schema.json", import.meta.url),
  JSON.stringify({ $id: "https://yourdomain.com/schemas/sdtf-order-v1.json", title: "Simply DTF order email (sdtf-order/v1)", ...schema }, null, 2) + "\n",
);
console.log("wrote docs/sdtf-order-v1.schema.json");
