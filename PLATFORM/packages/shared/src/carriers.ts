/**
 * Karar 9: Platform anlaşmalı kargo + satıcının kendi kargosu + ambar / kendi aracı.
 * - Kargo: listeden firma seçimi ve gerçek takip numarası zorunlu (teslim bilgisi API'den çekilir)
 * - Ambar / kendi aracı: ambar fişi fotoğrafı zorunlu, teslim alıcının PIN koduyla doğrulanır
 */
export type CarrierMode = "PARCEL" | "AMBAR" | "OWN_VEHICLE";

export interface Carrier {
  code: string;
  name: string;
  mode: CarrierMode;
  platformContracted: boolean;
  trackingNumberPattern?: RegExp;
}

export const CARRIERS: Carrier[] = [
  { code: "YURTICI", name: "Yurtiçi Kargo", mode: "PARCEL", platformContracted: true, trackingNumberPattern: /^\d{10,14}$/ },
  { code: "ARAS", name: "Aras Kargo", mode: "PARCEL", platformContracted: true, trackingNumberPattern: /^\d{10,14}$/ },
  { code: "MNG", name: "MNG Kargo", mode: "PARCEL", platformContracted: false, trackingNumberPattern: /^[A-Z0-9]{8,16}$/i },
  { code: "SURAT", name: "Sürat Kargo", mode: "PARCEL", platformContracted: false, trackingNumberPattern: /^\d{10,14}$/ },
  { code: "PTT", name: "PTT Kargo", mode: "PARCEL", platformContracted: false, trackingNumberPattern: /^[A-Z0-9]{10,16}$/i },
  { code: "HEPSIJET", name: "HepsiJet", mode: "PARCEL", platformContracted: false, trackingNumberPattern: /^[A-Z0-9]{8,20}$/i },
  { code: "KOLAYGELSIN", name: "Kolay Gelsin", mode: "PARCEL", platformContracted: false, trackingNumberPattern: /^[A-Z0-9]{8,20}$/i },
  { code: "AMBAR", name: "Ambar / Parsiyel", mode: "AMBAR", platformContracted: false },
  { code: "OWN_VEHICLE", name: "Kendi aracı ile teslim", mode: "OWN_VEHICLE", platformContracted: false },
];

export function findCarrier(code: string): Carrier | undefined {
  return CARRIERS.find((c) => c.code === code);
}
