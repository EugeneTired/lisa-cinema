/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        cinema: {
          bg: '#111216',
          surface: '#191B22',
          card: '#21242E',
          hover: '#292D3A',
          border: '#303442',
        },
        fox: {
          300: '#FDBA74',
          400: '#FB923C',
          500: '#F97316',
          600: '#EA580C',
          700: '#C2410C',
        },
      },
      boxShadow: {
        foxGlow: '0 0 28px rgba(249, 115, 22, 0.28)',
      },
    },
  },
  plugins: [],
};
