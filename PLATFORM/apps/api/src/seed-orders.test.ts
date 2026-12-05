import { afterAll, beforeAll, expect, it } from "vitest";
import { createDb, type DbHandle } from "./db/client";
import { orders } from "./db/schema";
import { seed } from "./seed-data";
import { seedDemoOrders } from "./seed-orders";

let handle: DbHandle;
beforeAll(async () => {
  handle = await createDb();
  await seed(handle.db);
}, 60_000);
afterAll(async () => handle.close());

it("demo siparişleri gerçek akıştan geçer ve her durumu kapsar", async () => {
  const r = await seedDemoOrders(handle.db);
  expect(r.orders).toBe(12);
  const rows = await handle.db.select({ status: orders.status }).from(orders);
  const statuses = new Set(rows.map((x) => x.status));
  for (const s of ["COMPLETED", "DELIVERED", "SHIPPED", "PAID_HELD", "DISPUTED"]) expect(statuses.has(s as never)).toBe(true);
}, 60_000);
