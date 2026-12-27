const v = (n) => `rgb(var(--${n}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: { sans: "var(--font-body)", display: "var(--font-display)", mono: "var(--font-mono)" },
      colors: Object.fromEntries(
        ["bg", "surface", "sunken", "ink", "muted", "line", "brand", "on-brand", "tint", "accent", "ok", "warn", "danger"].map((n) => [n, v(n)]),
      ),
      borderRadius: { card: "var(--radius)" },
    },
  },
};
