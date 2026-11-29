import { Ionicons } from '@expo/vector-icons';
import { CameraType, CameraView, useCameraPermissions } from 'expo-camera';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { ReactNode, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, errorMessage, IconButton } from '@/components/ui';
import { C } from '@/constants/theme';

/** Resize + recompress so uploads are small and fast. Returns base64 JPEG. */
async function shrink(uri: string, width: number, maxWidth: number) {
  const out = await manipulateAsync(uri, width > maxWidth ? [{ resize: { width: maxWidth } }] : [],
    { compress: 0.8, format: SaveFormat.JPEG, base64: true });
  if (!out.base64) throw new Error('Could not read the photo');
  return out.base64;
}

interface Props {
  title: string;
  hint?: string;
  facing?: CameraType;
  busy?: boolean;
  busyLabel?: string;
  /** Show an oval for photographing exactly one face (enrollment). Otherwise the view is a plain camera. */
  guide?: 'face';
  /** Several people in frame: upload at 2560px instead of 1280px, since each face is much smaller. */
  multiFace?: boolean;
  onCapture: (base64: string) => void | Promise<void>;
  onClose: () => void;
  /** Drawn above the shutter bar, e.g. the last result. */
  children?: ReactNode;
}

/** Full-screen photo capture. Controls are a sibling layer: CameraView does not render children. */
export default function CameraCapture({ title, hint, facing: initialFacing = 'back', busy, busyLabel, guide, multiFace, onCapture, onClose, children }: Props) {
  const [permission, requestPermission] = useCameraPermissions();
  const [facing, setFacing] = useState<CameraType>(initialFacing);
  const [ready, setReady] = useState(false);
  const [taking, setTaking] = useState(false);
  const camera = useRef<CameraView>(null);
  const insets = useSafeAreaInsets();
  const working = busy || taking;

  const deliver = async (uri: string, width: number) => {
    setTaking(true);
    try {
      await onCapture(await shrink(uri, width, multiFace ? 2560 : 1280));
    } catch (e) {
      Alert.alert('Photo failed', errorMessage(e));
    } finally {
      setTaking(false);
    }
  };

  const shoot = async () => {
    if (!camera.current || working || !ready) return;
    try {
      const photo = await camera.current.takePictureAsync({ quality: 0.8, skipProcessing: false });
      if (photo) await deliver(photo.uri, photo.width);
    } catch (e) {
      Alert.alert('Photo failed', errorMessage(e));
    }
  };

  const pick = async () => {
    if (working) return;
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.9 });
    if (!res.canceled && res.assets[0]) await deliver(res.assets[0].uri, res.assets[0].width);
  };

  if (!permission) return <View style={s.root} />;

  if (!permission.granted) {
    return (
      <View style={[s.root, s.permission, { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 24 }]}>
        <View style={s.topBar}>
          <IconButton icon="close" label="Close" tone="dark" onPress={onClose} />
        </View>
        <View style={s.permissionBody}>
          <Ionicons name="camera-outline" size={40} color="rgba(255,255,255,0.7)" />
          <Text style={s.permissionTitle}>Camera access needed</Text>
          <Text style={s.permissionText}>ScanMark uses the camera to photograph students for face attendance.</Text>
        </View>
        <Button
          title={permission.canAskAgain || Platform.OS === 'web' ? 'Allow camera' : 'Open settings'}
          onPress={() => (permission.canAskAgain || Platform.OS === 'web' ? requestPermission() : Linking.openSettings())}
        />
      </View>
    );
  }

  return (
    <View style={s.root}>
      <CameraView
        ref={camera}
        style={StyleSheet.absoluteFill}
        facing={facing}
        onCameraReady={() => setReady(true)}
      />

      <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
        <View style={[s.topBar, { paddingTop: insets.top + 8 }]}>
          <IconButton icon="close" label="Close camera" tone="dark" onPress={onClose} />
          <Text style={s.title} numberOfLines={1}>{title}</Text>
          <IconButton
            icon="camera-reverse-outline"
            label="Switch camera"
            tone="dark"
            disabled={working}
            onPress={() => setFacing(f => (f === 'back' ? 'front' : 'back'))}
          />
        </View>

        <View style={s.middle} pointerEvents="none">
          {guide === 'face' && <View style={s.guideWrap}><View style={s.guideFace} /></View>}
          {!!hint && <Text style={s.hint}>{working ? busyLabel || 'Working' : hint}</Text>}
        </View>

        {children && <View style={s.result}>{children}</View>}

        <View style={[s.bottomBar, { paddingBottom: insets.bottom + 24 }]}>
          <View style={s.controls}>
            <IconButton icon="images-outline" label="Choose from library" tone="dark" disabled={working} onPress={pick} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Take photo"
              disabled={working || !ready}
              onPress={shoot}
              style={({ pressed }) => [s.shutter, pressed && { transform: [{ scale: 0.94 }] }]}
            >
              {working ? <ActivityIndicator color="#fff" /> : <View style={[s.shutterInner, !ready && { opacity: 0.4 }]} />}
            </Pressable>
            <View style={s.spacer} />
          </View>
        </View>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.camera },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, gap: 12 },
  title: { flex: 1, textAlign: 'center', color: '#fff', fontSize: 16, fontWeight: '500' },
  middle: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', gap: 20, paddingBottom: 16 },
  guideWrap: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  guideFace: { width: 240, height: 300, borderRadius: 120, borderWidth: 2, borderColor: 'rgba(255,255,255,0.7)' },
  hint: { color: '#fff', fontSize: 14, backgroundColor: 'rgba(0,0,0,0.45)', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8, overflow: 'hidden' },
  bottomBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 32, paddingTop: 20, backgroundColor: 'rgba(0,0,0,0.35)' },
  // On desktop the controls keep phone proportions instead of spreading to the window edges.
  controls: { width: '100%', maxWidth: 520, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  shutter: { width: 76, height: 76, borderRadius: 38, borderWidth: 4, borderColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  shutterInner: { width: 60, height: 60, borderRadius: 30, backgroundColor: '#fff' },
  spacer: { width: 40 },
  result: { paddingHorizontal: 16, paddingBottom: 12, width: '100%', maxWidth: 520, alignSelf: 'center' },
  permission: { paddingHorizontal: 24, justifyContent: 'space-between' },
  permissionBody: { alignItems: 'center', gap: 12 },
  permissionTitle: { color: '#fff', fontSize: 20, fontWeight: '500' },
  permissionText: { color: 'rgba(255,255,255,0.7)', fontSize: 15, textAlign: 'center', lineHeight: 22 },
});
