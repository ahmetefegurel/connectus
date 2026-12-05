import { describe, expect, it } from "vitest";
import { compareCount, detectIntent } from "./agent";

describe("AI Mod kural yolu", () => {
  it("niyet: sekme yoksa anahtar kelimeden", () => {
    expect(detectIntent("Ayda 5.000 tişört", "auto")).toBe("kaynak");
    expect(detectIntent("Limonlu Örme ihtiyacımı karşılar mı?", "auto")).toBe("denetim");
    expect(detectIntent("İlk 3 üreticiye hedef 85 TL ile teklif iste", "auto")).toBe("pazarlik");
    expect(detectIntent("ne olursa", "denetim")).toBe("denetim");
  });

  it("karşılaştırılacak sayı", () => {
    expect(compareCount("İlk ikisini karşılaştır")).toBe(2);
    expect(compareCount("ilk 4 üreticiyi karşılaştır")).toBe(4);
    expect(compareCount("karşılaştır")).toBe(3);
  });
});
