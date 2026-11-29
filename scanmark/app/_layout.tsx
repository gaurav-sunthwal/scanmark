import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Alert, AppState } from 'react-native';
import 'react-native-reanimated';
import '@/utils/web-alert';

import { C } from '@/constants/theme';
import { loadToken, setUnauthorizedHandler, wakeServer } from '@/utils/api';
import { flush, signOut, useHydrated, useStore } from '@/utils/store';

SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  const hydrated = useHydrated();
  const [tokenLoaded, setTokenLoaded] = useState(false);
  const signedIn = useStore(s => !!s.user);

  useEffect(() => {
    wakeServer();
    loadToken().then(token => {
      if (!token && useStore.getState().user) signOut(); // keychain was wiped but cached data remained
      setTokenLoaded(true);
    });
    setUnauthorizedHandler(() => {
      signOut();
      Alert.alert('Signed out', 'Your session expired. Please log in again.');
    });
    // Send any marks taken offline whenever the app comes back to the foreground.
    const sub = AppState.addEventListener('change', state => { if (state === 'active') flush().catch(() => {}); });
    return () => sub.remove();
  }, []);

  const ready = hydrated && tokenLoaded;
  useEffect(() => {
    if (!ready) return;
    SplashScreen.hideAsync().catch(() => {});
    if (signedIn) flush().catch(() => {});
  }, [ready, signedIn]);

  if (!ready) return null;

  return (
    <>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg }, animation: 'slide_from_right' }}>
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="index" />
          <Stack.Screen name="classes" />
          <Stack.Screen name="students" />
          <Stack.Screen name="student-details" />
          <Stack.Screen name="attendance" />
          <Stack.Screen name="export" />
          <Stack.Screen name="settings" />
          <Stack.Screen name="scanner" options={{ animation: 'fade', contentStyle: { backgroundColor: C.camera } }} />
          <Stack.Screen name="face-recognition" options={{ animation: 'fade', contentStyle: { backgroundColor: C.camera } }} />
          <Stack.Screen name="face-group" options={{ animation: 'fade', contentStyle: { backgroundColor: C.camera } }} />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="login" options={{ animation: 'fade' }} />
          <Stack.Screen name="register" />
        </Stack.Protected>
      </Stack>
    </>
  );
}
