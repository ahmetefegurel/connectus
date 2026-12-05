import { router } from "expo-router";
import { useEffect, useMemo, useState } from "react";
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { PhotoPicker } from "@/src/components/PhotoPicker";
import { Button, Card, Chip, Field, Notice, SectionTitle, Segmented, SwitchRow, colors, styles } from "@/src/components/ui";
import { api, errorMessage } from "@/src/lib/api";
import { VAT_OPTIONS } from "@/src/lib/constants";
import { formatTL, packLabel, parseNonNegativeInt, parsePositiveInt, parseTLToKurus } from "@/src/lib/format";
import type { Category, CreateProductInput, PackType } from "@/src/lib/types";

type SizeRow = { size: string; count: number };
type VariantRow = { key: number; color: string; stockPacks: string };
type TierRow = { key: number; minPacks: string; price: string };

/** Merter'de yaygın seri dağılımları */
const SIZE_PRESETS: { label: string; rows: SizeRow[] }[] = [
  {
    label: "S-M-L-XL 1-2-2-1",
    rows: [
      { size: "S", count: 1 },
      { size: "M", count: 2 },
      { size: "L", count: 2 },
      { size: "XL", count: 1 },
    ],
  },
  {
    label: "36-44",
    rows: ["36", "38", "40", "42", "44"].map((size) => ({ size, count: 1 })),
  },
  {
    // Tek beden (standart) ürünler: seri içi adet kullanıcı tarafından değiştirilebilir
    label: "Standart",
    rows: [{ size: "Standart", count: 6 }],
  },
];

let keySeq = 1;
const nextKey = () => keySeq++;

export default function NewProductScreen() {
  // TODO: upload to object storage → send URLs. Şimdilik yerel URI'ler yalnızca state'te tutuluyor,
  // API'ye `images: []` gönderiliyor (yükleme uç noktası henüz yok).
  const [photos, setPhotos] = useState<string[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [categoryId, setCategoryId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [packType, setPackType] = useState<PackType>("SERI");
  const [sizes, setSizes] = useState<SizeRow[]>(SIZE_PRESETS[0]!.rows);
  const [piecesPerPack, setPiecesPerPack] = useState("");
  const [moqPacks, setMoqPacks] = useState("1");
  const [vatRate, setVatRate] = useState<number>(1000);
  const [vatIncluded, setVatIncluded] = useState(false);
  const [variants, setVariants] = useState<VariantRow[]>([{ key: nextKey(), color: "", stockPacks: "" }]);
  const [tiers, setTiers] = useState<TierRow[]>([{ key: nextKey(), minPacks: "1", price: "" }]);
  const [errors, setErrors] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    api
      .categories()
      .then(setCategories)
      .catch((e) => setCategoryError(errorMessage(e)));
  }, []);

  // İlk kademe her zaman MOQ'dan başlar (API kuralı) — MOQ değişince ilk kademeyi eşitle
  useEffect(() => {
    setTiers((prev) => prev.map((t, i) => (i === 0 ? { ...t, minPacks: moqPacks } : t)));
  }, [moqPacks]);

  const seriTotal = useMemo(() => sizes.reduce((sum, r) => sum + r.count, 0), [sizes]);
  /** Önizleme: bedenler standart sırada (orderedAssortment, packLabel içinde) */
  const seriPreview = useMemo(() => {
    const filled = sizes.filter((r) => r.size.trim());
    if (filled.length === 0) return null;
    const assortment = Object.fromEntries(filled.map((r) => [r.size.trim(), r.count]));
    return packLabel({ packType: "SERI", piecesPerPack: seriTotal, assortment });
  }, [sizes, seriTotal]);

  const selectCategory = (c: Category) => {
    setCategoryId(c.id);
    // Kategori varsayılan KDV'si %10 veya %20 ise onu öner
    if (c.defaultVatRate === 1000 || c.defaultVatRate === 2000) setVatRate(c.defaultVatRate);
  };

  // ── Beden ızgarası ──
  const updateSize = (i: number, patch: Partial<SizeRow>) =>
    setSizes((prev) => prev.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const removeSize = (i: number) => setSizes((prev) => prev.filter((_, j) => j !== i));
  const addSize = () => setSizes((prev) => [...prev, { size: "", count: 1 }]);

  // ── Renk / stok ──
  const updateVariant = (key: number, patch: Partial<VariantRow>) =>
    setVariants((prev) => prev.map((v) => (v.key === key ? { ...v, ...patch } : v)));

  // ── Fiyat kademeleri ──
  const updateTier = (key: number, patch: Partial<TierRow>) =>
    setTiers((prev) => prev.map((t) => (t.key === key ? { ...t, ...patch } : t)));

  /** İstemci tarafı doğrulama — API kuralları (catalog/routes.ts + shared validateTiers) ile aynı */
  function buildPayload(): { payload?: CreateProductInput; errors: string[] } {
    const errs: string[] = [];
    if (!categoryId) errs.push("Kategori seçin");
    const t = title.trim();
    if (t.length < 5) errs.push("Ürün adı en az 5 karakter olmalı");
    if (t.length > 140) errs.push("Ürün adı en fazla 140 karakter olabilir");
    if (description.length > 4000) errs.push("Açıklama en fazla 4000 karakter olabilir");

    const moq = parsePositiveInt(moqPacks);
    if (moq === null) errs.push("En az sipariş (paket) 1 veya daha büyük bir sayı olmalı");

    let assortment: Record<string, number> | undefined;
    let ppp: number | undefined;
    if (packType === "SERI") {
      const filled = sizes.filter((r) => r.size.trim());
      if (filled.length === 0) errs.push("Seri için en az bir beden girin");
      if (sizes.some((r) => !r.size.trim())) errs.push("Boş beden adlarını doldurun veya silin");
      if (filled.some((r) => r.count < 1)) errs.push("Her bedenin adedi en az 1 olmalı");
      const names = filled.map((r) => r.size.trim().toUpperCase());
      if (new Set(names).size !== names.length) errs.push("Aynı beden iki kez yazılmış");
      assortment = Object.fromEntries(filled.map((r) => [r.size.trim(), r.count]));
    } else {
      const n = parsePositiveInt(piecesPerPack);
      if (n === null) errs.push("Koli içi adet girin");
      else ppp = n;
    }

    const vrows = variants.filter((v) => v.color.trim() || v.stockPacks.trim());
    if (vrows.length === 0) errs.push("En az bir renk ve stok girin");
    const parsedVariants: { color: string; stockPacks: number }[] = [];
    for (const v of vrows) {
      const stock = parseNonNegativeInt(v.stockPacks);
      if (!v.color.trim()) errs.push("Renk adı boş olamaz");
      else if (stock === null) errs.push(`"${v.color.trim()}" için stok (paket) girin`);
      else parsedVariants.push({ color: v.color.trim(), stockPacks: stock });
    }
    const colorNames = parsedVariants.map((v) => v.color.toLocaleLowerCase("tr-TR"));
    if (new Set(colorNames).size !== colorNames.length) errs.push("Aynı renk iki kez yazılmış");

    const parsedTiers: { minPacks: number; unitPrice: number }[] = [];
    tiers.forEach((tr, i) => {
      const min = parsePositiveInt(tr.minPacks);
      const price = parseTLToKurus(tr.price);
      if (min === null) errs.push(`${i + 1}. kademe: paket sayısı girin`);
      if (price === null || price <= 0) errs.push(`${i + 1}. kademe: geçerli bir adet fiyatı girin (ör. 149,90)`);
      if (min !== null && price !== null && price > 0) parsedTiers.push({ minPacks: min, unitPrice: price });
    });
    if (parsedTiers.length === tiers.length && parsedTiers.length > 0) {
      const sorted = [...parsedTiers].sort((a, b) => a.minPacks - b.minPacks);
      if (moq !== null && sorted[0]!.minPacks !== moq) errs.push("İlk fiyat kademesi en az sipariş (MOQ) ile aynı paket sayısından başlamalı");
      for (let i = 1; i < sorted.length; i++) {
        if (sorted[i]!.minPacks <= sorted[i - 1]!.minPacks) errs.push("Kademe paket sayıları artan olmalı (aynı sayı iki kez olamaz)");
        if (sorted[i]!.unitPrice > sorted[i - 1]!.unitPrice) errs.push("Daha çok paket alana adet fiyatı artamaz; düşmeli veya aynı kalmalı");
      }
    }

    if (errs.length > 0 || moq === null || !categoryId) return { errors: [...new Set(errs)] };
    return {
      errors: [],
      payload: {
        categoryId,
        title: t,
        description: description.trim() || undefined,
        packType,
        assortment: packType === "SERI" ? assortment : undefined,
        piecesPerPack: packType === "KOLI" ? ppp : undefined,
        moqPacks: moq,
        vatRate,
        vatIncluded,
        // TODO: upload to object storage → send URLs (şimdilik `photos` gönderilmiyor)
        images: [],
        variants: parsedVariants,
        tiers: [...parsedTiers].sort((a, b) => a.minPacks - b.minPacks),
      },
    };
  }

  const submit = async () => {
    const { payload, errors: errs } = buildPayload();
    setErrors(errs);
    if (!payload) return;
    setSubmitting(true);
    try {
      await api.createProduct(payload);
      Alert.alert("Ürün eklendi", "Ürününüz satışa açıldı.", [{ text: "Tamam", onPress: () => router.back() }]);
    } catch (e) {
      setErrors([errorMessage(e)]);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === "ios" ? "padding" : undefined} keyboardVerticalOffset={90}>
      <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
        <SectionTitle>Fotoğraflar</SectionTitle>
        <PhotoPicker uris={photos} onChange={setPhotos} />
        {photos.length > 0 && (
          <Notice kind="info">Fotoğraf yükleme yakında. Şimdilik ürün fotoğrafsız kaydedilir.</Notice>
        )}

        <SectionTitle>Kategori</SectionTitle>
        {categoryError ? <Notice kind="error">{categoryError}</Notice> : null}
        <View style={styles.chipWrap}>
          {categories.map((c) => (
            <Chip key={c.id} label={c.name} selected={c.id === categoryId} onPress={() => selectCategory(c)} />
          ))}
        </View>

        <Field label="Ürün adı" value={title} onChangeText={setTitle} placeholder="ör. Kadın Basic Tişört %100 Pamuk" maxLength={140} />
        <Field
          label="Açıklama (isteğe bağlı)"
          value={description}
          onChangeText={setDescription}
          placeholder="Kumaş, kalıp, yıkama talimatı…"
          multiline
        />

        <SectionTitle>Satış şekli</SectionTitle>
        <Segmented
          options={[
            { value: "SERI" as const, label: "Seri" },
            { value: "KOLI" as const, label: "Koli" },
          ]}
          value={packType}
          onChange={setPackType}
        />

        {packType === "SERI" ? (
          <Card>
            <Text style={styles.label}>Hazır dağılımlar</Text>
            <View style={styles.chipWrap}>
              {SIZE_PRESETS.map((p) => (
                <Chip key={p.label} label={p.label} selected={false} onPress={() => setSizes(p.rows.map((r) => ({ ...r })))} />
              ))}
            </View>
            <Text style={[styles.label, { marginTop: 8 }]}>Beden → adet</Text>
            {sizes.map((r, i) => (
              <View key={i} style={s.sizeRow}>
                <TextInput
                  value={r.size}
                  onChangeText={(v) => updateSize(i, { size: v })}
                  placeholder="Beden"
                  autoCapitalize="characters"
                  style={[styles.input, s.sizeInput]}
                />
                <Stepper value={r.count} onChange={(count) => updateSize(i, { count })} />
                <Pressable accessibilityLabel="Bedeni sil" onPress={() => removeSize(i)} style={s.removeBtn}>
                  <Text style={s.removeText}>Sil</Text>
                </Pressable>
              </View>
            ))}
            <Button title="+ Beden ekle" variant="secondary" onPress={addSize} />
            <Text style={[styles.body, { fontWeight: "700" }]}>Bir seri = {seriTotal} adet</Text>
            {seriPreview ? <Text style={styles.muted}>Alıcı şöyle görecek: {seriPreview}</Text> : null}
          </Card>
        ) : (
          <Field
            label="Koli içi adet"
            value={piecesPerPack}
            onChangeText={setPiecesPerPack}
            keyboardType="number-pad"
            placeholder="ör. 24"
          />
        )}

        <Field
          label={`En az sipariş (${packType === "SERI" ? "seri" : "koli"} sayısı)`}
          value={moqPacks}
          onChangeText={setMoqPacks}
          keyboardType="number-pad"
          hint="Alıcı bundan az paket alamaz."
        />

        <SectionTitle>KDV</SectionTitle>
        <Segmented options={VAT_OPTIONS} value={vatRate} onChange={setVatRate} />
        <Text style={styles.muted}>Hazır giyimde genellikle %10 uygulanır.</Text>
        <SwitchRow label="Fiyatlara KDV dahil" value={vatIncluded} onChange={setVatIncluded} />

        <SectionTitle>Renkler ve stok</SectionTitle>
        {variants.map((v) => (
          <View key={v.key} style={s.sizeRow}>
            <TextInput
              value={v.color}
              onChangeText={(color) => updateVariant(v.key, { color })}
              placeholder="Renk (ör. Siyah)"
              style={[styles.input, { flex: 2 }]}
            />
            <TextInput
              value={v.stockPacks}
              onChangeText={(stockPacks) => updateVariant(v.key, { stockPacks })}
              placeholder="Stok paket"
              keyboardType="number-pad"
              style={[styles.input, { flex: 1 }]}
            />
            {variants.length > 1 && (
              <Pressable
                accessibilityLabel="Rengi sil"
                onPress={() => setVariants((prev) => prev.filter((x) => x.key !== v.key))}
                style={s.removeBtn}
              >
                <Text style={s.removeText}>Sil</Text>
              </Pressable>
            )}
          </View>
        ))}
        <Button
          title="+ Renk ekle"
          variant="secondary"
          onPress={() => setVariants((prev) => [...prev, { key: nextKey(), color: "", stockPacks: "" }])}
        />

        <SectionTitle>Fiyat kademeleri (adet fiyatı)</SectionTitle>
        <Text style={styles.muted}>
          Fiyatı ADET başına TL olarak yazın. Çok alana fiyat düşebilir ama artamaz. İlk kademe en az sipariş sayısından başlar.
        </Text>
        {tiers.map((t, i) => {
          const kurus = parseTLToKurus(t.price);
          return (
            <Card key={t.key}>
              <View style={s.sizeRow}>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={styles.label}>Paketten itibaren</Text>
                  <TextInput
                    value={t.minPacks}
                    onChangeText={(minPacks) => updateTier(t.key, { minPacks })}
                    editable={i !== 0}
                    keyboardType="number-pad"
                    style={[styles.input, i === 0 && { backgroundColor: colors.bg }]}
                  />
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <Text style={styles.label}>Adet fiyatı (TL)</Text>
                  <TextInput
                    value={t.price}
                    onChangeText={(price) => updateTier(t.key, { price })}
                    keyboardType="decimal-pad"
                    placeholder="149,90"
                    style={styles.input}
                  />
                </View>
                {i !== 0 && (
                  <Pressable
                    accessibilityLabel="Kademeyi sil"
                    onPress={() => setTiers((prev) => prev.filter((x) => x.key !== t.key))}
                    style={[s.removeBtn, { alignSelf: "flex-end" }]}
                  >
                    <Text style={s.removeText}>Sil</Text>
                  </Pressable>
                )}
              </View>
              {kurus !== null && kurus > 0 && (
                <Text style={styles.muted}>
                  {formatTL(kurus)} / adet
                  {packType === "SERI" && seriTotal > 0 ? ` · seri başı ${formatTL(kurus * seriTotal)}` : ""}
                  {packType === "KOLI" && parsePositiveInt(piecesPerPack)
                    ? ` · koli başı ${formatTL(kurus * parsePositiveInt(piecesPerPack)!)}`
                    : ""}
                </Text>
              )}
            </Card>
          );
        })}
        <Button
          title="+ Kademe ekle"
          variant="secondary"
          onPress={() => setTiers((prev) => [...prev, { key: nextKey(), minPacks: "", price: "" }])}
        />

        {errors.length > 0 && <Notice kind="error">{errors.map((e) => `• ${e}`).join("\n")}</Notice>}
        <Button title="Ürünü Kaydet" onPress={() => void submit()} loading={submitting} style={{ marginTop: 8 }} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Stepper({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  return (
    <View style={s.stepper}>
      <Pressable accessibilityLabel="Azalt" onPress={() => onChange(Math.max(1, value - 1))} style={s.stepBtn}>
        <Text style={s.stepText}>−</Text>
      </Pressable>
      <Text style={s.stepValue}>{value}</Text>
      <Pressable accessibilityLabel="Artır" onPress={() => onChange(value + 1)} style={s.stepBtn}>
        <Text style={s.stepText}>+</Text>
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  sizeRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  sizeInput: { flex: 1 },
  stepper: { flexDirection: "row", alignItems: "center", gap: 6 },
  stepBtn: {
    width: 48,
    height: 48,
    borderRadius: 10,
    backgroundColor: colors.infoBg,
    alignItems: "center",
    justifyContent: "center",
  },
  stepText: { fontSize: 26, fontWeight: "700", color: colors.primaryDark },
  stepValue: { fontSize: 20, fontWeight: "700", minWidth: 28, textAlign: "center" },
  removeBtn: { minHeight: 48, paddingHorizontal: 10, justifyContent: "center" },
  removeText: { color: colors.danger, fontSize: 16, fontWeight: "700" },
});
