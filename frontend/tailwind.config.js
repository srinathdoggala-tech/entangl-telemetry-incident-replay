/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        paper: "#F7F8FA",
        dossier: "#FAFBFC",
        surface: "#FFFFFF",
        graphite: "#0D1117",
        ink2: "#343B46",
        muted: "#5E6672",
        line: "#DFE3E8",
        lineSoft: "#ECEFF3",
        cobalt: "#0052FF",
        ok: "#0A7B5C",
        warn: "#B85D00",
        crit: "#D1242F",
        gap: "#6338E5",
      },
      fontFamily: {
        sans: ['"Instrument Sans"', "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ['"JetBrains Mono"', "ui-monospace", "SFMono-Regular", "monospace"],
      },
    },
  },
  plugins: [],
};
