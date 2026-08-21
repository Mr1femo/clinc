/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#e8f7fd",
          100: "#d4f0fb",
          200: "#a8e0f6",
          400: "#5cc8ee",
          500: "#3db8e8",
          600: "#2aa3d4",
          700: "#1d86b3",
          800: "#1a6a8c",
          900: "#164e68",
        },
        canvas: "#eef3f8",
        ink: "#2c3a4a",
        muted: "#8b97a8",
        line: "#e6edf4",
      },
      boxShadow: {
        soft: "0 12px 40px rgba(44, 78, 110, 0.08)",
        card: "0 4px 18px rgba(44, 78, 110, 0.05)",
      },
      borderRadius: {
        xl: "1rem",
        "2xl": "1.25rem",
        "3xl": "1.75rem",
      },
      fontFamily: {
        sans: ["Cairo", "Plus Jakarta Sans", "system-ui", "sans-serif"],
      },
    },
  },
  plugins: [],
};
