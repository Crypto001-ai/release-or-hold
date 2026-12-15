import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "sans-serif"],
        display: ["var(--font-display)", "Georgia", "serif"],
      },
      colors: {
        paper: "#ebe4d8",
        card: "#fffdf8",
        ink: "#1b1714",
        line: "#e4d9c8",
        moss: "#0f7a45",
        clay: "#b42318",
        amber: "#f0b429",
      },
    },
  },
  plugins: [],
};

export default config;
