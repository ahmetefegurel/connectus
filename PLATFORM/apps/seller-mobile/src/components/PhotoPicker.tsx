import * as ImagePicker from "expo-image-picker";
import { Alert, Image, Pressable, StyleSheet, Text, View } from "react-native";
import { Button, colors } from "./ui";

/** Kameradan çek veya galeriden seç. Yerel URI listesi döner (yükleme henüz yok). */
export async function pickPhoto(source: "camera" | "library", allowMultiple = false): Promise<string[]> {
  if (source === "camera") {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      Alert.alert("Kamera izni gerekli", "Fotoğraf çekebilmek için telefon ayarlarından kamera iznini açın.");
      return [];
    }
    const res = await ImagePicker.launchCameraAsync({ mediaTypes: ["images"], quality: 0.7 });
    return res.canceled ? [] : res.assets.map((a) => a.uri);
  }
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) {
    Alert.alert("Galeri izni gerekli", "Fotoğraf seçebilmek için telefon ayarlarından galeri iznini açın.");
    return [];
  }
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    quality: 0.7,
    allowsMultipleSelection: allowMultiple,
    selectionLimit: allowMultiple ? 12 : 1,
  });
  return res.canceled ? [] : res.assets.map((a) => a.uri);
}

export function PhotoPicker({
  uris,
  onChange,
  max = 12,
  multiple = true,
}: {
  uris: string[];
  onChange: (uris: string[]) => void;
  max?: number;
  multiple?: boolean;
}) {
  const add = async (source: "camera" | "library") => {
    const picked = await pickPhoto(source, multiple);
    if (picked.length) onChange(multiple ? [...uris, ...picked].slice(0, max) : picked.slice(0, 1));
  };
  return (
    <View style={{ gap: 10 }}>
      {uris.length > 0 && (
        <View style={s.grid}>
          {uris.map((uri, i) => (
            <Pressable
              key={uri + i}
              accessibilityLabel="Fotoğrafı kaldır"
              onPress={() => onChange(uris.filter((_, j) => j !== i))}
              style={s.thumbWrap}
            >
              <Image source={{ uri }} style={s.thumb} />
              <Text style={s.remove}>Kaldır</Text>
            </Pressable>
          ))}
        </View>
      )}
      <View style={s.buttons}>
        <Button title="Fotoğraf çek" variant="secondary" onPress={() => void add("camera")} style={s.flex} />
        <Button title="Galeriden seç" variant="secondary" onPress={() => void add("library")} style={s.flex} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  thumbWrap: { alignItems: "center" },
  thumb: { width: 96, height: 96, borderRadius: 10, backgroundColor: colors.border },
  remove: { fontSize: 14, color: colors.danger, marginTop: 4, fontWeight: "600" },
  buttons: { flexDirection: "row", gap: 8 },
  flex: { flex: 1 },
});
