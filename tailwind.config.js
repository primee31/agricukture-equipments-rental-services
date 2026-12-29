/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#f1f6f3',
          100: '#dce9e1',
          200: '#bad3c4',
          300: '#8db69f',
          400: '#5e9276',
          500: '#3c7457',
          600: '#295b41',
          700: '#1e4631',
          800: '#163626',
          900: '#0f251a',
        },
        harvest: {
          50: '#fdf8ed',
          100: '#f9eccc',
          200: '#f2d694',
          300: '#eab955',
          400: '#df9f2b',
          500: '#c88a1e',
          600: '#a56b16',
          700: '#835015',
          800: '#6b4018',
          900: '#5a3517',
        },
        canvas: '#f6f7f4',
        surface: '#ffffff',
        borderline: '#e4e7e0',
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', '"Noto Sans Devanagari"', 'system-ui', 'sans-serif'],
      },
      boxShadow: {
        soft: '0 1px 2px rgba(22, 54, 38, 0.04), 0 4px 16px rgba(22, 54, 38, 0.04)',
        card: '0 1px 3px rgba(22, 54, 38, 0.05)',
      },
    },
  },
  plugins: [],
};
