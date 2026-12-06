// Writes docs/drs-order-v1.schema.json from the zod source of truth.
// Run: npm run schema
import { writeFileSync } from "node:fs";
import { z } from "zod";
import { OrderEmailSchema } from "../src/lib/order-schema.ts";

const schema = z.toJSONSchema(OrderEmailSchema, { target: "draft-2020-12", unrepresentable: "any" });
writeFileSync(
  new URL("../docs/drs-order-v1.schema.json", import.meta.url),
  JSON.stringify({ $id: "https://drscustoms.com/schemas/drs-order-v1.json", title: "DRS Customs order email (drs-order/v1)", ...schema }, null, 2) + "\n",
);
console.log("wrote docs/drs-order-v1.schema.json");
