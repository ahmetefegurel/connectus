import { redirect } from "next/navigation";

/** Eski adres: katalog aktarma artık Ürün ekle sayfasında bir kart */
export default function CatalogImportRedirect() {
  redirect("/satici/urun-ekle?yol=katalog");
}
