import React, { useEffect, useMemo, useState } from "react";
import { BackHandler, Platform, Pressable, Text, View } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import { StatusBar } from "expo-status-bar";
import {
  useFonts,
  Lexend_400Regular,
  Lexend_600SemiBold,
  Lexend_700Bold,
} from "@expo-google-fonts/lexend";
import { Api } from "./src/api";
import { normalizeBaseUrl } from "./src/domain";
import { AuthScreen, SettingsScreen } from "./src/AuthSettings";
import { Performance } from "./src/Performance";
import { MatchesScreen } from "./src/Matches";
import { SummaryScreen } from "./src/SummaryScreen";
import { FeaturesContext, useFeatures } from "./src/features";
import { RosterScreen } from "./src/RosterScreen";
import { UploadScreen } from "./src/UploadScreen";
import { ReferencesScreen } from "./src/ReferencesScreen";
import { Button, ErrorText, Loading, styles, colors } from "./src/ui";

const guest = {
  userId: 0,
  username: "Guest",
  email: "",
};
const defaultBase =
  process.env.EXPO_PUBLIC_API_BASE_URL ||
  (Platform.OS === "android"
    ? "http://10.0.2.2:8000"
    : "http://localhost:8000");
const baseKey = "footy.apiBaseUrl";
const sessionKey = (base) => `footy.session:${base}`;

export default function App() {
  const [fonts, fontError] = useFonts({
    Lexend_400Regular,
    Lexend_600SemiBold,
    Lexend_700Bold,
  });
  const [base, setBase] = useState(defaultBase);
  const [account, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [screen, setScreen] = useState("home");
  const [matchId, setMatchId] = useState(0);
  const [playerId, setPlayerId] = useState(0);
  const api = useMemo(() => new Api(base), [base]);
  const { features, checked, issue } = useFeatures(api, ready, screen);
  const signedInMode = features.flags.authentication !== false;
  const user = signedInMode ? account : guest;
  const [previous, setPrevious] = useState("home");
  const goBack = () =>
    setScreen(
      screen === "references"
        ? "photos"
        : screen === "performance"
          ? "history"
          : screen === "summary"
            ? previous
            : "home",
    );

  useEffect(() => {
    let alive = true;
    async function init() {
      try {
        const stored = await AsyncStorage.getItem(baseKey);
        const target = stored ? normalizeBaseUrl(stored) : defaultBase;
        const session = await AsyncStorage.getItem(sessionKey(target));
        if (alive) {
          setBase(target);
          if (session) setUser(JSON.parse(session));
        }
      } catch (e) {
        if (alive) setError(e.message);
      } finally {
        if (alive) setReady(true);
      }
    }
    init();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const handler = BackHandler.addEventListener("hardwareBackPress", () => {
      if (screen === "home") return false;
      goBack();
      return true;
    });
    return () => handler.remove();
  }, [screen, previous]);

  async function login(value) {
    await AsyncStorage.setItem(sessionKey(base), JSON.stringify(value));
    setUser(value);
    setScreen("home");
  }

  async function saveBase(value) {
    await AsyncStorage.setItem(baseKey, value);
    if (value !== base) {
      setBase(value);
      setUser(null);
    }
  }

  async function resetBase() {
    await AsyncStorage.removeItem(baseKey);
    if (base !== defaultBase) {
      setBase(defaultBase);
      setUser(null);
    }
  }

  async function logout() {
    try {
      if (account?.favoriteToken)
        await api
          .request(
            "/api/users/logout",
            {
              method: "POST",
              headers: {
                Authorization: "Bearer " + account.favoriteToken,
              },
            },
            5000,
          )
          .catch(() => undefined);
      await AsyncStorage.removeItem(sessionKey(base));
      setUser(null);
      setScreen("home");
    } catch (e) {
      setError(e.message);
    }
  }
  const summary = (id) => {
    setPrevious(screen);
    setMatchId(id);
    setScreen("summary");
  };
  let content;
  if (!ready || !checked || (!fonts && !fontError))
    content = <Loading text="FootyAI" />;
  else if (screen === "settings")
    content = (
      <SettingsScreen
        key={base}
        api={api}
        defaultBase={defaultBase}
        onSave={saveBase}
        onReset={resetBase}
        user={signedInMode ? account : null}
        onLogout={logout}
      />
    );
  else if (!user)
    content = (
      <AuthScreen
        api={api}
        onLogin={login}
        onSettings={() => setScreen("settings")}
      />
    );
  else if (screen === "upload")
    content = (
      <UploadScreen
        key={`${base}:${user.userId}`}
        api={api}
        user={user}
        onSummary={summary}
      />
    );
  else if (screen === "performance") content = null;
  else if (screen === "summary")
    content = <SummaryScreen api={api} matchId={matchId} />;
  else if (screen === "photos")
    content = (
      <RosterScreen
        api={api}
        open={(id) => {
          setPlayerId(id);
          setScreen("references");
        }}
      />
    );
  else if (screen === "references")
    content = <ReferencesScreen api={api} playerId={playerId} />;
  else
    content = (
      <MatchesScreen
        api={api}
        user={user}
        screen={screen}
        navigate={setScreen}
        onSummary={summary}
      />
    );
  const tabs = [
    {
      key: "home",
      label: "Home",
      icon: "⌂",
    },
    {
      key: "history",
      label: "History",
      icon: "✦",
    },
    {
      key: "upload",
      label: "Upload",
      icon: "↑",
    },
    {
      key: "settings",
      label: "Settings",
      icon: "⚙",
    },
  ];

  return (
    <FeaturesContext.Provider value={features}>
      <SafeAreaProvider>
        <SafeAreaView style={styles.page}>
          <StatusBar style="dark" />
          {((!user && screen === "settings") ||
            [
              "summary",
              "references",
              "highlights",
              "photos",
              "favorites",
            ].includes(screen)) && (
            <View style={{ padding: 12 }}>
              <Button secondary title="‹ Back" onPress={() => goBack()} />
            </View>
          )}
          <ErrorText message={error || (screen === "settings" ? "" : issue)} />
          {/* Keep the selection, filters and scroll position while a match is open. */}
          {ready &&
            checked &&
            user &&
            (screen === "performance" ||
              (screen === "summary" && previous === "performance")) && (
              <View
                style={{
                  flex: 1,
                  display: screen === "performance" ? "flex" : "none",
                }}
              >
                <Performance
                  api={api}
                  open={summary}
                  history={() => setScreen("history")}
                />
              </View>
            )}
          {content}
          {user && (
            <View
              style={{
                flexDirection: "row",
                backgroundColor: colors.white,
                borderTopWidth: 1,
                borderColor: colors.border,
              }}
            >
              {tabs.map((tab) => (
                <Pressable
                  key={tab.key}
                  accessibilityRole="tab"
                  accessibilityLabel={tab.label}
                  accessibilityState={{
                    selected: screen === tab.key,
                  }}
                  onPress={() => setScreen(tab.key)}
                  style={{
                    flex: 1,
                    alignItems: "center",
                    paddingVertical: 12,
                    gap: 4,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 22,
                      color:
                        screen === tab.key ? colors.primary : colors.secondary,
                    }}
                  >
                    {tab.icon}
                  </Text>
                  <Text
                    style={[
                      styles.muted,
                      {
                        fontSize: 11,
                        color:
                          screen === tab.key
                            ? colors.primary
                            : colors.secondary,
                      },
                    ]}
                  >
                    {tab.label}
                  </Text>
                </Pressable>
              ))}
            </View>
          )}
        </SafeAreaView>
      </SafeAreaProvider>
    </FeaturesContext.Provider>
  );
}
