import { createContext, useContext, useEffect, useState } from "react";
import { AppState } from "react-native";
import { fallbackFeatures } from "./domain";

export const FeaturesContext = createContext(fallbackFeatures);
export const useSettings = () => useContext(FeaturesContext);

export function useFeatures(api, ready, screen) {
  const [state, setState] = useState({
    api,
    features: fallbackFeatures,
    checked: false,
    issue: "",
  });

  useEffect(() => {
    if (!ready) return;
    let generation = 0;
    const refresh = () => {
      const ticket = ++generation;
      api
        .request("/api/features", {}, 6000)
        .then((features) => {
          if (generation === ticket)
            setState({
              api,
              features,
              checked: true,
              issue: "",
            });
        })
        .catch(() => {
          if (generation === ticket)
            setState((old) => ({
              api,
              features: old.api === api ? old.features : fallbackFeatures,
              checked: true,
              issue:
                "Unable to load feature settings. Check your server in Settings.",
            }));
        });
    };
    refresh();
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") refresh();
    });
    return () => {
      generation++;
      sub.remove();
    };
  }, [api, ready, screen]);
  return {
    ...state,
    checked: state.api === api && state.checked,
  };
}
