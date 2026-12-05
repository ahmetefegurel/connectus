import { describe, expect, it } from "vitest";
import { costUsd, priceFor } from "./cost";

describe("costUsd", () => {
  it("giriş ve çıkış tokenlarını ayrı fiyatlar", () => {
    const p = { inPerM: 0.35, outPerM: 1.5 };
    expect(costUsd({ inputTokens: 1_000_000, outputTokens: 0 }, p)).toBeCloseTo(0.35);
    expect(costUsd({ inputTokens: 5_000, outputTokens: 300 }, p)).toBeCloseTo(0.0022);
  });

  it("eksik usage alanlarını sıfır sayar", () => {
    expect(costUsd({}, { inPerM: 1, outPerM: 1 })).toBe(0);
  });

  it("Muse Glimmer için Gateway fiyatını kullanır", () => {
    expect(priceFor("meta/muse-glimmer-30b")).toEqual({ inPerM: 0.35, outPerM: 1.5 });
  });
});
