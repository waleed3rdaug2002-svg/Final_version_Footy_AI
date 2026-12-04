import React, { useState } from "react";
import { Text, View } from "react-native";
import { Api } from "./api";
import { normalizeBaseUrl, type User } from "./domain";
import {
  Page,
  Title,
  Body,
  Card,
  Field,
  Button,
  ErrorText,
  styles,
  colors,
  Heading,
} from "./ui";

export function AuthScreen({
  api,
  onLogin,
  onSettings,
}: {
  api: Api;
  onLogin: (user: User) => Promise<void>;
  onSettings: () => void;
}) {
  const [signup, setSignup] = useState(false),
    [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [confirmation, setConfirmation] = useState(""),
    [showPassword, setShowPassword] = useState(false),
    [username, setUsername] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function submit() {
    setError("");
    if (!email.trim() || !password || (signup && !username.trim())) {
      setError("Complete all fields.");
      return;
    }
    if (signup && password !== confirmation) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const result = signup
        ? await api.register(username.trim(), email.trim(), password)
        : await api.login(email.trim(), password);
      if (!result.success || !result.user)
        throw new Error("The server did not return an account.");
      await onLogin(result.user);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Page>
      <View style={{ paddingTop: 45, gap: 14, paddingBottom: 20 }}>
        <Text style={[styles.title, { fontSize: 35 }]}>
          Footy<Text style={{ color: colors.primary }}>AI</Text>
        </Text>
        <Title>
          {signup ? "Create your account" : "Welcome back, log in to FootyAI"}
        </Title>
        <Body muted>Smart football analytics, right in your pocket.</Body>
      </View>
      <Card>
        {signup && (
          <Field
            label="Full name"
            value={username}
            onChangeText={setUsername}
            autoComplete="name"
          />
        )}
        <Field
          label="Email address"
          value={email}
          onChangeText={setEmail}
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
          placeholder="you@example.com"
        />
        <Field
          label="Password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry={!showPassword}
          autoCapitalize="none"
          autoComplete={signup ? "new-password" : "current-password"}
          onSubmitEditing={submit}
        />
        <Button
          secondary
          title={showPassword ? "Hide password" : "Show password"}
          onPress={() => setShowPassword(!showPassword)}
        />
        {signup && (
          <>
            <Body muted>
              Password strength:{" "}
              {
                ["Weak", "Weak", "Fair", "Good", "Strong"][
                  Number(password.length >= 6) +
                    Number(password.length >= 10) +
                    Number(/[A-Z]/.test(password)) +
                    Number(/[0-9!@#$%^&*]/.test(password))
                ]
              }
            </Body>
            <Field
              label="Confirm password"
              value={confirmation}
              onChangeText={setConfirmation}
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoComplete="new-password"
              onSubmitEditing={submit}
            />
          </>
        )}
        <ErrorText message={error} />
        <Button
          title={busy ? "Please wait…" : signup ? "Sign Up" : "Log In"}
          onPress={submit}
          disabled={busy}
        />
        <Button secondary title="Server settings" onPress={onSettings} />
        <Button
          secondary
          title={
            signup
              ? "Already have an account? Log In"
              : "Create an account — Sign Up"
          }
          onPress={() => {
            setSignup(!signup);
            setError("");
          }}
        />
      </Card>
    </Page>
  );
}
export function SettingsScreen({
  api,
  defaultBase,
  onSave,
  onReset,
  user,
  onLogout,
}: {
  api: Api;
  defaultBase: string;
  onSave: (url: string) => Promise<void>;
  onReset: () => Promise<void>;
  user: User | null;
  onLogout: () => void;
}) {
  const [value, setValue] = useState(api.base),
    [message, setMessage] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function run(action: () => Promise<void>) {
    setError("");
    setMessage("");
    setBusy(true);
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Page>
      <Title>Settings</Title>
      <Heading>Connection</Heading>
      <Body muted>
        Set the server address for this phone. Changes apply to new requests and
        remain after restarting the app.
      </Body>
      <Card>
        <Field
          label="API address"
          value={value}
          onChangeText={setValue}
          autoCapitalize="none"
          keyboardType="url"
          placeholder="192.168.1.25:8000"
        />
        <Body muted>Port 8000 is added automatically when omitted.</Body>
        <Button
          title="Save API address"
          disabled={busy}
          onPress={() =>
            run(async () => {
              const normalized = normalizeBaseUrl(value);
              await onSave(normalized);
              setValue(normalized);
              setMessage("API address saved.");
            })
          }
        />
        <Button
          secondary
          title="Use build default"
          disabled={busy}
          onPress={() =>
            run(async () => {
              await onReset();
              setValue(defaultBase);
              setMessage("API address reset.");
            })
          }
        />
        <Button
          secondary
          title="Test connection"
          disabled={busy}
          onPress={() =>
            run(async () => {
              await new Api(normalizeBaseUrl(value)).request("/health");
              setMessage("Server is healthy.");
            })
          }
        />
        <ErrorText message={error} />
        {message && <Body>{message}</Body>}
      </Card>
      <Body muted>
        Android emulator: 10.0.2.2:8000. On a physical phone, use your PC’s
        Wi-Fi address. The phone and PC must be on the same network.
      </Body>
      {user && (
        <Card>
          <Heading>{user.username}</Heading>
          <Body>{user.email}</Body>
          <Button secondary title="Log out" onPress={onLogout} />
        </Card>
      )}
    </Page>
  );
}
