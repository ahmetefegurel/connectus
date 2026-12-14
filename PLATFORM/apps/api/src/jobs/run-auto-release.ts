/**
 * Cron ile çalıştırılır (ör. saatte bir): kargo teslim senkronu + kabul penceresi dolan siparişlerin hakedişi
 * + vadeli alım hatırlatma ve gecikme takibi.
 * Not: Gerçek PSP adaptörü bağlandığında mockIntegrations yerine o kullanılmalı.
 */
import { DEFAULT_FEE_CONFIG } from "@tedarikhub/shared";
import type { AppContext } from "../app";
import { config } from "../config";
import { createDb } from "../db/client";
import { mockIntegrations } from "../integrations";
import { systemClock } from "../lib/core";
import { autoReleaseDue, syncCarrierDeliveries } from "../modules/trade/service";
import { runVadeCollections } from "../modules/vade/plans";

const { db, close } = await createDb({ url: config.databaseUrl, pgliteDataDir: config.pgliteDataDir });
const ctx: AppContext = { db, integrations: mockIntegrations(), clock: systemClock, feeConfig: DEFAULT_FEE_CONFIG, enableDevRoutes: false, llm: null };
console.log("carrier sync:", await syncCarrierDeliveries(ctx));
console.log("auto release:", await autoReleaseDue(ctx));
console.log("vade:", await runVadeCollections(ctx));
await close();
