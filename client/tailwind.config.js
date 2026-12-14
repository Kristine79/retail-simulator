/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["Manrope", "system-ui", "sans-serif"],
      },
      colors: {
        brand: {
          50: "#f4f8f7",
          100: "#dcebe6",
          500: "#2f8f72",
          600: "#25755d",
          700: "#1d5d4a",
        },
        ink: "#1f2a2e",
      },
      boxShadow: {
        panel: "0 8px 24px rgba(31, 42, 46, 0.08)",
      },
    },
  },
  plugins: [],
};
