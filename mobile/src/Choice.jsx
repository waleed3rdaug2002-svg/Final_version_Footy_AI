import React from "react";
import { Pressable, Text, View } from "react-native";
import { styles, colors } from "./ui";

export function Choice({ options, value, onChange }) {
  return (
    <View
      style={[
        styles.row,
        {
          flexWrap: "wrap",
        },
      ]}
    >
      {options.map((option) => {
        const active = value === option;
        return (
          <Pressable
            key={option}
            onPress={() => onChange(option)}
            accessibilityRole="button"
            accessibilityState={{
              selected: active,
            }}
            style={[
              styles.chip,
              active && {
                backgroundColor: colors.pale,
                borderColor: colors.primary,
              },
            ]}
          >
            <Text
              style={[
                styles.text,
                active && {
                  color: "#085d2a",
                  fontFamily: "Lexend_600SemiBold",
                },
              ]}
            >
              {option}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
