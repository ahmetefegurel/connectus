import { afterEach, describe, expect, it, vi } from "vitest";
import { fallbackModelId, modelIdFor } from "./client";

afterEach(() => vi.unstubAllEnvs());

describe("görev → model yönlendirmesi", () => {
  it("varsayılan: rfq, hs, explain Muse'a; ajan ve belge Claude'a", () => {
    expect(modelIdFor("rfq")).toBe("meta/muse-glimmer-30b");
    expect(modelIdFor("hs")).toBe("meta/muse-glimmer-30b");
    expect(modelIdFor("discovery")).toMatch(/^anthropic\//);
    expect(modelIdFor("doc")).toMatch(/^anthropic\//);
  });

  it("Muse görevlerinin yedeği Claude, Claude görevlerinin yedeği yok", () => {
    expect(fallbackModelId("rfq")).toMatch(/^anthropic\//);
    expect(fallbackModelId("discovery")).toBeNull();
  });

  it("AI Mod görevleri her zaman Muse ile başlar, yedeği Claude", () => {
    vi.stubEnv("MUSE_TASKS", "rfq");
    for (const t of ["aimode", "compare", "vet", "negotiate"] as const) {
      expect(modelIdFor(t)).toBe("meta/muse-glimmer-30b");
      expect(fallbackModelId(t)).toMatch(/^anthropic\//);
    }
  });

  it("MUSE_TASKS ile belge analizi de Muse'a alınabilir", () => {
    vi.stubEnv("MUSE_TASKS", "rfq,hs,explain,doc");
    expect(modelIdFor("doc")).toBe("meta/muse-glimmer-30b");
  });
});

describe("erişim kesici", () => {
  it("kredi/yetki hatasında modeli 5 dk kapatır, diğer hatalarda kapatmaz", async () => {
    const { modelBlocked, noteModelError } = await import("./client");
    expect(noteModelError(new Error("timeout"))).toBe(false);
    expect(modelBlocked()).toBeNull();
    const gatewayErr = Object.assign(new Error("To use free AI Gateway credit, add a credit card"), { statusCode: 403 });
    expect(noteModelError(gatewayErr)).toBe(true);
    expect(modelBlocked()).toMatch(/kart gerekli/);
  });
});

describe("erişim kesici mesajı", () => {
  it("kendini tekrar sarmaz", async () => {
    const { modelBlocked, noteModelError } = await import("./client");
    noteModelError(new Error("Model erişimi yok: AI_GATEWAY_API_KEY ortam değişkeni eksik (.env.local)"));
    noteModelError(new Error(modelBlocked()!));
    expect(modelBlocked()!.match(/Model erişimi yok/g)).toHaveLength(1);
  });
});
