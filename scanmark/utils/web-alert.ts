import { Alert, AlertButton, Platform } from 'react-native';

/**
 * React Native Web's Alert.alert does nothing, which would silently swallow every confirmation and
 * error in the app. On web, map it to the browser's dialogs: one action -> alert, cancel + action -> confirm.
 */
if (Platform.OS === 'web' && typeof window !== 'undefined') {
  Alert.alert = (title: string, message?: string, buttons?: AlertButton[]) => {
    const text = [title, message].filter(Boolean).join('\n\n');
    const all = buttons ?? [];
    const cancel = all.find(b => b.style === 'cancel');
    const actions = all.filter(b => b !== cancel);
    if (!cancel || actions.length === 0) {
      window.alert(text);
      (actions[0] ?? cancel)?.onPress?.();
    } else if (window.confirm(text)) {
      actions[actions.length - 1].onPress?.();
    } else {
      cancel.onPress?.();
    }
  };
}
