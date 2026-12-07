/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        obsidian: {
          950: '#08090B',
          900: '#111318',
          850: '#181B22',
          800: '#232732',
        },
        stone: {
          50: '#F5F5F7',
          100: '#EBEBEF',
          200: '#DCDCE2',
        },
        paper: {
          0: '#FFFFFF',
          50: '#F6F7F9',
          100: '#ECEFF4',
          200: '#DFE4EC',
        },
        rule: {
          200: '#E5E7EB',
          300: '#D1D5DB',
          400: '#9CA3AF',
          800: '#232732',
        },
        ink: {
          950: '#08090B',
          900: '#111318',
          700: '#4B5563',
          500: '#6B7280',
        },
        graphite: {
          950: '#08090B',
          900: '#111318',
          850: '#181B22',
          800: '#232732',
        },
        cobalt: {
          50: '#F5F5F7',
          100: '#E5E7EB',
          500: '#181B22',
          600: '#08090B',
          700: '#000000',
        },
        vermilion: {
          50: '#FFF4ED',
          500: '#E8590C',
          600: '#D9480F',
          700: '#B93808',
        },
      },
      fontFamily: {
        sans: [
          '"Plus Jakarta Sans"',
          '"Be Vietnam Pro"',
          'system-ui',
          '-apple-system',
          'sans-serif',
        ],
        display: [
          '"Plus Jakarta Sans"',
          '"Be Vietnam Pro"',
          'system-ui',
          'sans-serif',
        ],
        mono: [
          '"JetBrains Mono"',
          'Consolas',
          '"Courier New"',
          'monospace',
        ],
      },
      boxShadow: {
        panel: '0 2px 10px rgba(8, 9, 11, 0.04)',
        elevated: '0 20px 48px -16px rgba(8, 9, 11, 0.16)',
        gallery: '0 18px 44px -14px rgba(8, 9, 11, 0.11)',
        showroom: '0 28px 70px -18px rgba(0, 0, 0, 0.42)',
      },
    },
  },
  plugins: [],
};
