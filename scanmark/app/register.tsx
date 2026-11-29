import { router } from 'expo-router';
import { useState } from 'react';

import AuthLayout from '@/components/AuthLayout';
import { Button, Field, useAction } from '@/components/ui';
import { api } from '@/utils/api';
import { signIn } from '@/utils/store';

export default function RegisterScreen() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [register, busy] = useAction(async () => {
    if (!name.trim() || !email.trim() || !password) throw new Error('Fill in every field');
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) throw new Error('Enter a valid email address');
    if (password.length < 6) throw new Error('Use at least 6 characters for the password');
    if (password !== confirmPassword) throw new Error('The passwords don’t match');
    await signIn(await api.register(name.trim(), email.trim().toLowerCase(), password));
  }, 'Could not create the account');

  return (
    <AuthLayout
      title="Create your account"
      subtitle="Your classes, students and attendance stay with this account."
      footer={<Button variant="ghost" title="Already have an account? Log in" onPress={() => router.back()} />}
    >
      <Field label="Full name" value={name} onChangeText={setName} placeholder="Priya Mehta" autoComplete="name" />
      <Field
        label="Email"
        value={email}
        onChangeText={setEmail}
        placeholder="you@school.edu"
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
      />
      <Field label="Password" value={password} onChangeText={setPassword} placeholder="At least 6 characters" secureTextEntry autoComplete="new-password" />
      <Field
        label="Confirm password"
        value={confirmPassword}
        onChangeText={setConfirmPassword}
        placeholder="Type it again"
        secureTextEntry
        autoComplete="new-password"
        onSubmitEditing={() => register()}
      />
      <Button title="Create account" onPress={() => register()} loading={busy} />
    </AuthLayout>
  );
}
