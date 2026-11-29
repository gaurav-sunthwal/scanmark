import { router } from 'expo-router';
import { ComponentRef, useRef, useState } from 'react';
import { TextInput } from 'react-native';

import AuthLayout from '@/components/AuthLayout';
import { Button, Field, useAction } from '@/components/ui';
import { api } from '@/utils/api';
import { signIn } from '@/utils/store';

export default function LoginScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);

  const [login, busy] = useAction(async () => {
    if (!email.trim() || !password) throw new Error('Enter your email and password');
    await signIn(await api.login(email.trim().toLowerCase(), password)); // layout switches to the app
  }, 'Could not log in');

  return (
    <AuthLayout
      title="Take roll call in seconds"
      subtitle="Scan student ID cards or faces. Log in to your classes."
      footer={<Button variant="ghost" title="New here? Create an account" onPress={() => router.push('/register')} />}
    >
      <Field
        label="Email"
        value={email}
        onChangeText={setEmail}
        placeholder="you@school.edu"
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        returnKeyType="next"
        onSubmitEditing={() => passwordRef.current?.focus()}
      />
      <Field
        ref={passwordRef}
        label="Password"
        value={password}
        onChangeText={setPassword}
        placeholder="Password"
        secureTextEntry
        autoComplete="password"
        returnKeyType="go"
        onSubmitEditing={() => login()}
      />
      <Button title="Log in" onPress={() => login()} loading={busy} />
    </AuthLayout>
  );
}
