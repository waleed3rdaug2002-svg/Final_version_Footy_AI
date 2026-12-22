import React from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

export const colors = {
  primary: "#00C853",
  background: "#F5F8F5",
  text: "#102015",
  secondary: "#606E64",
  white: "#FFFFFF",
  border: "#E3E7E5",
  pale: "#E8F8EF",
  error: "#B3261E",
};

export function Page({ children, ...props }) {
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      style={styles.page}
      contentContainerStyle={styles.content}
      {...props}
    >
      {children}
    </ScrollView>
  );
}

export function Card({ children, style = undefined }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function Title({ children }) {
  return (
    <Text accessibilityRole="header" style={styles.title}>
      {children}
    </Text>
  );
}

export function Heading({ children }) {
  return (
    <Text accessibilityRole="header" style={styles.heading}>
      {children}
    </Text>
  );
}

export function Body({ children, muted = false }) {
  return <Text style={muted ? styles.muted : styles.text}>{children}</Text>;
}

export function ErrorText({ message }) {
  return message ? (
    <Text
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      style={styles.error}
    >
      {message}
    </Text>
  ) : null;
}

export function Button({
  title,
  onPress,
  disabled = false,
  secondary = false,
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{
        disabled,
      }}
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [
        styles.button,
        secondary && styles.secondaryButton,
        {
          opacity: disabled ? 0.45 : pressed ? 0.75 : 1,
        },
      ]}
    >
      <Text
        style={[
          styles.buttonText,
          secondary && {
            color: colors.text,
          },
        ]}
      >
        {title}
      </Text>
    </Pressable>
  );
}

export function Field({ label, ...props }) {
  return (
    <View style={{ gap: 7 }}>
      <Body>{label}</Body>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.secondary}
        style={styles.field}
        {...props}
      />
    </View>
  );
}

export function Loading({ text = "Loading…" }) {
  return (
    <View
      style={{
        padding: 24,
        gap: 15,
        alignItems: "center",
      }}
    >
      <ActivityIndicator size="large" color={colors.primary} />
      <Body muted>{text}</Body>
    </View>
  );
}

export function Score({ scores, onSelect = undefined, selection = undefined }) {
  return (
    <Card>
      <View style={styles.row}>
        {scores.map((team, index) => (
          <React.Fragment key={index}>
            {index > 0 && <Text style={styles.title}>–</Text>}
            <Pressable
              disabled={!onSelect}
              accessibilityRole={onSelect ? "button" : undefined}
              onPress={() => onSelect?.(team.team_name)}
              style={{
                flex: 1,
                alignItems: "center",
                gap: 10,
                borderRadius: 12,
                backgroundColor:
                  selection === team.team_name ? colors.pale : undefined,
              }}
            >
              <Text
                style={[
                  styles.text,
                  {
                    textAlign: "center",
                  },
                ]}
              >
                {team.team_name}
              </Text>
              <Text
                style={[
                  styles.title,
                  {
                    fontSize: 42,
                  },
                ]}
              >
                {team.score}
              </Text>
            </Pressable>
          </React.Fragment>
        ))}
      </View>
      <Text
        style={[
          styles.muted,
          {
            textAlign: "center",
          },
        ]}
      >
        GOALS IN THIS VIDEO
      </Text>
    </Card>
  );
}

export const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
    padding: 20,
    gap: 18,
    paddingBottom: 36,
  },
  title: {
    fontFamily: "Lexend_700Bold",
    fontSize: 26,
    color: colors.text,
  },
  heading: {
    fontFamily: "Lexend_600SemiBold",
    fontSize: 19,
    color: colors.text,
  },
  text: {
    fontFamily: "Lexend_400Regular",
    fontSize: 14,
    lineHeight: 22,
    color: colors.text,
  },
  muted: {
    fontFamily: "Lexend_400Regular",
    fontSize: 13,
    lineHeight: 21,
    color: colors.secondary,
  },
  card: {
    backgroundColor: colors.white,
    borderRadius: 16,
    padding: 20,
    gap: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  spread: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  field: {
    fontFamily: "Lexend_400Regular",
    color: colors.text,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 12,
    padding: 14,
    fontSize: 15,
    minHeight: 50,
  },
  button: {
    backgroundColor: colors.primary,
    borderRadius: 12,
    padding: 15,
    minHeight: 50,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonText: {
    fontFamily: "Lexend_600SemiBold",
    color: colors.white,
    fontSize: 14,
    textAlign: "center",
  },
  secondaryButton: {
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
  },
  error: {
    fontFamily: "Lexend_400Regular",
    color: colors.error,
    lineHeight: 22,
    fontSize: 14,
  },
  rule: {
    height: 1,
    backgroundColor: colors.border,
  },
  chip: {
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 20,
    backgroundColor: colors.white,
    borderWidth: 1,
    borderColor: colors.border,
  },
});
