/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        sysDark: '#0B1120',
        sysSidebar: '#111827',
        sysCard: '#151F30',
        sysSecondary: '#1B293B',
        sysBorder: '#273449',
        sysText: '#F1F5F9',
        sysMuted: '#94A3B8',
        sysAccent: '#38BDF8',
        sysHealthy: '#22C55E',
        sysWarning: '#F59E0B',
        sysCritical: '#EF4444',
        sysNeutral: '#64748B',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['JetBrains Mono', 'Fira Code', 'monospace'],
      },
    },
  },
  plugins: [],
};
