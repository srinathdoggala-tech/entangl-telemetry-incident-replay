/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        canvas: "#F3F5F7",
        surface: "#FFFFFF",
        ink: "#101820",
        steel: "#516070",
        hairline: "#D8DFE6",
        cobalt: "#0B5FFF",
        coolant: "#0E7C66",
        ochre: "#B45309",
        crimson: "#C81E1E",
        gap: "#6D28D9",
      },
      fontFamily: {
        sans: ['"IBM Plex Sans"', "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ['"IBM Plex Mono"', "ui-monospace", "SFMono-Regular", "monospace"],
      },
    },
  },
  plugins: [],
};
