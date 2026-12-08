/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './src/**/*.{js,jsx,ts,tsx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Be Vietnam Pro"', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        paper: {
          DEFAULT: '#F7F4EC',
          warm: '#EFEADE',
          border: '#D5CEBE',
        },
        civic: {
          navy: '#153969',
          navyHover: '#0E294D',
          navySoft: '#EBF1F8',
          ink: '#132030',
          muted: '#3E4E63',
        },
      },
      boxShadow: {
        card: '0 2px 6px rgba(19, 32, 48, 0.05), 0 10px 24px rgba(19, 32, 48, 0.06)',
      },
    },
  },
  plugins: [],
}
