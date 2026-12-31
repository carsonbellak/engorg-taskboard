// Settings Page - theme selection, app configuration

const COLOR_THEMES = {
  default: {
    name: 'Default',
    desc: 'Clean and professional',
    style: 'standard',
    vars: {
      '--bg-primary': '#FFFFFF',
      '--bg-secondary': '#F8FAFC',
      '--bg-sidebar': '#FFFFFF',
      '--bg-header': '#FFFFFF',
      '--bg-card': '#FFFFFF',
      '--bg-input': '#FFFFFF',
      '--bg-hover': '#F1F5F9',
      '--border-color': '#E2E8F0',
      '--border-light': '#F1F5F9',
      '--text-primary': '#0F172A',
      '--text-secondary': '#334155',
      '--text-muted': '#64748B',
      '--text-faint': '#94A3B8',
      '--accent': '#3B82F6',
      '--accent-hover': '#2563EB',
      '--accent-bg': '#EFF6FF',
      '--accent-text': '#2563EB',
      '--success': '#22C55E',
      '--warning': '#F59E0B',
      '--danger': '#EF4444',
      '--shadow': 'rgba(0,0,0,0.08)',
      '--shadow-lg': 'rgba(0,0,0,0.12)',
      '--radius-sm': '8px',
      '--radius-md': '10px',
      '--radius-lg': '12px',
      '--border-width': '1px',
      '--card-border-width': '1.5px',
      '--header-bg': 'var(--bg-header)',
      '--sidebar-bg': 'var(--bg-sidebar)',
      '--card-blur': '0',
      '--card-opacity': '1',
      '--font-weight-normal': '400',
      '--font-weight-bold': '700',
      '--font-weight-heavy': '800',
      '--header-border': '1px solid var(--border-color)',
      '--sidebar-border': '1px solid var(--border-color)',
      '--card-shadow': '0 2px 8px rgba(0,0,0,0.08), 0 1px 2px rgba(0,0,0,0.06)',
      '--card-hover-shadow': '0 12px 28px rgba(0,0,0,0.12), 0 4px 8px rgba(0,0,0,0.08)',
      '--btn-shadow': '0 2px 8px rgba(59,130,246,0.3)',
    }
  },
  dark: {
    name: 'Dark',
    desc: 'Easy on the eyes',
    style: 'dark',
    vars: {
      '--bg-primary': '#0F172A',
      '--bg-secondary': '#1E293B',
      '--bg-sidebar': '#1E293B',
      '--bg-header': '#0F172A',
      '--bg-card': '#1E293B',
      '--bg-input': '#0F172A',
      '--bg-hover': '#334155',
      '--border-color': '#334155',
      '--border-light': '#1E293B',
      '--text-primary': '#F1F5F9',
      '--text-secondary': '#CBD5E1',
      '--text-muted': '#94A3B8',
      '--text-faint': '#64748B',
      '--accent': '#3B82F6',
      '--accent-hover': '#60A5FA',
      '--accent-bg': 'rgba(59,130,246,0.15)',
      '--accent-text': '#60A5FA',
      '--success': '#4ADE80',
      '--warning': '#FBBF24',
      '--danger': '#F87171',
      '--shadow': 'rgba(0,0,0,0.3)',
      '--shadow-lg': 'rgba(0,0,0,0.5)',
      '--radius-sm': '8px',
      '--radius-md': '10px',
      '--radius-lg': '12px',
      '--border-width': '1px',
      '--card-border-width': '1.5px',
      '--header-bg': 'var(--bg-header)',
      '--sidebar-bg': 'var(--bg-sidebar)',
      '--card-blur': '0',
      '--card-opacity': '1',
      '--font-weight-normal': '400',
      '--font-weight-bold': '700',
      '--font-weight-heavy': '800',
      '--header-border': '1px solid var(--border-color)',
      '--sidebar-border': '1px solid var(--border-color)',
      '--card-shadow': '0 2px 8px rgba(0,0,0,0.3), 0 1px 2px rgba(0,0,0,0.2)',
      '--card-hover-shadow': '0 12px 28px rgba(0,0,0,0.4), 0 4px 8px rgba(0,0,0,0.3)',
      '--btn-shadow': '0 2px 8px rgba(59,130,246,0.4)',
      '--scrollbar-thumb': 'rgba(148,163,184,0.3)',
      '--scrollbar-thumb-hover': 'rgba(148,163,184,0.5)',
    }
  },
  glassDark: {
    name: 'Liquid Glass Dark',
    desc: 'Frosted panels over a deep liquid glow',
    style: 'glass',
    vars: {
      // Deep indigo-slate base (was near-black #070A14, which read flat/muddy).
      '--bg-primary': '#0C1122',
      '--bg-secondary': 'rgba(190,205,255,0.05)',
      '--bg-sidebar': 'rgba(190,205,255,0.04)',
      '--bg-header': 'rgba(190,205,255,0.05)',
      '--bg-card': 'rgba(200,214,255,0.08)',
      '--bg-input': 'rgba(200,214,255,0.06)',
      '--bg-hover': 'rgba(200,214,255,0.13)',
      '--border-color': 'rgba(200,214,255,0.18)',
      '--border-light': 'rgba(200,214,255,0.09)',
      '--text-primary': '#EEF2FB',
      '--text-secondary': '#C6D0E4',
      '--text-muted': '#93A0BC',
      '--text-faint': '#5F6E8C',
      '--accent': '#8B93FF',
      '--accent-hover': '#AEB4FF',
      '--accent-bg': 'rgba(139,147,255,0.16)',
      '--accent-text': '#AEB4FF',
      '--success': '#34D399',
      '--warning': '#FBBF24',
      '--danger': '#FB7185',
      '--shadow': 'rgba(0,0,0,0.25)',
      '--shadow-lg': 'rgba(0,0,0,0.45)',
      '--radius-sm': '12px',
      '--radius-md': '16px',
      '--radius-lg': '22px',
      '--border-width': '1px',
      '--card-border-width': '1px',
      '--header-bg': 'rgba(255,255,255,0.05)',
      '--sidebar-bg': 'rgba(255,255,255,0.04)',
      '--card-blur': '22px',
      '--card-opacity': '1',
      '--font-weight-normal': '400',
      '--font-weight-bold': '600',
      '--font-weight-heavy': '700',
      '--header-border': '1px solid rgba(255,255,255,0.1)',
      '--sidebar-border': '1px solid rgba(255,255,255,0.08)',
      '--card-shadow': '0 8px 32px rgba(0,0,0,0.35), inset 0 1px 0 rgba(255,255,255,0.22), inset 0 0 0 1px rgba(255,255,255,0.04)',
      '--card-hover-shadow': '0 16px 48px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.32), inset 0 0 0 1px rgba(255,255,255,0.06)',
      '--btn-shadow': '0 4px 16px rgba(139,147,255,0.3)',
      // Liquid glass colour field (drifting blobs the frosted panels refract).
      // A cohesive cool trio — indigo / sky / violet — instead of the old
      // indigo+teal+purple mix that muddied together.
      '--glass-c1': 'rgba(99,110,241,0.45)',
      '--glass-c2': 'rgba(56,189,248,0.34)',
      '--glass-c3': 'rgba(167,139,250,0.42)',
      '--glass-edge': 'rgba(255,255,255,0.5)',
    }
  },
  glassLight: {
    name: 'Liquid Glass Light',
    desc: 'Frosted panels over a soft pastel glow',
    style: 'glass',
    vars: {
      '--bg-primary': '#E7EEFB',
      '--bg-secondary': 'rgba(255,255,255,0.5)',
      '--bg-sidebar': 'rgba(255,255,255,0.42)',
      '--bg-header': 'rgba(255,255,255,0.55)',
      '--bg-card': 'rgba(255,255,255,0.55)',
      '--bg-input': 'rgba(255,255,255,0.55)',
      '--bg-hover': 'rgba(255,255,255,0.75)',
      '--border-color': 'rgba(255,255,255,0.75)',
      '--border-light': 'rgba(255,255,255,0.55)',
      '--text-primary': '#1E293B',
      '--text-secondary': '#475569',
      '--text-muted': '#64748B',
      '--text-faint': '#94A3B8',
      '--accent': '#6366F1',
      '--accent-hover': '#4F46E5',
      '--accent-bg': 'rgba(99,102,241,0.14)',
      '--accent-text': '#4F46E5',
      '--success': '#059669',
      '--warning': '#D97706',
      '--danger': '#E11D48',
      '--shadow': 'rgba(30,41,59,0.1)',
      '--shadow-lg': 'rgba(30,41,59,0.18)',
      '--radius-sm': '12px',
      '--radius-md': '16px',
      '--radius-lg': '22px',
      '--border-width': '1px',
      '--card-border-width': '1px',
      '--header-bg': 'rgba(255,255,255,0.55)',
      '--sidebar-bg': 'rgba(255,255,255,0.42)',
      '--card-blur': '22px',
      '--card-opacity': '1',
      '--font-weight-normal': '400',
      '--font-weight-bold': '600',
      '--font-weight-heavy': '700',
      '--header-border': '1px solid rgba(255,255,255,0.8)',
      '--sidebar-border': '1px solid rgba(255,255,255,0.6)',
      '--card-shadow': '0 8px 32px rgba(30,41,59,0.12), inset 0 1px 0 rgba(255,255,255,0.9), inset 0 0 0 1px rgba(255,255,255,0.4)',
      '--card-hover-shadow': '0 16px 48px rgba(30,41,59,0.18), inset 0 1px 0 rgba(255,255,255,1), inset 0 0 0 1px rgba(255,255,255,0.6)',
      '--btn-shadow': '0 4px 16px rgba(99,102,241,0.28)',
      // Liquid glass colour field (drifting blobs the frosted panels refract)
      '--glass-c1': 'rgba(125,180,255,0.55)',
      '--glass-c2': 'rgba(255,170,210,0.5)',
      '--glass-c3': 'rgba(150,230,200,0.55)',
      '--glass-edge': 'rgba(255,255,255,0.9)',
    }
  },
  neon: {
    name: 'Neon',
    desc: 'Cyberpunk glow effects',
    style: 'neon',
    vars: {
      '--bg-primary': '#0A0A0F',
      '--bg-secondary': '#111118',
      '--bg-sidebar': '#0D0D14',
      '--bg-header': '#0A0A0F',
      '--bg-card': '#141420',
      '--bg-input': '#0E0E16',
      '--bg-hover': '#1A1A2A',
      '--border-color': '#2A2A3E',
      '--border-light': '#1A1A28',
      '--text-primary': '#E0E0FF',
      '--text-secondary': '#A0A0CC',
      '--text-muted': '#6B6B99',
      '--text-faint': '#44446B',
      '--accent': '#00FFAA',
      '--accent-hover': '#33FFBb',
      '--accent-bg': 'rgba(0,255,170,0.08)',
      '--accent-text': '#00FFAA',
      '--success': '#00FF88',
      '--warning': '#FFD600',
      '--danger': '#FF2266',
      '--shadow': 'rgba(0,255,170,0.05)',
      '--shadow-lg': 'rgba(0,255,170,0.1)',
      '--radius-sm': '4px',
      '--radius-md': '6px',
      '--radius-lg': '8px',
      '--border-width': '1px',
      '--card-border-width': '1px',
      '--header-bg': 'var(--bg-header)',
      '--sidebar-bg': 'var(--bg-sidebar)',
      '--card-blur': '0',
      '--card-opacity': '1',
      '--font-weight-normal': '400',
      '--font-weight-bold': '600',
      '--font-weight-heavy': '800',
      '--header-border': '1px solid #2A2A3E',
      '--sidebar-border': '1px solid #2A2A3E',
      '--card-shadow': '0 0 12px rgba(0,255,170,0.06), 0 2px 8px rgba(0,0,0,0.4)',
      '--card-hover-shadow': '0 0 24px rgba(0,255,170,0.15), 0 8px 24px rgba(0,0,0,0.5)',
      '--btn-shadow': '0 0 20px rgba(0,255,170,0.3), 0 0 40px rgba(0,255,170,0.1)',
    }
  },
  brutalist: {
    name: 'Brutalist',
    desc: 'Bold borders, raw edges',
    style: 'brutalist',
    vars: {
      // Toned down for HDR/OLED: charcoal (#242422) rather than pure #000, a
      // slightly dimmed paper ground, and a calmer red — keeps the hard-edged
      // brutalist look without the searing max-contrast on bright displays.
      '--bg-primary': '#F3F1E4',
      '--bg-secondary': '#EDEBDA',
      '--bg-sidebar': '#F3F1E4',
      '--bg-header': '#242422',
      '--bg-card': '#F6F4E9',
      '--bg-input': '#F6F4E9',
      '--bg-hover': '#E6E3CF',
      '--border-color': '#242422',
      '--border-light': '#C4C2AC',
      '--text-primary': '#1C1C1A',
      '--text-secondary': '#33332A',
      '--text-muted': '#5A5A4C',
      '--text-faint': '#8A8A76',
      '--accent': '#D93A17',
      '--accent-hover': '#B62F12',
      '--accent-bg': '#F6E4DE',
      '--accent-text': '#B62F12',
      '--success': '#2E7D32',
      '--warning': '#B27700',
      '--danger': '#C0281C',
      '--shadow': 'rgba(0,0,0,0)',
      '--shadow-lg': 'rgba(0,0,0,0)',
      '--radius-sm': '0px',
      '--radius-md': '0px',
      '--radius-lg': '0px',
      '--border-width': '3px',
      '--card-border-width': '3px',
      '--header-bg': '#242422',
      '--sidebar-bg': 'var(--bg-sidebar)',
      '--card-blur': '0',
      '--card-opacity': '1',
      '--font-weight-normal': '500',
      '--font-weight-bold': '800',
      '--font-weight-heavy': '900',
      '--header-border': '3px solid #242422',
      '--sidebar-border': '3px solid #242422',
      '--card-shadow': '4px 4px 0px #242422',
      '--card-hover-shadow': '6px 6px 0px #242422',
      '--btn-shadow': '3px 3px 0px #242422',
    }
  },
  nord: {
    name: 'Nord',
    desc: 'Arctic cool palette',
    style: 'nord',
    vars: {
      '--bg-primary': '#2E3440',
      '--bg-secondary': '#3B4252',
      '--bg-sidebar': '#2E3440',
      '--bg-header': '#2E3440',
      '--bg-card': '#3B4252',
      '--bg-input': '#2E3440',
      '--bg-hover': '#434C5E',
      '--border-color': '#434C5E',
      '--border-light': '#3B4252',
      '--text-primary': '#ECEFF4',
      '--text-secondary': '#D8DEE9',
      '--text-muted': '#81A1C1',
      '--text-faint': '#5E81AC',
      '--accent': '#88C0D0',
      '--accent-hover': '#8FBCBB',
      '--accent-bg': 'rgba(136,192,208,0.12)',
      '--accent-text': '#88C0D0',
      '--success': '#A3BE8C',
      '--warning': '#EBCB8B',
      '--danger': '#BF616A',
      '--shadow': 'rgba(0,0,0,0.2)',
      '--shadow-lg': 'rgba(0,0,0,0.4)',
      '--radius-sm': '6px',
      '--radius-md': '8px',
      '--radius-lg': '10px',
      '--border-width': '1px',
      '--card-border-width': '1px',
      '--header-bg': 'var(--bg-header)',
      '--sidebar-bg': 'var(--bg-sidebar)',
      '--card-blur': '0',
      '--card-opacity': '1',
      '--font-weight-normal': '400',
      '--font-weight-bold': '600',
      '--font-weight-heavy': '700',
      '--header-border': '1px solid #434C5E',
      '--sidebar-border': '1px solid #434C5E',
      '--card-shadow': '0 2px 8px rgba(0,0,0,0.2)',
      '--card-hover-shadow': '0 8px 24px rgba(0,0,0,0.3)',
      '--btn-shadow': '0 2px 8px rgba(136,192,208,0.3)',
    }
  },
  midnight: {
    name: 'Midnight',
    desc: 'Deep purple dark theme',
    style: 'midnight',
    vars: {
      '--bg-primary': '#13111C',
      '--bg-secondary': '#1C1929',
      '--bg-sidebar': '#1C1929',
      '--bg-header': '#13111C',
      '--bg-card': '#1C1929',
      '--bg-input': '#13111C',
      '--bg-hover': '#2D2640',
      '--border-color': '#2D2640',
      '--border-light': '#1C1929',
      '--text-primary': '#E8E4F0',
      '--text-secondary': '#C4BDD4',
      '--text-muted': '#8B80A5',
      '--text-faint': '#6B5F85',
      '--accent': '#A78BFA',
      '--accent-hover': '#C4B5FD',
      '--accent-bg': 'rgba(167,139,250,0.15)',
      '--accent-text': '#C4B5FD',
      '--success': '#4ADE80',
      '--warning': '#FBBF24',
      '--danger': '#F87171',
      '--shadow': 'rgba(0,0,0,0.4)',
      '--shadow-lg': 'rgba(0,0,0,0.6)',
      '--radius-sm': '8px',
      '--radius-md': '10px',
      '--radius-lg': '12px',
      '--border-width': '1px',
      '--card-border-width': '1.5px',
      '--header-bg': 'var(--bg-header)',
      '--sidebar-bg': 'var(--bg-sidebar)',
      '--card-blur': '0',
      '--card-opacity': '1',
      '--font-weight-normal': '400',
      '--font-weight-bold': '700',
      '--font-weight-heavy': '800',
      '--header-border': '1px solid var(--border-color)',
      '--sidebar-border': '1px solid var(--border-color)',
      '--card-shadow': '0 2px 8px rgba(0,0,0,0.3)',
      '--card-hover-shadow': '0 12px 28px rgba(0,0,0,0.4)',
      '--btn-shadow': '0 2px 8px rgba(167,139,250,0.3)',
    }
  },
  forest: {
    name: 'Forest',
    desc: 'Calm sage & pine',
    style: 'forest',
    vars: {
      // Refined sage/pine palette — warmer, softer ground and a deeper, more
      // grounded pine accent (was a bright minty green on cool mint panels).
      '--bg-primary': '#EEF3EA',
      '--bg-secondary': '#E3EBDD',
      '--bg-sidebar': '#E6EEE0',
      '--bg-header': '#EEF3EA',
      '--bg-card': '#FAFCF7',
      '--bg-input': '#FFFFFF',
      '--bg-hover': '#DAE7D2',
      '--border-color': '#CCDCC1',
      '--border-light': '#E3EBDD',
      '--text-primary': '#1E3325',
      '--text-secondary': '#33543C',
      '--text-muted': '#5E7D64',
      '--text-faint': '#8EAB90',
      '--accent': '#2F8F5B',
      '--accent-hover': '#26794C',
      '--accent-bg': '#DCEFE0',
      '--accent-text': '#20693F',
      '--success': '#2FA35C',
      '--warning': '#D9902B',
      '--danger': '#D4574E',
      '--shadow': 'rgba(30,51,37,0.08)',
      '--shadow-lg': 'rgba(30,51,37,0.15)',
      '--radius-sm': '8px',
      '--radius-md': '10px',
      '--radius-lg': '12px',
      '--border-width': '1px',
      '--card-border-width': '1.5px',
      '--header-bg': 'var(--bg-header)',
      '--sidebar-bg': 'var(--bg-sidebar)',
      '--card-blur': '0',
      '--card-opacity': '1',
      '--font-weight-normal': '400',
      '--font-weight-bold': '700',
      '--font-weight-heavy': '800',
      '--header-border': '1px solid var(--border-color)',
      '--sidebar-border': '1px solid var(--border-color)',
      '--card-shadow': '0 2px 8px rgba(30,51,37,0.08), 0 1px 2px rgba(30,51,37,0.06)',
      '--card-hover-shadow': '0 12px 28px rgba(30,51,37,0.15), 0 4px 8px rgba(30,51,37,0.1)',
      '--btn-shadow': '0 2px 8px rgba(47,143,91,0.3)',
    }
  },
  ocean: {
    name: 'Ocean',
    desc: 'Deep blue calm',
    style: 'ocean',
    vars: {
      '--bg-primary': '#0C1222',
      '--bg-secondary': '#131D33',
      '--bg-sidebar': '#131D33',
      '--bg-header': '#0C1222',
      '--bg-card': '#131D33',
      '--bg-input': '#0C1222',
      '--bg-hover': '#1A2844',
      '--border-color': '#1E3055',
      '--border-light': '#131D33',
      '--text-primary': '#E0E8F5',
      '--text-secondary': '#B0C4E0',
      '--text-muted': '#6B8DBB',
      '--text-faint': '#4A6A8F',
      '--accent': '#0EA5E9',
      '--accent-hover': '#38BDF8',
      '--accent-bg': 'rgba(14,165,233,0.15)',
      '--accent-text': '#38BDF8',
      '--success': '#34D399',
      '--warning': '#FBBF24',
      '--danger': '#FB7185',
      '--shadow': 'rgba(0,0,0,0.4)',
      '--shadow-lg': 'rgba(0,0,0,0.6)',
      '--radius-sm': '8px',
      '--radius-md': '10px',
      '--radius-lg': '12px',
      '--border-width': '1px',
      '--card-border-width': '1.5px',
      '--header-bg': 'var(--bg-header)',
      '--sidebar-bg': 'var(--bg-sidebar)',
      '--card-blur': '0',
      '--card-opacity': '1',
      '--font-weight-normal': '400',
      '--font-weight-bold': '700',
      '--font-weight-heavy': '800',
      '--header-border': '1px solid var(--border-color)',
      '--sidebar-border': '1px solid var(--border-color)',
      '--card-shadow': '0 2px 8px rgba(0,0,0,0.3)',
      '--card-hover-shadow': '0 12px 28px rgba(0,0,0,0.4)',
      '--btn-shadow': '0 2px 8px rgba(14,165,233,0.3)',
    }
  },
  rose: {
    name: 'Rose',
    desc: 'Warm pink tones',
    style: 'rose',
    vars: {
      '--bg-primary': '#FFF5F7',
      '--bg-secondary': '#FEE2E8',
      '--bg-sidebar': '#FEE2E8',
      '--bg-header': '#FFF5F7',
      '--bg-card': '#FFFFFF',
      '--bg-input': '#FFFFFF',
      '--bg-hover': '#FECDD3',
      '--border-color': '#FECDD3',
      '--border-light': '#FEE2E8',
      '--text-primary': '#4C0519',
      '--text-secondary': '#881337',
      '--text-muted': '#BE185D',
      '--text-faint': '#F472B6',
      '--accent': '#E11D48',
      '--accent-hover': '#BE123C',
      '--accent-bg': '#FFE4E6',
      '--accent-text': '#BE123C',
      '--success': '#22C55E',
      '--warning': '#F59E0B',
      '--danger': '#EF4444',
      '--shadow': 'rgba(76,5,25,0.08)',
      '--shadow-lg': 'rgba(76,5,25,0.15)',
      '--radius-sm': '8px',
      '--radius-md': '10px',
      '--radius-lg': '12px',
      '--border-width': '1px',
      '--card-border-width': '1.5px',
      '--header-bg': 'var(--bg-header)',
      '--sidebar-bg': 'var(--bg-sidebar)',
      '--card-blur': '0',
      '--card-opacity': '1',
      '--font-weight-normal': '400',
      '--font-weight-bold': '700',
      '--font-weight-heavy': '800',
      '--header-border': '1px solid var(--border-color)',
      '--sidebar-border': '1px solid var(--border-color)',
      '--card-shadow': '0 2px 8px rgba(76,5,25,0.08), 0 1px 2px rgba(76,5,25,0.06)',
      '--card-hover-shadow': '0 12px 28px rgba(76,5,25,0.15), 0 4px 8px rgba(76,5,25,0.1)',
      '--btn-shadow': '0 2px 8px rgba(225,29,72,0.3)',
    }
  },
  sand: {
    name: 'Sand',
    desc: 'Warm neutral tones',
    style: 'sand',
    vars: {
      '--bg-primary': '#FAF7F2',
      '--bg-secondary': '#F0EBE1',
      '--bg-sidebar': '#F0EBE1',
      '--bg-header': '#FAF7F2',
      '--bg-card': '#FFFFFF',
      '--bg-input': '#FFFFFF',
      '--bg-hover': '#E8E0D0',
      '--border-color': '#D4C9B8',
      '--border-light': '#F0EBE1',
      '--text-primary': '#3D3425',
      '--text-secondary': '#5C503C',
      '--text-muted': '#8C7D66',
      '--text-faint': '#B5A78F',
      '--accent': '#B45309',
      '--accent-hover': '#92400E',
      '--accent-bg': '#FEF3C7',
      '--accent-text': '#92400E',
      '--success': '#22C55E',
      '--warning': '#F59E0B',
      '--danger': '#EF4444',
      '--shadow': 'rgba(61,52,37,0.08)',
      '--shadow-lg': 'rgba(61,52,37,0.15)',
      '--radius-sm': '8px',
      '--radius-md': '10px',
      '--radius-lg': '12px',
      '--border-width': '1px',
      '--card-border-width': '1.5px',
      '--header-bg': 'var(--bg-header)',
      '--sidebar-bg': 'var(--bg-sidebar)',
      '--card-blur': '0',
      '--card-opacity': '1',
      '--font-weight-normal': '400',
      '--font-weight-bold': '700',
      '--font-weight-heavy': '800',
      '--header-border': '1px solid var(--border-color)',
      '--sidebar-border': '1px solid var(--border-color)',
      '--card-shadow': '0 2px 8px rgba(61,52,37,0.08), 0 1px 2px rgba(61,52,37,0.06)',
      '--card-hover-shadow': '0 12px 28px rgba(61,52,37,0.15), 0 4px 8px rgba(61,52,37,0.1)',
      '--btn-shadow': '0 2px 8px rgba(180,83,9,0.3)',
    }
  },
  soft: {
    name: 'Soft',
    desc: 'Rounded pastel dreamland',
    style: 'soft',
    vars: {
      '--bg-primary': '#FDF4FF',
      '--bg-secondary': '#FAE8FF',
      '--bg-sidebar': '#FAE8FF',
      '--bg-header': '#FDF4FF',
      '--bg-card': '#FFFFFF',
      '--bg-input': '#FFFFFF',
      '--bg-hover': '#F5D0FE',
      '--border-color': '#F0ABFC',
      '--border-light': '#FAE8FF',
      '--text-primary': '#4A1D6A',
      '--text-secondary': '#6B2F8A',
      '--text-muted': '#A855F7',
      '--text-faint': '#D8B4FE',
      '--accent': '#C084FC',
      '--accent-hover': '#A855F7',
      '--accent-bg': '#FAE8FF',
      '--accent-text': '#9333EA',
      '--success': '#86EFAC',
      '--warning': '#FDE68A',
      '--danger': '#FCA5A5',
      '--shadow': 'rgba(168,85,247,0.08)',
      '--shadow-lg': 'rgba(168,85,247,0.15)',
      '--radius-sm': '14px',
      '--radius-md': '18px',
      '--radius-lg': '24px',
      '--border-width': '2px',
      '--card-border-width': '2px',
      '--header-bg': 'var(--bg-header)',
      '--sidebar-bg': 'var(--bg-sidebar)',
      '--card-blur': '0',
      '--card-opacity': '1',
      '--font-weight-normal': '500',
      '--font-weight-bold': '700',
      '--font-weight-heavy': '800',
      '--header-border': '2px solid #F0ABFC',
      '--sidebar-border': '2px solid #F0ABFC',
      '--card-shadow': '0 4px 16px rgba(168,85,247,0.1), 0 2px 4px rgba(168,85,247,0.06)',
      '--card-hover-shadow': '0 16px 40px rgba(168,85,247,0.18), 0 4px 8px rgba(168,85,247,0.1)',
      '--btn-shadow': '0 4px 16px rgba(192,132,252,0.4)',
    }
  },
  mono: {
    name: 'Mono',
    desc: 'Minimalist black & white',
    style: 'mono',
    vars: {
      '--bg-primary': '#FFFFFF',
      '--bg-secondary': '#F5F5F5',
      '--bg-sidebar': '#F5F5F5',
      '--bg-header': '#FFFFFF',
      '--bg-card': '#FFFFFF',
      '--bg-input': '#FFFFFF',
      '--bg-hover': '#EEEEEE',
      '--border-color': '#DDDDDD',
      '--border-light': '#EEEEEE',
      '--text-primary': '#111111',
      '--text-secondary': '#333333',
      '--text-muted': '#777777',
      '--text-faint': '#AAAAAA',
      '--accent': '#111111',
      '--accent-hover': '#333333',
      '--accent-bg': '#F0F0F0',
      '--accent-text': '#111111',
      '--success': '#333333',
      '--warning': '#666666',
      '--danger': '#111111',
      '--shadow': 'rgba(0,0,0,0.06)',
      '--shadow-lg': 'rgba(0,0,0,0.1)',
      '--radius-sm': '2px',
      '--radius-md': '3px',
      '--radius-lg': '4px',
      '--border-width': '1px',
      '--card-border-width': '1px',
      '--header-bg': 'var(--bg-header)',
      '--sidebar-bg': 'var(--bg-sidebar)',
      '--card-blur': '0',
      '--card-opacity': '1',
      '--font-weight-normal': '400',
      '--font-weight-bold': '500',
      '--font-weight-heavy': '600',
      '--header-border': '1px solid #DDDDDD',
      '--sidebar-border': '1px solid #DDDDDD',
      '--card-shadow': '0 1px 3px rgba(0,0,0,0.06)',
      '--card-hover-shadow': '0 4px 12px rgba(0,0,0,0.1)',
      '--btn-shadow': '0 1px 3px rgba(0,0,0,0.1)',
    }
  },
  grunge: {
    name: 'Grunge',
    desc: 'Rough, weathered, textured',
    style: 'grunge',
    vars: {
      '--bg-primary': '#2A2318',
      '--bg-secondary': '#33291E',
      '--bg-sidebar': '#241E15',
      '--bg-header': '#1E1A12',
      '--bg-card': '#352C22',
      '--bg-input': '#2A2318',
      '--bg-hover': '#3D3328',
      '--border-color': '#504030',
      '--border-light': '#3D3328',
      '--text-primary': '#D4C8B0',
      '--text-secondary': '#B8A888',
      '--text-muted': '#8A7860',
      '--text-faint': '#605040',
      '--accent': '#C8553A',
      '--accent-hover': '#E06848',
      '--accent-bg': 'rgba(200,85,58,0.12)',
      '--accent-text': '#E06848',
      '--success': '#7AA44A',
      '--warning': '#CC9933',
      '--danger': '#C83A3A',
      '--shadow': 'rgba(0,0,0,0.4)',
      '--shadow-lg': 'rgba(0,0,0,0.6)',
      '--radius-sm': '2px',
      '--radius-md': '3px',
      '--radius-lg': '4px',
      '--border-width': '2px',
      '--card-border-width': '2px',
      '--header-bg': 'var(--bg-header)',
      '--sidebar-bg': 'var(--bg-sidebar)',
      '--card-blur': '0',
      '--card-opacity': '1',
      '--font-weight-normal': '400',
      '--font-weight-bold': '700',
      '--font-weight-heavy': '800',
      '--header-border': '2px solid #504030',
      '--sidebar-border': '2px solid #504030',
      '--card-shadow': '2px 3px 0px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.03)',
      '--card-hover-shadow': '3px 4px 0px rgba(0,0,0,0.6), inset 0 1px 0 rgba(255,255,255,0.05)',
      '--btn-shadow': '2px 3px 0px rgba(0,0,0,0.5)',
    }
  },
  hacker: {
    name: 'Hacker',
    desc: 'Green on black terminal',
    style: 'hacker',
    vars: {
      '--bg-primary': '#0A0A0A',
      '--bg-secondary': '#0F0F0F',
      '--bg-sidebar': '#080808',
      '--bg-header': '#050505',
      '--bg-card': '#111111',
      '--bg-input': '#080808',
      '--bg-hover': '#1A1A1A',
      '--border-color': '#1A3A1A',
      '--border-light': '#0F1F0F',
      '--text-primary': '#00FF41',
      '--text-secondary': '#00CC33',
      '--text-muted': '#008822',
      '--text-faint': '#005518',
      '--accent': '#00FF41',
      '--accent-hover': '#33FF66',
      '--accent-bg': 'rgba(0,255,65,0.06)',
      '--accent-text': '#00FF41',
      '--success': '#00FF41',
      '--warning': '#CCFF00',
      '--danger': '#FF3300',
      '--shadow': 'rgba(0,255,65,0.03)',
      '--shadow-lg': 'rgba(0,255,65,0.06)',
      '--radius-sm': '0px',
      '--radius-md': '0px',
      '--radius-lg': '0px',
      '--border-width': '1px',
      '--card-border-width': '1px',
      '--header-bg': 'var(--bg-header)',
      '--sidebar-bg': 'var(--bg-sidebar)',
      '--card-blur': '0',
      '--card-opacity': '1',
      '--font-weight-normal': '400',
      '--font-weight-bold': '500',
      '--font-weight-heavy': '600',
      '--header-border': '1px solid #1A3A1A',
      '--sidebar-border': '1px solid #1A3A1A',
      '--card-shadow': '0 0 4px rgba(0,255,65,0.05)',
      '--card-hover-shadow': '0 0 12px rgba(0,255,65,0.1), 0 0 24px rgba(0,255,65,0.03)',
      '--btn-shadow': '0 0 12px rgba(0,255,65,0.2)',
      '--scrollbar-thumb': 'rgba(0,255,65,0.2)',
      '--scrollbar-thumb-hover': 'rgba(0,255,65,0.4)',
    }
  },
  highContrast: {
    name: 'High Contrast',
    desc: 'Maximum readability',
    style: 'highcontrast',
    vars: {
      '--bg-primary': '#000000',
      '--bg-secondary': '#1A1A1A',
      '--bg-sidebar': '#1A1A1A',
      '--bg-header': '#000000',
      '--bg-card': '#1A1A1A',
      '--bg-input': '#000000',
      '--bg-hover': '#333333',
      '--border-color': '#555555',
      '--border-light': '#333333',
      '--text-primary': '#FFFFFF',
      '--text-secondary': '#E0E0E0',
      '--text-muted': '#BBBBBB',
      '--text-faint': '#888888',
      '--accent': '#00BFFF',
      '--accent-hover': '#33CCFF',
      '--accent-bg': 'rgba(0,191,255,0.2)',
      '--accent-text': '#33CCFF',
      '--success': '#00FF7F',
      '--warning': '#FFD700',
      '--danger': '#FF4444',
      '--shadow': 'rgba(255,255,255,0.05)',
      '--shadow-lg': 'rgba(255,255,255,0.1)',
      '--radius-sm': '8px',
      '--radius-md': '10px',
      '--radius-lg': '12px',
      '--border-width': '2px',
      '--card-border-width': '2px',
      '--header-bg': 'var(--bg-header)',
      '--sidebar-bg': 'var(--bg-sidebar)',
      '--card-blur': '0',
      '--card-opacity': '1',
      '--font-weight-normal': '400',
      '--font-weight-bold': '700',
      '--font-weight-heavy': '800',
      '--header-border': '2px solid #555555',
      '--sidebar-border': '2px solid #555555',
      '--card-shadow': '0 0 0 2px #555555',
      '--card-hover-shadow': '0 0 0 2px #00BFFF',
      '--btn-shadow': '0 0 12px rgba(0,191,255,0.4)',
    }
  },
  sunset: {
    name: 'Sunset',
    desc: 'Warm gradient vibes',
    style: 'gradient',
    vars: {
      '--bg-primary': '#1A1020',
      '--bg-secondary': '#241530',
      '--bg-sidebar': '#1E1228',
      '--bg-header': '#1A1020',
      '--bg-card': 'rgba(255,255,255,0.05)',
      '--bg-input': 'rgba(255,255,255,0.04)',
      '--bg-hover': 'rgba(255,255,255,0.08)',
      '--border-color': 'rgba(255,140,80,0.15)',
      '--border-light': 'rgba(255,140,80,0.08)',
      '--text-primary': '#FDE8D8',
      '--text-secondary': '#E8C4AC',
      '--text-muted': '#B08870',
      '--text-faint': '#705040',
      '--accent': '#FF8C50',
      '--accent-hover': '#FFA878',
      '--accent-bg': 'rgba(255,140,80,0.12)',
      '--accent-text': '#FFA878',
      '--success': '#4ADE80',
      '--warning': '#FBBF24',
      '--danger': '#FB7185',
      '--shadow': 'rgba(0,0,0,0.3)',
      '--shadow-lg': 'rgba(0,0,0,0.5)',
      '--radius-sm': '10px',
      '--radius-md': '14px',
      '--radius-lg': '18px',
      '--border-width': '1px',
      '--card-border-width': '1px',
      '--header-bg': 'linear-gradient(135deg, #1A1020, #201530)',
      '--sidebar-bg': 'linear-gradient(180deg, #1E1228, #181025)',
      '--card-blur': '12px',
      '--card-opacity': '1',
      '--font-weight-normal': '400',
      '--font-weight-bold': '600',
      '--font-weight-heavy': '700',
      '--header-border': '1px solid rgba(255,140,80,0.12)',
      '--sidebar-border': '1px solid rgba(255,140,80,0.1)',
      '--card-shadow': '0 4px 20px rgba(255,100,50,0.06), 0 2px 8px rgba(0,0,0,0.2)',
      '--card-hover-shadow': '0 12px 36px rgba(255,100,50,0.12), 0 4px 12px rgba(0,0,0,0.3)',
      '--btn-shadow': '0 4px 16px rgba(255,140,80,0.4)',
    }
  },
};

// ── Popular editor & browser themes ─────────────────────────────────────────
// Compact palettes of the most-installed VS Code themes + Chrome's Material
// palettes, expanded into full theme var sets by paletteTheme(). Shown in their
// own "Editor & Browser Themes" section. Mirrored (same palettes) in pwa/app.js
// POPULAR_PALETTES — keep the two in sync. Accents are mid-tone on purpose: accent
// buttons draw white text, so a theme's signature bright yellow wouldn't read.
const POPULAR_PALETTES = {
  dracula:         { name: 'Dracula', desc: 'Classic purple & pink dark', dark: true, bg: '#282A36', bg2: '#21222C', sidebar: '#21222C', header: '#191A21', card: '#343746', input: '#21222C', hover: '#44475A', border: '#44475A', borderLight: '#343746', text: '#F8F8F2', text2: '#E2E2DC', muted: '#A2A9CC', faint: '#6272A4', accent: '#BD93F9', accentHover: '#CBA9FB', accentText: '#CAA9FA', success: '#50FA7B', warning: '#F1FA8C', danger: '#FF5555' },
  oneDarkPro:      { name: 'One Dark Pro', desc: "Atom's iconic dark", dark: true, bg: '#282C34', bg2: '#21252B', sidebar: '#21252B', header: '#1E2227', card: '#2C313A', input: '#1D1F23', hover: '#353B45', border: '#3E4452', borderLight: '#2C313A', text: '#D7DAE0', text2: '#ABB2BF', muted: '#8B919C', faint: '#5C6370', accent: '#61AFEF', accentHover: '#7CBEF4', accentText: '#7CBEF4', success: '#98C379', warning: '#E5C07B', danger: '#E06C75' },
  monokaiPro:      { name: 'Monokai Pro', desc: 'Warm, vivid Monokai', dark: true, bg: '#2D2A2E', bg2: '#221F22', sidebar: '#221F22', header: '#19181A', card: '#363337', input: '#221F22', hover: '#403E41', border: '#4A474B', borderLight: '#363337', text: '#FCFCFA', text2: '#C1C0C0', muted: '#939293', faint: '#727072', accent: '#AB9DF2', accentHover: '#BDB2F5', accentText: '#BDB2F5', success: '#A9DC76', warning: '#FFD866', danger: '#FF6188' },
  tokyoNight:      { name: 'Tokyo Night', desc: 'Neon-lit city after dark', dark: true, bg: '#1A1B26', bg2: '#16161E', sidebar: '#16161E', header: '#16161E', card: '#1F2335', input: '#16161E', hover: '#292E42', border: '#2F3549', borderLight: '#232433', text: '#C0CAF5', text2: '#A9B1D6', muted: '#7A80A3', faint: '#565F89', accent: '#7AA2F7', accentHover: '#8FB2FA', accentText: '#8FB2FA', success: '#9ECE6A', warning: '#E0AF68', danger: '#F7768E' },
  catppuccinMocha: { name: 'Catppuccin Mocha', desc: 'Soothing pastel dark', dark: true, radius: [8, 10, 14], bg: '#1E1E2E', bg2: '#181825', sidebar: '#181825', header: '#181825', card: '#28283D', input: '#181825', hover: '#313244', border: '#45475A', borderLight: '#313244', text: '#CDD6F4', text2: '#BAC2DE', muted: '#A6ADC8', faint: '#7F849C', accent: '#CBA6F7', accentHover: '#D7BBFA', accentText: '#D7BBFA', success: '#A6E3A1', warning: '#F9E2AF', danger: '#F38BA8' },
  catppuccinLatte: { name: 'Catppuccin Latte', desc: 'Soothing pastel light', dark: false, radius: [8, 10, 14], bg: '#EFF1F5', bg2: '#E6E9EF', sidebar: '#E6E9EF', header: '#DCE0E8', card: '#F8F9FB', input: '#FFFFFF', hover: '#DCE0E8', border: '#CCD0DA', borderLight: '#DCE0E8', text: '#4C4F69', text2: '#5C5F77', muted: '#6C6F85', faint: '#9CA0B0', accent: '#8839EF', accentHover: '#7426DB', accentText: '#7426DB', accentBg: '#EDE3FC', success: '#40A02B', warning: '#DF8E1D', danger: '#D20F39' },
  githubDimmed:    { name: 'GitHub Dark Dimmed', desc: "GitHub's soft dark", dark: true, bg: '#22272E', bg2: '#1C2128', sidebar: '#1C2128', header: '#1C2128', card: '#2D333B', input: '#1C2128', hover: '#373E47', border: '#444C56', borderLight: '#373E47', text: '#CDD9E5', text2: '#ADBAC7', muted: '#768390', faint: '#636E7B', accent: '#539BF5', accentHover: '#6CB6FF', accentText: '#6CB6FF', success: '#57AB5A', warning: '#C69026', danger: '#E5534B' },
  githubLight:     { name: 'GitHub Light', desc: "GitHub's crisp light", dark: false, bg: '#FFFFFF', bg2: '#F6F8FA', sidebar: '#F6F8FA', header: '#F6F8FA', card: '#FFFFFF', input: '#FFFFFF', hover: '#EAEEF2', border: '#D0D7DE', borderLight: '#D8DEE4', text: '#1F2328', text2: '#424A53', muted: '#656D76', faint: '#8C959F', accent: '#0969DA', accentHover: '#0550AE', accentText: '#0969DA', accentBg: '#DDF4FF', success: '#1A7F37', warning: '#9A6700', danger: '#D1242F' },
  nightOwl:        { name: 'Night Owl', desc: 'Made for late-night work', dark: true, bg: '#011627', bg2: '#01111D', sidebar: '#01111D', header: '#010E17', card: '#0B2942', input: '#01111D', hover: '#13344F', border: '#1D3B53', borderLight: '#0B2942', text: '#D6DEEB', text2: '#B8C4D6', muted: '#8BA0B4', faint: '#5F7E97', accent: '#82AAFF', accentHover: '#9DBCFF', accentText: '#9DBCFF', success: '#ADDB67', warning: '#ECC48D', danger: '#EF5350' },
  rosePine:        { name: 'Rosé Pine', desc: 'Muted, dusky florals', dark: true, radius: [8, 10, 14], bg: '#191724', bg2: '#1F1D2E', sidebar: '#1F1D2E', header: '#16141F', card: '#26233A', input: '#1F1D2E', hover: '#312E48', border: '#403D52', borderLight: '#26233A', text: '#E0DEF4', text2: '#C8C5E0', muted: '#908CAA', faint: '#6E6A86', accent: '#C4A7E7', accentHover: '#D2BBEE', accentText: '#EBBCBA', success: '#9CCFD8', warning: '#F6C177', danger: '#EB6F92' },
  palenight:       { name: 'Material Palenight', desc: 'Soft purple Material', dark: true, bg: '#292D3E', bg2: '#232635', sidebar: '#232635', header: '#202331', card: '#31364A', input: '#232635', hover: '#3A3F58', border: '#414863', borderLight: '#31364A', text: '#E4E8F7', text2: '#A6ACCD', muted: '#878EB0', faint: '#676E95', accent: '#C792EA', accentHover: '#D4A9EF', accentText: '#D4A9EF', success: '#C3E88D', warning: '#FFCB6B', danger: '#F07178' },
  gruvboxDark:     { name: 'Gruvbox Dark', desc: 'Retro groove, earthy warmth', dark: true, radius: [4, 6, 8], bg: '#282828', bg2: '#1D2021', sidebar: '#1D2021', header: '#1D2021', card: '#32302F', input: '#1D2021', hover: '#3C3836', border: '#504945', borderLight: '#3C3836', text: '#EBDBB2', text2: '#D5C4A1', muted: '#A89984', faint: '#7C6F64', accent: '#FE8019', accentHover: '#FF9A45', accentText: '#FE9A4A', success: '#B8BB26', warning: '#FABD2F', danger: '#FB4934' },
  everforest:      { name: 'Everforest', desc: 'Comfy green forest dark', dark: true, bg: '#2D353B', bg2: '#272E33', sidebar: '#272E33', header: '#232A2E', card: '#343F44', input: '#272E33', hover: '#3D484D', border: '#475258', borderLight: '#3D484D', text: '#D3C6AA', text2: '#C5BA9F', muted: '#9DA9A0', faint: '#7A8478', accent: '#7FBBB3', accentHover: '#93C9C1', accentText: '#A7C080', success: '#A7C080', warning: '#DBBC7F', danger: '#E67E80' },
  kanagawa:        { name: 'Kanagawa', desc: 'Inspired by The Great Wave', dark: true, bg: '#1F1F28', bg2: '#1A1A22', sidebar: '#1A1A22', header: '#16161D', card: '#2A2A37', input: '#16161D', hover: '#363646', border: '#3C3C51', borderLight: '#2A2A37', text: '#DCD7BA', text2: '#C8C093', muted: '#938F7E', faint: '#727169', accent: '#7E9CD8', accentHover: '#98B0E2', accentText: '#98B0E2', success: '#98BB6C', warning: '#E6C384', danger: '#E46876' },
  synthwave84:     { name: "SynthWave '84", desc: 'Retro neon outrun', dark: true, bg: '#262335', bg2: '#241B2F', sidebar: '#241B2F', header: '#1E1A2B', card: '#2A2139', input: '#1E1A2B', hover: '#34294F', border: '#3E3460', borderLight: '#2F2645', text: '#F4EEFF', text2: '#D8CDEB', muted: '#9A92BE', faint: '#6D6A99', accent: '#FF7EDB', accentHover: '#FF9EE5', accentText: '#FF9EE5', success: '#72F1B8', warning: '#FEDE5D', danger: '#FE4450' },
  solarizedDark:   { name: 'Solarized Dark', desc: 'Precision colors, dark', dark: true, bg: '#002B36', bg2: '#00212B', sidebar: '#00212B', header: '#001E26', card: '#073642', input: '#00212B', hover: '#0A4555', border: '#124D5C', borderLight: '#073642', text: '#EEE8D5', text2: '#93A1A1', muted: '#839496', faint: '#586E75', accent: '#268BD2', accentHover: '#3A9BE0', accentText: '#4AA3E3', success: '#859900', warning: '#B58900', danger: '#DC322F' },
  solarizedLight:  { name: 'Solarized Light', desc: 'Precision colors, light', dark: false, bg: '#FDF6E3', bg2: '#EEE8D5', sidebar: '#EEE8D5', header: '#EEE8D5', card: '#FFFBEF', input: '#FDF6E3', hover: '#E8E1CB', border: '#DDD6C1', borderLight: '#EEE8D5', text: '#073642', text2: '#586E75', muted: '#657B83', faint: '#93A1A1', accent: '#268BD2', accentHover: '#1F78B8', accentText: '#1F6FAB', accentBg: '#E3EEF5', success: '#859900', warning: '#B58900', danger: '#DC322F' },
  materialDark:    { name: 'Material Dark', desc: "Chrome's dark mode palette", dark: true, radius: [8, 12, 16], bg: '#202124', bg2: '#292A2D', sidebar: '#292A2D', header: '#35363A', card: '#303134', input: '#202124', hover: '#3C4043', border: '#3C4043', borderLight: '#303134', text: '#E8EAED', text2: '#BDC1C6', muted: '#9AA0A6', faint: '#5F6368', accent: '#8AB4F8', accentHover: '#AECBFA', accentText: '#AECBFA', success: '#81C995', warning: '#FDD663', danger: '#F28B82' },
  materialLight:   { name: 'Material Light', desc: "Chrome's light Material palette", dark: false, radius: [8, 12, 16], bg: '#FFFFFF', bg2: '#F8F9FA', sidebar: '#F1F3F4', header: '#F1F3F4', card: '#FFFFFF', input: '#FFFFFF', hover: '#E8EAED', border: '#DADCE0', borderLight: '#E8EAED', text: '#202124', text2: '#3C4043', muted: '#5F6368', faint: '#80868B', accent: '#1A73E8', accentHover: '#1967D2', accentText: '#1967D2', accentBg: '#E8F0FE', success: '#188038', warning: '#E37400', danger: '#D93025' },
};
function _hexRgb(hex) {
  const h = String(hex).replace('#', '');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}
function paletteTheme(p) {
  const [r, g, b] = _hexRgb(p.accent);
  const [mr, mg, mb] = _hexRgb(p.muted);
  const [sm, md, lg] = p.radius || [6, 8, 10];
  const a = (al) => `rgba(${r},${g},${b},${al})`;
  return {
    name: p.name, desc: p.desc, style: 'standard', dark: !!p.dark, group: 'popular',
    vars: {
      '--bg-primary': p.bg, '--bg-secondary': p.bg2, '--bg-sidebar': p.sidebar, '--bg-header': p.header,
      '--bg-card': p.card, '--bg-input': p.input, '--bg-hover': p.hover,
      '--border-color': p.border, '--border-light': p.borderLight,
      '--text-primary': p.text, '--text-secondary': p.text2, '--text-muted': p.muted, '--text-faint': p.faint,
      '--accent': p.accent, '--accent-hover': p.accentHover, '--accent-bg': p.accentBg || a(p.dark ? 0.16 : 0.12), '--accent-text': p.accentText,
      '--success': p.success, '--warning': p.warning, '--danger': p.danger,
      '--shadow': p.dark ? 'rgba(0,0,0,0.3)' : 'rgba(0,0,0,0.08)',
      '--shadow-lg': p.dark ? 'rgba(0,0,0,0.5)' : 'rgba(0,0,0,0.12)',
      '--radius-sm': sm + 'px', '--radius-md': md + 'px', '--radius-lg': lg + 'px',
      '--border-width': '1px', '--card-border-width': '1.5px',
      '--header-bg': 'var(--bg-header)', '--sidebar-bg': 'var(--bg-sidebar)',
      '--card-blur': '0', '--card-opacity': '1',
      '--font-weight-normal': '400', '--font-weight-bold': '700', '--font-weight-heavy': '800',
      '--header-border': '1px solid var(--border-color)', '--sidebar-border': '1px solid var(--border-color)',
      '--card-shadow': p.dark ? '0 2px 8px rgba(0,0,0,0.3), 0 1px 2px rgba(0,0,0,0.2)' : '0 2px 8px rgba(0,0,0,0.08), 0 1px 2px rgba(0,0,0,0.06)',
      '--card-hover-shadow': p.dark ? '0 12px 28px rgba(0,0,0,0.4), 0 4px 8px rgba(0,0,0,0.3)' : '0 12px 28px rgba(0,0,0,0.12), 0 4px 8px rgba(0,0,0,0.08)',
      '--btn-shadow': `0 2px 8px ${a(p.dark ? 0.35 : 0.3)}`,
      '--scrollbar-thumb': `rgba(${mr},${mg},${mb},0.3)`,
      '--scrollbar-thumb-hover': `rgba(${mr},${mg},${mb},0.5)`,
    },
  };
}
for (const [id, p] of Object.entries(POPULAR_PALETTES)) COLOR_THEMES[id] = paletteTheme(p);

// ── Signature mixes ─────────────────────────────────────────────────────────
// Original palettes built on unexpected color pairings (buttons in one hue, links
// in another, status colors chosen to match). Same compact format + expansion as
// POPULAR_PALETTES, shown in their own "Signature Mixes" section. Mirrored (same
// palettes) in pwa/app.js UNIQUE_PALETTES — keep the two in sync. Darks avoid pure
// black and max-white text (HDR OLED).
const UNIQUE_PALETTES = {
  blueprint:       { name: 'Blueprint', desc: 'Drafting cyan on blueprint blue', dark: true, radius: [2, 3, 4], bg: '#12305A', bg2: '#0F2950', sidebar: '#0D2547', header: '#0B2142', card: '#18396A', input: '#0F2950', hover: '#1F4479', border: '#2C5288', borderLight: '#1F4479', text: '#E6F0FF', text2: '#C3D6F2', muted: '#8FAAD3', faint: '#6582B0', accent: '#2E8FD0', accentHover: '#45A2DE', accentText: '#8FD3FF', success: '#5FD3A0', warning: '#F2C14E', danger: '#FF7A6B' },
  copperPatina:    { name: 'Copper Patina', desc: 'Verdigris teal & burnished copper', dark: true, bg: '#16292A', bg2: '#122223', sidebar: '#112021', header: '#0F1C1D', card: '#1D3435', input: '#122223', hover: '#264243', border: '#2F4F4F', borderLight: '#223B3C', text: '#E8E2D6', text2: '#CFC6B4', muted: '#93A89F', faint: '#6A817A', accent: '#C06A35', accentHover: '#D27E48', accentText: '#E59A66', success: '#6FBF9A', warning: '#D9A441', danger: '#D9594C' },
  aurora:          { name: 'Aurora', desc: 'Green & violet over a polar night', dark: true, radius: [8, 10, 14], bg: '#0F1A26', bg2: '#0C1620', sidebar: '#0B141D', header: '#0A121A', card: '#152535', input: '#0C1620', hover: '#1C3044', border: '#24394F', borderLight: '#1A2B3D', text: '#E2F1EE', text2: '#BFD9D4', muted: '#86A6A6', faint: '#5E7D84', accent: '#258F72', accentHover: '#2FA584', accentText: '#ACA0FF', success: '#7FD68A', warning: '#E8C56A', danger: '#E77AA3' },
  emberAsh:        { name: 'Ember & Ash', desc: 'Smoldering orange on cool charcoal', dark: true, bg: '#1E1F22', bg2: '#191A1C', sidebar: '#18191B', header: '#151617', card: '#26272B', input: '#191A1C', hover: '#303136', border: '#393B40', borderLight: '#2B2C30', text: '#ECE7E2', text2: '#CFC8C1', muted: '#9A948E', faint: '#6E6964', accent: '#D0531F', accentHover: '#E26A35', accentText: '#FF9259', success: '#7DB37A', warning: '#E3A33B', danger: '#E5484D' },
  bioluminescence: { name: 'Bioluminescence', desc: 'Glowing cyan & jellyfish pink', dark: true, radius: [8, 10, 14], bg: '#08192A', bg2: '#071522', sidebar: '#06131F', header: '#05111B', card: '#0D2436', input: '#071522', hover: '#133146', border: '#193A52', borderLight: '#102A3D', text: '#D8F3F5', text2: '#B2DCE2', muted: '#73A4AE', faint: '#4F7C87', accent: '#0B8585', accentHover: '#0E9C9C', accentText: '#5AE6DE', success: '#5BE3A0', warning: '#F5C66A', danger: '#FF6AAA' },
  plumGold:        { name: 'Plum & Gold', desc: 'Velvet plum with antique gold', dark: true, bg: '#24152A', bg2: '#1E1123', sidebar: '#1D1022', header: '#190E1D', card: '#2E1C35', input: '#1E1123', hover: '#3A2442', border: '#46304F', borderLight: '#352240', text: '#F2E8EE', text2: '#DCCBD6', muted: '#A790A3', faint: '#7A6378', accent: '#A8842C', accentHover: '#BC983C', accentText: '#E2C26A', success: '#8CC08A', warning: '#E6B450', danger: '#E2647A' },
  vaporwave:       { name: 'Vaporwave', desc: 'Hot pink & mint on dusk purple', dark: true, radius: [8, 10, 14], bg: '#221A3A', bg2: '#1C1531', sidebar: '#1B142F', header: '#17112A', card: '#2B2148', input: '#1C1531', hover: '#362A58', border: '#44356A', borderLight: '#322752', text: '#F5ECFF', text2: '#DACCF2', muted: '#A492C8', faint: '#7867A0', accent: '#D0428F', accentHover: '#E05CA6', accentText: '#5FE6D0', success: '#7BE8A8', warning: '#FFD27A', danger: '#FF5C7A' },
  espresso:        { name: 'Espresso', desc: 'Dark roast with a crema finish', dark: true, bg: '#211915', bg2: '#1B1411', sidebar: '#1A1310', header: '#16100D', card: '#2A201B', input: '#1B1411', hover: '#352923', border: '#42332B', borderLight: '#30251F', text: '#F0E6DC', text2: '#D6C6B6', muted: '#A28F7E', faint: '#776656', accent: '#A86B3C', accentHover: '#BC7F4E', accentText: '#D9A77A', success: '#8DB583', warning: '#D9A75A', danger: '#D96A5A' },
  absinthe:        { name: 'Absinthe', desc: 'Chartreuse glow in a green bottle', dark: true, bg: '#141C14', bg2: '#111811', sidebar: '#101610', header: '#0E140E', card: '#1A251A', input: '#111811', hover: '#223022', border: '#2C3D2B', borderLight: '#1F2C1F', text: '#E6EEDC', text2: '#C9D6BC', muted: '#93A585', faint: '#687A5D', accent: '#5F8A10', accentHover: '#729F1A', accentText: '#B5E04A', success: '#7FD18B', warning: '#E8C547', danger: '#E0605A' },
  nebula:          { name: 'Nebula', desc: 'Violet space, magenta dust', dark: true, radius: [8, 10, 14], bg: '#15142B', bg2: '#121124', sidebar: '#111023', header: '#0F0E1F', card: '#1D1B3A', input: '#121124', hover: '#272549', border: '#322F59', borderLight: '#232143', text: '#ECE9FF', text2: '#CFCAF0', muted: '#9690C2', faint: '#6B6596', accent: '#7B5CE0', accentHover: '#8F74EA', accentText: '#F28AD0', success: '#6ED8C0', warning: '#F2C46A', danger: '#FF6B8B' },
  matchaLatte:     { name: 'Matcha Latte', desc: 'Whisked green tea & steamed milk', dark: false, radius: [8, 10, 14], bg: '#F3EFE4', bg2: '#EAE5D6', sidebar: '#EAE5D6', header: '#E3DDCB', card: '#FBF9F3', input: '#FFFFFF', hover: '#E3DDCB', border: '#D5CDB6', borderLight: '#E3DDCB', text: '#2E3424', text2: '#4A5340', muted: '#6F775F', faint: '#9DA28C', accent: '#5A7D2A', accentHover: '#4A6A20', accentText: '#4A6A20', accentBg: '#E3EBD2', success: '#3F8A3A', warning: '#B7791F', danger: '#C2453A' },
  peachTeal:       { name: 'Peach & Teal', desc: 'Sunny apricot with a deep teal pop', dark: false, bg: '#FCEFE6', bg2: '#F8E4D6', sidebar: '#F8E4D6', header: '#F4D9C6', card: '#FFF9F5', input: '#FFFFFF', hover: '#F4D9C6', border: '#EBCBB4', borderLight: '#F4D9C6', text: '#2F2A28', text2: '#4F4440', muted: '#7D6A62', faint: '#A8968D', accent: '#127C78', accentHover: '#0E6663', accentText: '#0E6663', accentBg: '#D5ECEA', success: '#2E8A4A', warning: '#C47A12', danger: '#D0443A' },
  lavenderSage:    { name: 'Lavender & Sage', desc: 'Herb-garden purple & soft green', dark: false, radius: [8, 10, 14], bg: '#F1EEF6', bg2: '#E8E3F0', sidebar: '#E8E3F0', header: '#DFD8EA', card: '#FBFAFD', input: '#FFFFFF', hover: '#DFD8EA', border: '#D1C8E0', borderLight: '#DFD8EA', text: '#2D2838', text2: '#4A4359', muted: '#716A80', faint: '#9F98AD', accent: '#7656B5', accentHover: '#6446A0', accentText: '#4F7A4B', accentBg: '#E8E0F5', success: '#5E8C5A', warning: '#B98324', danger: '#C24E5E' },
  terracotta:      { name: 'Terracotta', desc: 'Sun-baked clay & olive groves', dark: false, radius: [4, 6, 8], bg: '#F2E6DA', bg2: '#EADBCB', sidebar: '#EADBCB', header: '#E2CFBC', card: '#FBF5EF', input: '#FFFFFF', hover: '#E2CFBC', border: '#D6BFA8', borderLight: '#E2CFBC', text: '#3A2A20', text2: '#5A4335', muted: '#84695A', faint: '#AD9686', accent: '#B5532E', accentHover: '#9C4525', accentText: '#5F6F22', accentBg: '#F3DDD2', success: '#6B7F2E', warning: '#C28A1E', danger: '#B83A2E' },
  sakuraIndigo:    { name: 'Sakura & Indigo', desc: 'Cherry blossoms & indigo dye', dark: false, bg: '#FBEFF2', bg2: '#F6E3E8', sidebar: '#F6E3E8', header: '#F0D6DE', card: '#FFFAFB', input: '#FFFFFF', hover: '#F0D6DE', border: '#E7C6D0', borderLight: '#F0D6DE', text: '#23233F', text2: '#3D3D60', muted: '#6A6888', faint: '#9C99B3', accent: '#3D4A9E', accentHover: '#313D86', accentText: '#313D86', accentBg: '#E1E4F5', success: '#3E8A5E', warning: '#B57B1C', danger: '#C93A5E' },
  risograph:       { name: 'Risograph', desc: 'Blue & fluoro pink ink on newsprint', dark: false, radius: [2, 3, 4], bg: '#F4F1E8', bg2: '#ECE8DC', sidebar: '#ECE8DC', header: '#E4DFD0', card: '#FBFAF5', input: '#FFFFFF', hover: '#E4DFD0', border: '#D3CDBB', borderLight: '#E4DFD0', text: '#1F2433', text2: '#3A4052', muted: '#686D7C', faint: '#9A9DA6', accent: '#0074B8', accentHover: '#00629C', accentText: '#D6336C', accentBg: '#DDEBF5', success: '#00965A', warning: '#D98200', danger: '#E0386B' },
  seafoamCoral:    { name: 'Seafoam & Coral', desc: 'Mint shallows with a coral reef', dark: false, radius: [8, 10, 14], bg: '#E8F4F0', bg2: '#DCEEE8', sidebar: '#DCEEE8', header: '#CFE6DE', card: '#F7FCFA', input: '#FFFFFF', hover: '#CFE6DE', border: '#BBD9CE', borderLight: '#CFE6DE', text: '#1E3330', text2: '#355049', muted: '#5C7A72', faint: '#8DA8A0', accent: '#D9573F', accentHover: '#C24A34', accentText: '#B84530', accentBg: '#FBE3DD', success: '#2E9A6A', warning: '#C98A1A', danger: '#C8343A' },
  arctic:          { name: 'Arctic', desc: 'Glacier ice & deep indigo', dark: false, bg: '#EEF3F8', bg2: '#E3EBF3', sidebar: '#E3EBF3', header: '#D8E3EE', card: '#FAFCFE', input: '#FFFFFF', hover: '#D8E3EE', border: '#C6D4E3', borderLight: '#D8E3EE', text: '#1A2433', text2: '#34435A', muted: '#5E6F86', faint: '#8E9DB1', accent: '#3B4DB8', accentHover: '#2F3F9E', accentText: '#2F3F9E', accentBg: '#E0E5F7', success: '#1F8A7A', warning: '#B8801C', danger: '#C83C4C' },
};
for (const [id, p] of Object.entries(UNIQUE_PALETTES)) COLOR_THEMES[id] = { ...paletteTheme(p), group: 'unique' };

// Which themes count as dark (for scrollbar styling, etc.) — palette themes carry `dark`.
const DARK_THEMES = ['dark', 'midnight', 'ocean', 'highContrast', 'glassDark', 'neon', 'nord', 'sunset', 'grunge', 'hacker'];

let _themeVarsApplied = [];
function applyTheme(themeId, opts) {
  const theme = COLOR_THEMES[themeId];
  if (!theme) return;
  const root = document.documentElement;

  // Drop vars the previous theme set that this one doesn't define (e.g. a dark
  // theme's --scrollbar-thumb), so nothing leaks across theme switches.
  for (const prop of _themeVarsApplied) {
    if (!(prop in theme.vars)) root.style.removeProperty(prop);
  }
  // Apply all CSS custom properties
  for (const [prop, val] of Object.entries(theme.vars)) {
    root.style.setProperty(prop, val);
  }
  _themeVarsApplied = Object.keys(theme.vars);

  // Mark dark/light
  const isDark = theme.dark === true || DARK_THEMES.includes(themeId);
  // Drive native controls (the <select> dropdown popup, scrollbars, etc.) to match the
  // theme. On Windows, color-scheme — not option {background} — controls the popup color.
  root.style.colorScheme = isDark ? 'dark' : 'light';
  document.body.classList.toggle('theme-dark', isDark);
  document.body.classList.toggle('theme-light', !isDark);
  document.body.dataset.theme = themeId;

  // Apply style class for special visual treatments
  document.body.classList.remove('style-glass', 'style-neon', 'style-brutalist', 'style-soft', 'style-mono', 'style-gradient', 'style-dark', 'style-nord', 'style-midnight', 'style-forest', 'style-ocean', 'style-rose', 'style-sand', 'style-grunge', 'style-hacker', 'style-highcontrast');
  if (theme.style && theme.style !== 'standard') {
    document.body.classList.add('style-' + theme.style);
  }

  // Tell the main process whether Liquid Glass is active, so its "maximize" leaves a small
  // inset — that keeps the window from fully covering the screen, which is what lets Win11
  // keep the acrylic desktop-see-through alive while expanded.
  try { if (window.api && window.api.win && window.api.win.setGlassMode) window.api.win.setGlassMode(theme.style === 'glass'); } catch {}

  // Liquid-glass translucency (0 = frosted/opaque, 1 = fully translucent)
  applyGlassStrength();

  // Ambient FX layer
  if (window.ThemeFx) window.ThemeFx.init(themeId);

  // Optionally make Windows itself match the theme (accent / tinted).
  maybeSyncWindows(opts);
}

// ── Windows theme sync ───────────────────────────────────────────────────────
// settings.osThemeMode = 'off' | 'accent' | 'tinted' drives whether Windows follows
// the app theme (see ipc/os-theme.js). 'accent' matches Windows dark/light mode + sets
// the accent color used for highlights/selected items/links (NOT flooding surfaces).
// 'tinted' also colours Start, the taskbar and title bars — with deep shades of the
// theme (its background blended with the accent), never the raw accent — the most
// Windows exposes without high contrast (which would force-flatten every app, incl.
// this one). Startup applies come from the top window only (split panes / the
// desktop-mode window share the one OS); a theme the user picks in a pane does push.
// Re-applies are debounced so flipping theme cards doesn't spam the shell.
let _winSyncTimer = null;
function _isDarkNow() { return document.body.classList.contains('theme-dark'); }
// Resolve any CSS color (e.g. a theme var) to { r, g, b } via computed style.
function resolveColorRgb(cssColor) {
  try {
    const el = document.createElement('span');
    el.style.cssText = `color:${cssColor};display:none`;
    document.body.appendChild(el);
    const cs = getComputedStyle(el).color; // "rgb(r, g, b)" / "rgba(r, g, b, a)"
    el.remove();
    const m = cs.match(/rgba?\(([^)]+)\)/i);
    if (!m) return null;
    const p = m[1].split(',').map((s) => parseFloat(s.trim()));
    if (p.length < 3 || p.slice(0, 3).some((n) => !Number.isFinite(n))) return null;
    return { r: Math.round(p[0]), g: Math.round(p[1]), b: Math.round(p[2]) };
  } catch { return null; }
}
function resolveAccentRgb() { return resolveColorRgb('var(--accent)'); }
function _pushWindowsTheme(mode) {
  if (!(window.api && window.api.osTheme)) return Promise.resolve({ ok: false });
  if (mode === 'accent' || mode === 'tinted') {
    const rgb = resolveAccentRgb();
    if (!rgb) return Promise.resolve({ ok: false });
    const payload = { ...rgb, dark: _isDarkNow() };
    if (mode === 'tinted') {
      payload.tint = {
        bg: resolveColorRgb('var(--bg-primary)') || rgb,
        header: resolveColorRgb('var(--bg-header)') || resolveColorRgb('var(--bg-primary)') || rgb,
      };
    }
    return Promise.resolve(window.api.osTheme.apply(payload));
  }
  return Promise.resolve({ ok: false });
}

// Progress popup for OS-theme work. Main reports osTheme:progress { op, pct, label };
// each op's 0-100 is mapped into a slice of the bar (a mode switch = restore then
// apply). The popup only appears if the work takes longer than a blink, then
// fills to 100% and fades out; errors stay up a little longer.
let _osProg = null, _osProgShowT = null, _osProgHideT = null, _osProgBound = false;
let _osOps = 0, _osProgMap = {}, _osProgLast = { pct: 0, label: 'Starting…' };
function _osProgEl() {
  if (_osProg && document.body.contains(_osProg)) return _osProg;
  _osProg = document.createElement('div');
  _osProg.className = 'os-theme-progress';
  _osProg.setAttribute('role', 'status');
  _osProg.innerHTML = `
    <div class="os-theme-progress-head"><span class="os-theme-progress-title">Updating Windows theme</span><span class="os-theme-progress-pct">0%</span></div>
    <div class="os-theme-progress-track"><div class="os-theme-progress-fill"></div></div>
    <div class="os-theme-progress-label">Starting…</div>`;
  document.body.appendChild(_osProg);
  return _osProg;
}
function _osProgSet(pct, label) {
  const el = _osProgEl();
  const p = Math.max(0, Math.min(100, Math.round(pct)));
  el.querySelector('.os-theme-progress-fill').style.width = p + '%';
  el.querySelector('.os-theme-progress-pct').textContent = p + '%';
  if (label) el.querySelector('.os-theme-progress-label').textContent = label;
}
const _osProgVisible = () => !!(_osProg && _osProg.classList.contains('show'));
function _osProgHide(delay) {
  clearTimeout(_osProgHideT);
  _osProgHideT = setTimeout(() => { if (_osProg && _osOps === 0) _osProg.classList.remove('show', 'error'); }, delay);
}
function _bindOsProgress() {
  if (_osProgBound || !(window.api && window.api.osTheme && window.api.osTheme.onProgress)) return;
  _osProgBound = true;
  window.api.osTheme.onProgress((d) => {
    if (!d || _osOps === 0) return;
    const [from, to] = _osProgMap[d.op] || [0, 100];
    _osProgLast = { pct: from + (to - from) * (Number(d.pct) || 0) / 100, label: d.label };
    if (_osProgVisible()) _osProgSet(_osProgLast.pct, _osProgLast.label);
  });
}
// Run one OS-theme job (fn returns the IPC promise) with the popup around it.
async function _runOsThemeOp(title, map, fn) {
  _bindOsProgress();
  _osOps++;
  _osProgMap = map || {};
  _osProgLast = { pct: 0, label: 'Starting…' };
  clearTimeout(_osProgHideT);
  const el = _osProgEl();
  el.querySelector('.os-theme-progress-title').textContent = title;
  el.classList.remove('error');
  if (_osProgVisible()) _osProgSet(0, 'Starting…');
  else {
    clearTimeout(_osProgShowT);
    _osProgShowT = setTimeout(() => {
      if (_osOps === 0) return;
      _osProgSet(_osProgLast.pct, _osProgLast.label);
      el.classList.add('show');
    }, 200);
  }
  let res;
  try { res = await fn(); } catch (e) { res = { ok: false, error: e && e.message }; }
  _osOps = Math.max(0, _osOps - 1);
  if (_osOps > 0) return res;
  clearTimeout(_osProgShowT);
  if (res && res.ok === false && res.error && res.error !== 'Windows only') {
    _osProgSet(100, 'Couldn’t update Windows: ' + String(res.error).split('\n')[0].slice(0, 120));
    el.classList.add('show', 'error');
    _osProgHide(4000);
  } else if (_osProgVisible()) {
    _osProgSet(100, (res && res.unchanged) ? 'Windows already matches' : 'Done');
    _osProgHide(700);
  }
  return res;
}

// Re-apply the current mode when the app theme changes (debounced).
function maybeSyncWindows(opts) {
  try {
    if (window.windowSplit && window.windowSplit.EMBEDDED && !(opts && opts.fromUser)) return;
    const mode = (typeof dataManager !== 'undefined' && dataManager.settings && dataManager.settings.osThemeMode) || 'off';
    if (mode === 'off' || !(window.api && window.api.osTheme)) return;
    clearTimeout(_winSyncTimer);
    _winSyncTimer = setTimeout(() => {
      _runOsThemeOp('Updating Windows theme', { apply: [0, 100] }, () => _pushWindowsTheme(mode));
    }, 250);
  } catch {}
}
// User changed the mode in Settings: revert Windows to its real state first (clean
// transition), then apply the new mode.
function setWindowsThemeMode(mode) {
  dataManager.updateSettings({ osThemeMode: mode });
  if (!(window.api && window.api.osTheme)) return;
  clearTimeout(_winSyncTimer);
  const on = mode !== 'off';
  _runOsThemeOp(on ? 'Matching Windows to the app' : 'Restoring Windows colors',
    on ? { restore: [0, 40], apply: [40, 100] } : { restore: [0, 100] },
    async () => {
      const r = await Promise.resolve(window.api.osTheme.restore()).catch((e) => ({ ok: false, error: e && e.message }));
      if (!on) return r;
      return _pushWindowsTheme(mode);
    });
}
window.maybeSyncWindows = maybeSyncWindows;
window.setWindowsThemeMode = setWindowsThemeMode;

// Push the saved Liquid Glass slider value into the CSS var the .style-glass
// rules read. Harmless for non-glass themes (no rule consumes it there).
function applyGlassStrength(val) {
  const s = (typeof val === 'number')
    ? val
    : (typeof dataManager?.settings?.glassStrength === 'number' ? dataManager.settings.glassStrength : 0.5);
  document.documentElement.style.setProperty('--glass-strength', String(Math.max(0, Math.min(1, s))));
}
window.applyGlassStrength = applyGlassStrength;

let _settingsTab = 'appearance'; // remembered across re-renders of the Settings page

function renderSettings() {
  const container = document.getElementById('view-settings');
  const currentTheme = dataManager.settings.theme || 'default';
  const noteSize = dataManager.settings.noteSize || 'medium';
  const projIndicator = dataManager.settings.projectIndicator || 'dot';

  container.innerHTML = `
    <div class="settings-page settings-tabbed">
      <nav class="settings-nav">
        <div class="settings-nav-title">Settings</div>
        <button class="settings-nav-item" data-tab="appearance"><span class="settings-nav-ico">🎨</span> Appearance</button>
        <button class="settings-nav-item" data-tab="general"><span class="settings-nav-ico">⚙️</span> General</button>
        <button class="settings-nav-item" data-tab="accounts"><span class="settings-nav-ico">🔗</span> Linked Accounts</button>
        <button class="settings-nav-item" data-tab="calendar"><span class="settings-nav-ico">📅</span> Calendar</button>
        <button class="settings-nav-item" data-tab="integrations"><span class="settings-nav-ico">🧩</span> Integrations</button>
        <button class="settings-nav-item" data-tab="hotbar"><span class="settings-nav-ico">🧰</span> Hotbar</button>
        <button class="settings-nav-item" data-tab="mobile"><span class="settings-nav-ico">📱</span> Mobile</button>
        <button class="settings-nav-item" data-tab="data"><span class="settings-nav-ico">💾</span> Data</button>
        <button class="settings-nav-item" data-tab="about"><span class="settings-nav-ico">ℹ️</span> About</button>
      </nav>
      <div class="settings-content">

      <section class="settings-tab-panel" data-panel="appearance">
      <!-- Theme Selection -->
      <div class="settings-section">
        <h3 class="settings-section-title">Color Theme</h3>
        ${[['classic', 'App Themes', ''], ['popular', 'Editor &amp; Browser Themes', 'Ports of the most popular VS Code themes and Chrome’s Material palettes.'], ['unique', 'Signature Mixes', 'Original palettes built on unexpected color pairings: buttons in one hue, links in another.']].map(([grp, label, hint]) => `
        <div class="settings-theme-group-title">${label}</div>
        ${hint ? `<p class="settings-section-hint">${hint}</p>` : ''}
        <div class="settings-theme-grid">
          ${Object.entries(COLOR_THEMES).filter(([, t]) => (t.group || 'classic') === grp).map(([id, theme]) => {
            const previewStyle = theme.style || 'standard';
            const previewRadius = theme.vars['--radius-lg'] || '12px';
            const previewCardRadius = theme.vars['--radius-md'] || '10px';
            const previewBorderW = theme.vars['--card-border-width'] || '1.5px';
            const cardShadow = theme.vars['--card-shadow'] || 'none';
            return `<button class="settings-theme-card ${id === currentTheme ? 'active' : ''}" data-theme="${id}">
              <div class="settings-theme-preview" style="background:${theme.vars['--bg-primary']};border-radius:${previewRadius} ${previewRadius} 0 0">
                <div class="settings-theme-header-bar" style="background:${theme.vars['--bg-header']};border-bottom:${previewBorderW} solid ${theme.vars['--border-color']}">
                  <span style="color:${theme.vars['--accent']};font-size:9px;font-weight:${theme.vars['--font-weight-bold'] || 700}">Tab</span>
                  <span style="color:${theme.vars['--text-muted']};font-size:9px">Tab</span>
                </div>
                <div class="settings-theme-body" style="background:${theme.vars['--bg-secondary']}">
                  <div class="settings-theme-card-preview" style="background:${theme.vars['--bg-card']};border:${previewBorderW} solid ${theme.vars['--border-color']};border-radius:${previewCardRadius};box-shadow:${cardShadow}">
                    <div style="width:60%;height:4px;background:${theme.vars['--text-primary']};border-radius:2px;margin-bottom:3px"></div>
                    <div style="width:40%;height:3px;background:${theme.vars['--text-muted']};border-radius:2px"></div>
                  </div>
                  <div style="width:30px;height:6px;background:${theme.vars['--accent']};border-radius:${theme.vars['--radius-sm'] || '8px'};margin-top:4px"></div>
                </div>
              </div>
              <div class="settings-theme-info">
                <div class="settings-theme-name">${theme.name}</div>
                <div class="settings-theme-desc">${theme.desc}</div>
              </div>
              ${id === currentTheme ? '<div class="settings-theme-check">&#10003;</div>' : ''}
            </button>`;
          }).join('')}
        </div>`).join('')}
      </div>

      <!-- Note Size -->
      <div class="settings-section">
        <h3 class="settings-section-title">Note Card Size</h3>
        <div class="settings-option-row">
          ${[['xs', 'Extra Small'], ['compact', 'Compact'], ['medium', 'Medium'], ['large', 'Large']].map(([size, label]) => `
            <button class="settings-size-btn ${size === noteSize ? 'active' : ''}" data-size="${size}">
              <div class="settings-size-preview settings-size-${size}">
                <div class="settings-size-lines">
                  <div></div><div></div><div></div>
                </div>
              </div>
              <span>${label}</span>
            </button>
          `).join('')}
        </div>
      </div>

      <!-- Sidebar project indicator -->
      <div class="settings-section">
        <h3 class="settings-section-title">Project Indicator</h3>
        <p class="settings-section-hint">How each project's color shows in the sidebar.</p>
        <div class="settings-option-row">
          ${[['dot', 'Dot'], ['bar', 'Vertical bar']].map(([mode, label]) => `
            <button class="settings-indicator-btn ${mode === projIndicator ? 'active' : ''}" data-indicator="${mode}">
              <div class="settings-indicator-preview">
                <span class="settings-indicator-sample settings-indicator-sample-${mode}"></span>
                <span class="settings-indicator-lines"><span></span><span></span></span>
              </div>
              <span>${label}</span>
            </button>
          `).join('')}
        </div>
      </div>

      <!-- Liquid Glass translucency -->
      <div class="settings-section">
        <h3 class="settings-section-title">Liquid Glass</h3>
        <p class="settings-section-hint">Only affects the Liquid Glass themes. Slide toward Max to make panels and cards more see-through — at Max only text and borders stay solid.</p>
        <div class="settings-slider-row">
          <span class="settings-slider-label">Frosted</span>
          <input type="range" class="settings-slider" id="settings-glass-strength"
                 min="0" max="1" step="0.05"
                 value="${typeof dataManager.settings.glassStrength === 'number' ? dataManager.settings.glassStrength : 0.5}">
          <span class="settings-slider-label">Max</span>
        </div>
      </div>

      <!-- Make Windows itself match the app theme -->
      <div class="settings-section">
        <h3 class="settings-section-title">Windows Theme</h3>
        <p class="settings-section-hint">Make Windows follow the app theme on this PC. <b>Accent</b> matches dark/light mode and the highlight color (selected items, links, toggles). <b>Tinted</b> goes further: Start, the taskbar and window title bars take on deep shades of the theme, while highlights use the theme accent. Windows can't recolor its surfaces any further without high contrast, which would flatten every app. <b>Off</b> restores your previous Windows colors. Updates whenever you change the app theme.</p>
        <div class="settings-option-row">
          ${[['off', 'Off'], ['accent', 'Accent'], ['tinted', 'Tinted']].map(([m, label]) => `
            <button class="settings-indicator-btn ${((dataManager.settings.osThemeMode || 'off') === m) ? 'active' : ''}" data-oswin="${m}">
              <span>${label}</span>
            </button>
          `).join('')}
        </div>
      </div>

      </section>
      <section class="settings-tab-panel" data-panel="general">
      <!-- General Settings -->
      <div class="settings-section">
        <h3 class="settings-section-title">General</h3>
        <div class="settings-list">
          <label class="settings-toggle-row">
            <span class="settings-toggle-label">Note wiggle</span>
            <span class="settings-toggle-desc">Shake/shiver notes that haven't been touched in a while</span>
            <input type="checkbox" class="settings-checkbox" id="settings-stale-anim" ${dataManager.settings.staleAnimations !== false ? 'checked' : ''}>
          </label>
          <label class="settings-toggle-row">
            <span class="settings-toggle-label">Askew notes</span>
            <span class="settings-toggle-desc">Tilt notes slightly for a sticky-note look (off = straight)</span>
            <input type="checkbox" class="settings-checkbox" id="settings-askew-notes" ${dataManager.settings.askewNotes !== false ? 'checked' : ''}>
          </label>
          <label class="settings-toggle-row">
            <span class="settings-toggle-label">Tertiary note sort</span>
            <span class="settings-toggle-desc">Tie-breaker after the Sort &amp; Color you pick in the notes bar (ignored when sorting by date)</span>
            <select class="settings-select" id="settings-tertiary-sort">
              <option value="alpha" ${(dataManager.settings.noteTertiarySort || 'alpha') === 'alpha' ? 'selected' : ''}>Alphabetical</option>
              <option value="newest" ${dataManager.settings.noteTertiarySort === 'newest' ? 'selected' : ''}>Newest first</option>
              <option value="oldest" ${dataManager.settings.noteTertiarySort === 'oldest' ? 'selected' : ''}>Oldest first</option>
            </select>
          </label>
          <label class="settings-toggle-row">
            <span class="settings-toggle-label">Show day completion dots</span>
            <span class="settings-toggle-desc">Green/yellow/red dots on sidebar days</span>
            <input type="checkbox" class="settings-checkbox" id="settings-day-dots" ${dataManager.settings.dayDots !== false ? 'checked' : ''}>
          </label>
          <label class="settings-toggle-row">
            <span class="settings-toggle-label">Compact sidebar</span>
            <span class="settings-toggle-desc">Reduce sidebar padding and font sizes</span>
            <input type="checkbox" class="settings-checkbox" id="settings-compact-sidebar" ${dataManager.settings.compactSidebar === true ? 'checked' : ''}>
          </label>
          <label class="settings-toggle-row">
            <span class="settings-toggle-label">Show project sidebar</span>
            <span class="settings-toggle-desc">Hide the left projects sidebar for more room. Per-window — in Split&nbsp;View each pane keeps its own setting, so you can show it in just one.</span>
            <input type="checkbox" class="settings-checkbox" id="settings-show-sidebar" ${(window.windowSplit && window.windowSplit.sidebarHidden()) ? '' : 'checked'}>
          </label>
          <label class="settings-toggle-row">
            <span class="settings-toggle-label">Check for updates on startup</span>
            <span class="settings-toggle-desc">Scan the app repository for new versions and prompt to update</span>
            <input type="checkbox" class="settings-checkbox" id="settings-auto-update" ${dataManager.settings.autoCheckUpdates !== false ? 'checked' : ''}>
          </label>
          <label class="settings-toggle-row">
            <span class="settings-toggle-label">3D Printer Support</span>
            <span class="settings-toggle-desc">Install the Printer &amp; Slicer utilities, OrcaSlicer proxy, and remote printer controls (also available in the Utility Store)</span>
            <input type="checkbox" class="settings-checkbox" id="settings-printer-enabled" ${dataManager.settings.printerEnabled === true ? 'checked' : ''}>
          </label>
          <label class="settings-toggle-row" id="settings-desktop-mode-row" style="display:none">
            <span class="settings-toggle-label">Desktop mode</span>
            <span class="settings-toggle-desc">Make the app your desktop: it fills your primary monitor behind all your other windows, and “Show desktop” (Win+D) brings it forward. Click into it as usual. Ctrl+Alt+D turns it off from anywhere. Windows only.</span>
            <input type="checkbox" class="settings-checkbox" id="settings-desktop-mode">
          </label>
          <label class="settings-toggle-row" id="settings-desktop-separate-row" style="display:none">
            <span class="settings-toggle-label">Keep a normal window too</span>
            <span class="settings-toggle-desc">Run the desktop in its own window so the app also stays open as a regular window at the same time. Closing the regular window just tucks it away while the desktop is on — open the app again to bring it back.</span>
            <input type="checkbox" class="settings-checkbox" id="settings-desktop-separate">
          </label>
          <label class="settings-toggle-row">
            <span class="settings-toggle-label">Interface</span>
            <span class="settings-toggle-desc">Classic tabs, or the organic Ecosystem tree as the whole app (the gear stays available to switch back)</span>
            <select class="settings-select" id="settings-ui-mode">
              <option value="tabbed" ${(dataManager.settings.uiMode || 'tabbed') === 'tabbed' ? 'selected' : ''}>Tabbed</option>
              <option value="organic" ${dataManager.settings.uiMode === 'organic' ? 'selected' : ''}>Organic (tree)</option>
            </select>
          </label>
          <label class="settings-toggle-row">
            <span class="settings-toggle-label">Tab bar position</span>
            <span class="settings-toggle-desc">Where the tab bar sits in the tabbed interface</span>
            <select class="settings-select" id="settings-tabbar-pos">
              ${['top', 'left', 'right', 'bottom'].map(v => `<option value="${v}" ${(dataManager.settings.tabBarPos || 'top') === v ? 'selected' : ''}>${v.charAt(0).toUpperCase() + v.slice(1)}</option>`).join('')}
            </select>
          </label>
          <label class="settings-toggle-row">
            <span class="settings-toggle-label">Chrome-style tabs</span>
            <span class="settings-toggle-desc">A browser-style tab bar with open/close/new-tab — right-click views to “open in new tab”</span>
            <input type="checkbox" class="settings-checkbox" id="settings-chrome-tabs" ${dataManager.settings.chromeTabs ? 'checked' : ''}>
          </label>
          <label class="settings-toggle-row">
            <span class="settings-toggle-label">Show completed tasks</span>
            <span class="settings-toggle-desc">Include done tasks in lists (also toggleable at the bottom of each list)</span>
            <input type="checkbox" class="settings-checkbox" id="settings-show-completed" ${dataManager.settings.showCompleted !== false ? 'checked' : ''}>
          </label>
          <label class="settings-toggle-row">
            <span class="settings-toggle-label">Ecosystem transitions</span>
            <span class="settings-toggle-desc">How fast the Ecosystem tree camera glides/zooms when you hover branches</span>
            <select class="settings-select" id="settings-eco-ease">
              ${['slow', 'normal', 'fast', 'instant'].map(v => `<option value="${v}" ${((dataManager.settings.ecosystem && dataManager.settings.ecosystem.easeSpeed) || 'normal') === v ? 'selected' : ''}>${v.charAt(0).toUpperCase() + v.slice(1)}</option>`).join('')}
            </select>
          </label>
        </div>
      </div>

      </section>
      <section class="settings-tab-panel" data-panel="integrations">
      <!-- Utilities -->
      <div class="settings-section">
        <h3 class="settings-section-title">Utilities</h3>
        <p class="settings-section-desc">DigiKey API credentials used by the KiCad Importer to pull component metadata. Pre-filled with the built-in defaults — override here to use your own.</p>
        <div class="settings-field">
          <label class="settings-field-label">DigiKey Client ID</label>
          <input type="text" class="settings-input" id="settings-digikey-id" placeholder="Client ID">
        </div>
        <div class="settings-field">
          <label class="settings-field-label">DigiKey Client Secret</label>
          <input type="password" class="settings-input" id="settings-digikey-secret" placeholder="Client Secret">
        </div>
        <button id="settings-digikey-save" class="settings-btn">Save DigiKey Credentials</button>
        <span id="settings-digikey-status" class="settings-inline-status"></span>
      </div>

      <!-- Claude connector (functions/mcp.js — remote MCP server; mirrored in pwa/app.js psetWidget) -->
      <div class="settings-section">
        <h3 class="settings-section-title">Claude connector</h3>
        <p class="settings-section-desc">Use the Claude app (desktop, web or phone) to see and change your board just by asking: "move my thermo lab to Thursday at 3", "what's due this week?", "mark the PCB order done". It runs on your Claude plan, not API credits. In claude.ai open <b>Settings → Connectors → Add custom connector</b>, name it <b>EngOrg</b>, and paste this link. Then turn EngOrg on in a chat's <b>+</b> menu, where its saved prompts (Plan my day, Week ahead, Reschedule) also live.</p>
        <button id="settings-mcp-link" class="settings-btn">Copy connector link</button>
        <span id="settings-mcp-status" class="settings-inline-status"></span>
        <p class="settings-section-desc" style="margin-top:8px">The link is private: anyone with it can read and change your notes and calendar.</p>
      </div>

      <!-- Raspberry Pi companion (desktop-only; ipc/pi-link.js) -->
      <div class="settings-section">
        <h3 class="settings-section-title">Raspberry Pi</h3>
        <p class="settings-section-desc">Link an always-on Raspberry Pi running EngOrg Pi and it takes the background work off this PC: it keeps the 3D printer found (no network scans here), logs every print even while this PC is off, and keeps your calendar feeds pre-fetched so syncs are instant. It updates itself to match this app. Set it up with <code>pi/install.sh</code> from the release's <b>EngOrg-Pi.tar.gz</b>.</p>
        <div id="settings-pi-body" class="settings-pi-body">Checking…</div>
      </div>

      </section>
      <section class="settings-tab-panel" data-panel="hotbar">
      <!-- Hotbar -->
      <div class="settings-section">
        <h3 class="settings-section-title">Hotbar</h3>
        <p class="settings-section-desc">Pick which tabs and engineering utilities live in the top bar, and drag to reorder them. Changes apply instantly.</p>
        <div class="hotbar-actions">
          <label class="hotbar-lock"><input type="checkbox" id="hotbar-lock"> Lock order</label>
          <button class="settings-btn settings-btn-sm" id="hotbar-reset">Reset to defaults</button>
        </div>
        <div class="hotbar-sublabel">In your top bar <span class="hotbar-hint">— drag&nbsp;to&nbsp;reorder</span></div>
        <div id="hotbar-active" class="hotbar-list"></div>
        <div class="hotbar-sublabel">Available <span class="hotbar-hint">— click to add</span></div>
        <div id="hotbar-available" class="hotbar-list hotbar-list-muted"></div>
      </div>

      </section>
      <section class="settings-tab-panel" data-panel="accounts">
      <!-- Linked Accounts (unified hub) -->
      <div class="settings-section">
        <h3 class="settings-section-title">Linked Accounts</h3>
        <p class="settings-section-desc">Connect the services this app works with. The <strong>list</strong> of linked accounts syncs across your devices — but for security each device authorizes its own credentials (encrypted locally with the OS keystore, never uploaded).</p>
        <div id="settings-accounts-body" class="settings-accounts-grid">Loading…</div>
      </div>

      </section>
      <section class="settings-tab-panel" data-panel="data">
      <!-- Data -->
      <div class="settings-section">
        <h3 class="settings-section-title">Data</h3>
        <div class="settings-data-row">
          <div class="settings-data-stat">
            <span class="settings-data-value">${dataManager.tasks.length}</span>
            <span class="settings-data-label">Notes</span>
          </div>
          <div class="settings-data-stat">
            <span class="settings-data-value">${dataManager.projects.length}</span>
            <span class="settings-data-label">Projects</span>
          </div>
          <div class="settings-data-stat">
            <span class="settings-data-value">${dataManager.purchases?.length || 0}</span>
            <span class="settings-data-label">Purchases</span>
          </div>
          <div class="settings-data-stat">
            <span class="settings-data-value">${dataManager.scheduleItems?.length || 0}</span>
            <span class="settings-data-label">Events</span>
          </div>
        </div>
      </div>

      </section>
      <section class="settings-tab-panel" data-panel="calendar">
      <!-- Apple Calendar Sync -->
      <div class="settings-section">
        <h3 class="settings-section-title">Apple Calendar Sync</h3>
        <p class="settings-toggle-desc" style="margin-bottom:12px">Scan the QR code with your iPhone camera to auto-subscribe. Your events, assignment due dates, and project work blocks sync every 30 minutes with 15-minute reminders — perfect for a lockscreen schedule.</p>
        <button id="settings-calendar-link" class="settings-btn" style="padding:8px 20px;border-radius:8px;border:none;background:var(--accent);color:#fff;cursor:pointer;font-size:14px;font-weight:600">Generate QR Code</button>
        <span id="settings-calendar-status" style="margin-left:12px;font-size:13px;color:var(--text-muted)"></span>
        <div id="settings-calendar-url" style="display:none;margin-top:16px;padding:16px;background:var(--bg-card);border:1px solid var(--border-color);border-radius:12px">
          <div style="display:flex;gap:20px;align-items:flex-start;flex-wrap:wrap">
            <div id="settings-calendar-qr" style="background:#fff;padding:12px;border-radius:8px;display:inline-block"></div>
            <div style="flex:1;min-width:200px">
              <p style="font-size:14px;font-weight:600;color:var(--text-primary);margin-bottom:8px">Scan with your iPhone camera</p>
              <p style="font-size:13px;color:var(--text-secondary);margin-bottom:12px">Point your camera at the QR code. Tap the notification that appears to subscribe to the calendar.</p>
              <p style="font-size:12px;color:var(--text-muted);margin-bottom:12px">Or copy the link and text it to yourself:</p>
              <div style="display:flex;gap:8px;align-items:center">
                <input id="settings-calendar-url-input" type="text" readonly style="flex:1;padding:8px 12px;border:1px solid var(--border-color);border-radius:6px;background:var(--bg-secondary);color:var(--text-primary);font-size:12px;font-family:monospace">
                <button id="settings-calendar-copy" class="settings-btn" style="padding:8px 16px;border-radius:6px;border:none;background:var(--accent);color:#fff;cursor:pointer;font-size:13px;white-space:nowrap">Copy</button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Lock Screen Wallpaper (daily schedule image) -->
      <div class="settings-section">
        <h3 class="settings-section-title">Lock Screen Wallpaper</h3>
        <p class="settings-toggle-desc" style="margin-bottom:12px">Turn your iPhone lock screen into a daily-updating picture of your schedule (events, assignment due times, and work blocks). Generate the link below, then set up the one-time Shortcuts automation.</p>
        <button id="settings-wallpaper-link" class="settings-btn" style="padding:8px 20px;border-radius:8px;border:none;background:var(--accent);color:#fff;cursor:pointer;font-size:14px;font-weight:600">Generate wallpaper link</button>
        <span id="settings-wallpaper-status" style="margin-left:12px;font-size:13px;color:var(--text-muted)"></span>
        <div id="settings-wallpaper-url" style="display:none;margin-top:16px;padding:16px;background:var(--bg-card);border:1px solid var(--border-color);border-radius:12px">
          <div style="display:flex;gap:20px;align-items:flex-start;flex-wrap:wrap">
            <div id="settings-wallpaper-qr" style="background:#fff;padding:12px;border-radius:8px;display:inline-block"></div>
            <div style="flex:1;min-width:220px">
              <p style="font-size:14px;font-weight:600;color:var(--text-primary);margin-bottom:8px">Scan to preview today's image</p>
              <p style="font-size:12px;color:var(--text-muted);margin-bottom:12px">Scan with your iPhone camera to see today's schedule image, or copy this link — you'll paste it into the Shortcut below:</p>
              <div style="display:flex;gap:8px;align-items:center">
                <input id="settings-wallpaper-url-input" type="text" readonly style="flex:1;padding:8px 12px;border:1px solid var(--border-color);border-radius:6px;background:var(--bg-secondary);color:var(--text-primary);font-size:12px;font-family:monospace">
                <button id="settings-wallpaper-copy" class="settings-btn" style="padding:8px 16px;border-radius:6px;border:none;background:var(--accent);color:#fff;cursor:pointer;font-size:13px;white-space:nowrap">Copy</button>
              </div>
              <details style="margin-top:14px">
                <summary style="cursor:pointer;font-size:13px;font-weight:700;color:var(--text-primary)">&#128241; iPhone setup (one time, ~2 min)</summary>
                <ol style="margin:10px 0 0 18px;padding:0;font-size:12px;color:var(--text-muted);line-height:1.8">
                  <li>Open <b>Shortcuts</b> &rarr; <b>Automation</b> tab &rarr; <b>+</b> &rarr; <b>Create Personal Automation</b>.</li>
                  <li>Pick a trigger that fires while the phone is <b>unlocked</b> &mdash; iOS usually won't apply a wallpaper from an automation that runs while it's locked (a manual run works, a locked Time-of-Day run silently doesn't). Best: <b>App &rarr; Is Opened</b> with a few apps you open often (Messages, Safari, your LMS app), plus <b>Alarm &rarr; Is Stopped</b>. Choose <b>Run Immediately</b>.</li>
                  <li>Add action <b>Get Contents of URL</b> &rarr; paste the link above.</li>
                  <li>Add action <b>Set Wallpaper</b> &rarr; tap the screen choice and select <b>both Lock Screen and Home Screen</b> (Lock Screen alone makes iOS regenerate a <b>blurred</b> home screen every run), tap the wallpaper choice and pick your <b>specific</b> lock screen (not &ldquo;Current&rdquo;, which can be a Focus-linked one), and turn <b>off &ldquo;Show Preview&rdquo;</b>.</li>
                  <li>Next &rarr; turn <b>off &ldquo;Ask Before Running&rdquo;</b> &rarr; Done.</li>
                </ol>
                <p style="margin:8px 0 0;font-size:11px;color:var(--text-muted)">Tip: the App-opened trigger runs every time you open those apps, so the wallpaper (and its progress bar) stays current all day without timed automations that fire while the phone is locked. If Set&nbsp;Wallpaper ever fails to apply (an iOS bug on some versions), add a 2-second Wait then a second Set&nbsp;Wallpaper action.</p>
              </details>
            </div>
          </div>
        </div>
      </div>

      <!-- Calendar Feeds (Brightspace / ICS) -->
      <div class="settings-section">
        <h3 class="settings-section-title">Calendar Feeds</h3>
        <p class="settings-toggle-desc" style="margin-bottom:12px">Subscribe to external calendars by iCal (ICS) URL. Meeting invites in your connected email accounts are scanned in automatically. Everything refreshes every 15 minutes.</p>
        <div class="settings-feed-guide" style="background:var(--bg-secondary);border:1px solid var(--border-light,var(--border-color));border-radius:12px;padding:14px 16px;margin-bottom:14px">
          <div style="font-size:13px;font-weight:800;color:var(--text-primary);margin-bottom:8px">&#127891; Get your Purdue Brightspace link</div>
          <ol style="margin:0 0 12px 18px;padding:0;font-size:12px;color:var(--text-muted);line-height:1.7">
            <li>Open your Brightspace <b>Calendar</b> (button below).</li>
            <li>Click <b>Subscribe</b> (bottom-left of the calendar).</li>
            <li>Copy the <b>iCal feed URL</b> it gives you.</li>
            <li>Paste it in the box below and click <b>Add</b>.</li>
          </ol>
          <button id="settings-brightspace-open" class="settings-btn" style="padding:7px 16px;border-radius:8px;border:none;background:var(--accent);color:#fff;cursor:pointer;font-size:13px;font-weight:600">Open Brightspace Calendar &#8599;</button>
        </div>
        <div id="settings-feeds-list" style="display:flex;flex-direction:column;gap:8px;margin-bottom:12px"></div>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <input id="settings-feed-name" type="text" placeholder="Name (e.g. Brightspace)" style="width:160px;padding:8px 12px;border:1px solid var(--border-color);border-radius:8px;background:var(--bg-input);color:var(--text-primary);font-size:13px;font-family:inherit">
          <input id="settings-feed-url" type="text" placeholder="https://purdue.brightspace.com/…/feed.ics?token=…" style="flex:1;min-width:240px;padding:8px 12px;border:1px solid var(--border-color);border-radius:8px;background:var(--bg-input);color:var(--text-primary);font-size:13px;font-family:inherit">
          <button id="settings-feed-add" class="settings-btn" style="padding:8px 18px;border-radius:8px;border:none;background:var(--accent);color:#fff;cursor:pointer;font-size:14px;font-weight:600">Add</button>
        </div>
        <span id="settings-feed-status" style="display:block;margin-top:10px;font-size:13px;color:var(--text-muted)"></span>
      </div>

      </section>
      <section class="settings-tab-panel" data-panel="mobile">
      <!-- Mobile Access -->
      <div class="settings-section">
        <h3 class="settings-section-title">Mobile Access</h3>
        <p class="settings-toggle-desc" style="margin-bottom:12px">Scan the QR code with your iPhone camera to open the task board in Safari. Then tap <strong>Share → Add to Home Screen</strong> to get a one-tap app icon for quick note creation.</p>
        <button id="settings-mobile-link" class="settings-btn" style="padding:8px 20px;border-radius:8px;border:none;background:var(--accent);color:#fff;cursor:pointer;font-size:14px;font-weight:600">Show QR Code</button>
        <span id="settings-mobile-status" style="margin-left:12px;font-size:13px;color:var(--text-muted)"></span>
        <div id="settings-mobile-url" style="display:none;margin-top:16px;padding:16px;background:var(--bg-card);border:1px solid var(--border-color);border-radius:12px">
          <div style="display:flex;gap:20px;align-items:flex-start;flex-wrap:wrap">
            <div id="settings-mobile-qr" style="background:#fff;padding:12px;border-radius:8px;display:inline-block"></div>
            <div style="flex:1;min-width:220px">
              <p style="font-size:14px;font-weight:600;color:var(--text-primary);margin-bottom:8px">Scan with your iPhone camera</p>
              <ol style="font-size:13px;color:var(--text-secondary);margin:0 0 12px 18px;padding:0;line-height:1.6">
                <li>Point your camera at the QR → tap the notification</li>
                <li>Sign in with your account</li>
                <li>Tap <strong>Share</strong> → <strong>Add to Home Screen</strong></li>
                <li>Tap the new icon → add notes from anywhere</li>
              </ol>
              <p style="font-size:12px;color:var(--text-muted);margin:12px 0 4px">Want Siri voice support? <a href="#" id="settings-mobile-siri-link" style="color:var(--accent);text-decoration:none">View setup guide →</a></p>
              <div style="display:flex;gap:8px;align-items:center;margin-top:10px">
                <input id="settings-mobile-url-input" type="text" readonly style="flex:1;padding:8px 12px;border:1px solid var(--border-color);border-radius:6px;background:var(--bg-secondary);color:var(--text-primary);font-size:12px;font-family:monospace">
                <button id="settings-mobile-copy" class="settings-btn" style="padding:8px 16px;border-radius:6px;border:none;background:var(--accent);color:#fff;cursor:pointer;font-size:13px;white-space:nowrap">Copy</button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Quick Note widget (Scriptable, iOS) -->
      <div class="settings-section">
        <h3 class="settings-section-title">iPhone widgets</h3>
        <p class="settings-toggle-desc" style="margin-bottom:12px">A sticky note on your iPhone home screen (free <strong>Scriptable</strong> app). Tapping it runs a <strong>New Note</strong> Apple Shortcut that asks for each part of the note in pop-ups, posts it, and returns to the home screen. There's also a <strong>Due Today</strong> wall: a corkboard of today's notes that switches to tomorrow's once today's are done. Set both up from the phone: web app → Settings → <strong>Widgets</strong>. You can also copy the Quick Note token and script here and send them to your phone.</p>
        <button id="settings-widget-token" class="settings-btn" style="padding:8px 20px;border-radius:8px;border:none;background:var(--accent);color:#fff;cursor:pointer;font-size:14px;font-weight:600">Copy widget token</button>
        <button id="settings-widget-script" class="settings-btn" style="padding:8px 20px;border-radius:8px;border:1px solid var(--border-color);background:var(--bg-card);color:var(--text-primary);cursor:pointer;font-size:14px;font-weight:600;margin-left:8px">Copy script</button>
        <span id="settings-widget-status" style="margin-left:12px;font-size:13px;color:var(--text-muted)"></span>
        <p style="font-size:12px;color:var(--text-muted);margin:10px 0 0">The token is private: anyone with it can add notes to your board.</p>
      </div>

      </section>
      <section class="settings-tab-panel" data-panel="about">
      <div class="settings-section">
        <h3 class="settings-section-title">Version</h3>
        <div id="settings-version-body" class="settings-version-body">Loading…</div>
        <p class="settings-toggle-desc" style="margin-top:10px">Food data: <a href="https://www.opennutrition.app" target="_blank" rel="noopener">OpenNutrition</a> (ODbL), USDA FoodData Central, <a href="https://world.openfoodfacts.org" target="_blank" rel="noopener">Open Food Facts</a> and NYC Health MenuStat.</p>
      </div>
      <!-- Publish a Release (owner-only; revealed by refreshReleasePanel) -->
      <div class="settings-section" id="settings-release-section" style="display:none">
        <h3 class="settings-section-title">Publish a Release</h3>
        <p class="settings-toggle-desc" style="margin-bottom:12px">Owner tools. Cut a new <b>versioned release</b> — bumps the version, pushes it to <code>main</code>, and tags <code>vX.Y.Z</code> so CI builds the installer + Android APK and (when configured) deploys the PWA. Same as running <code>release.js</code>. <span id="settings-release-who" style="color:var(--text-muted)"></span></p>
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <select id="settings-release-bump" style="padding:7px 10px;border-radius:8px;border:1px solid var(--border-color);background:var(--input-bg,transparent);color:var(--text-primary);font-size:14px">
            <option value="patch">Patch</option>
            <option value="minor">Minor</option>
            <option value="major">Major</option>
          </select>
          <span id="settings-release-target" style="font-size:13px;color:var(--text-muted)"></span>
        </div>
        <input id="settings-release-msg" type="text" placeholder="What changed in this release (optional notes)…" style="width:100%;max-width:520px;margin-top:10px;padding:8px 10px;border-radius:8px;border:1px solid var(--border-color);background:var(--input-bg,transparent);color:var(--text-primary);font-size:14px">
        <div style="margin-top:12px">
          <button id="settings-release-cut" class="settings-btn" style="padding:8px 20px;border-radius:8px;border:none;background:var(--accent);color:#fff;cursor:pointer;font-size:14px;font-weight:600">Cut release</button>
          <span id="settings-release-status" style="margin-left:12px;font-size:13px;color:var(--text-muted)"></span>
        </div>
        <pre id="settings-release-log" style="display:none;margin-top:12px;max-height:200px;overflow:auto;padding:10px;border-radius:8px;background:var(--input-bg,rgba(0,0,0,.15));border:1px solid var(--border-color);font-size:12px;white-space:pre-wrap;color:var(--text-muted)"></pre>
      </div>
      <div class="settings-section">
        <h3 class="settings-section-title">Tour &amp; Tips</h3>
        <p class="settings-toggle-desc" style="margin-bottom:12px">New here, or want a refresher? Replay the guided tour, or see the highlights from the latest update. The daily briefing pops once a day with your agenda and key stats (plus the week ahead on Monday and the week wrapped on Friday) — show it any time here.</p>
        <button id="settings-replay-tour" class="settings-btn" style="padding:8px 20px;border-radius:8px;border:none;background:var(--accent);color:#fff;cursor:pointer;font-size:14px;font-weight:600">Take the tour</button>
        <button id="settings-replay-whatsnew" class="settings-btn" style="margin-left:10px;padding:8px 20px;border-radius:8px;border:1px solid var(--border-color);background:transparent;color:var(--text-primary);cursor:pointer;font-size:14px;font-weight:600">What's new</button>
        <button id="settings-show-briefing" class="settings-btn" style="margin-left:10px;padding:8px 20px;border-radius:8px;border:1px solid var(--border-color);background:transparent;color:var(--text-primary);cursor:pointer;font-size:14px;font-weight:600">Daily briefing</button>
      </div>
      <!-- App Distribution (Build Installer) -->
      <div class="settings-section">
        <h3 class="settings-section-title">App Distribution</h3>
        <p class="settings-toggle-desc" style="margin-bottom:12px">Build a self-extracting installer (EngOrg-Setup.exe) that you can share with others.</p>
        <button id="settings-build-installer" class="settings-btn" style="padding:8px 20px;border-radius:8px;border:none;background:var(--accent);color:#fff;cursor:pointer;font-size:14px;font-weight:600">Build Installer</button>
        <span id="settings-installer-status" style="margin-left:12px;font-size:13px;color:var(--text-muted)"></span>
      </div>
      <div class="settings-section">
        <h3 class="settings-section-title">Request a Feature</h3>
        <p class="settings-toggle-desc" style="margin-bottom:12px">Have an idea? Send a feature request straight to the developer. It opens a GitHub issue on the project for tracking. <b>Sign in with GitHub</b> in your browser — no access token needed.</p>
        <button id="settings-feature-open" class="settings-btn" style="padding:8px 20px;border-radius:8px;border:none;background:var(--accent);color:#fff;cursor:pointer;font-size:14px;font-weight:600">Request a Feature…</button>
      </div>

      <div class="settings-section">
        <h3 class="settings-section-title">Contribute</h3>
        <p class="settings-toggle-desc" style="margin-bottom:12px">Improved the app? Submit your local changes as a Pull Request for the owner to review and merge. Just <b>sign in with GitHub</b> in your browser — no access token needed.</p>
        <button id="settings-contrib-open" class="settings-btn" style="padding:8px 20px;border-radius:8px;border:none;background:var(--accent);color:#fff;cursor:pointer;font-size:14px;font-weight:600">Submit Changes…</button>
        <a href="#" id="settings-contrib-repo" style="margin-left:12px;font-size:13px;color:var(--accent)">View repository</a>
      </div>
      </section>

      </div><!-- /settings-content -->
    </div>
  `;

  // Tabbed nav wiring
  (function bindSettingsTabs() {
    const items = container.querySelectorAll('.settings-nav-item');
    const panels = container.querySelectorAll('.settings-tab-panel');
    const show = (tab) => {
      if (![...panels].some(p => p.dataset.panel === tab)) tab = 'appearance';
      items.forEach(i => i.classList.toggle('active', i.dataset.tab === tab));
      panels.forEach(p => p.classList.toggle('active', p.dataset.panel === tab));
      _settingsTab = tab;
    };
    items.forEach(i => i.addEventListener('click', () => show(i.dataset.tab)));
    show(_settingsTab || 'appearance');
  })();

  // Theme click handlers
  container.querySelectorAll('.settings-theme-card').forEach(card => {
    card.addEventListener('click', () => {
      const themeId = card.dataset.theme;
      applyTheme(themeId, { fromUser: true });
      dataManager.updateSettings({ theme: themeId });
      window.dispatchEvent(new CustomEvent('theme-changed')); // re-render notes/sidebar with new colors
      renderSettings(); // re-render to update active state
    });
  });

  // Windows theme sync mode (device-local; Windows-only): off / accent / contrast.
  // Switching modes reverts Windows first, then applies the chosen mode.
  container.querySelectorAll('[data-oswin]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.oswin;
      container.querySelectorAll('[data-oswin]').forEach((b) => b.classList.toggle('active', b === btn));
      setWindowsThemeMode(mode);
    });
  });

  // Linked Accounts hub (Cloud / GitHub / Email)
  refreshLinkedAccounts();

  // Raspberry Pi companion link
  refreshPiLink();

  // Replay the guided tour / What's New (onboarding.js closes Settings first)
  container.querySelector('#settings-replay-tour')?.addEventListener('click', () => window.onboarding?.replayFirstRun());
  container.querySelector('#settings-replay-whatsnew')?.addEventListener('click', () => window.onboarding?.replayWhatsNew());
  container.querySelector('#settings-show-briefing')?.addEventListener('click', () => { window.closeSettings?.(); window.briefings?.preview(); });

  // Version (local + GitHub-synced)
  refreshVersionInfo();
  // Publish a Release (owner-only; reveals itself when the linked GitHub account owns the repo)
  refreshReleasePanel();

  // ── Calendar feeds (Brightspace / ICS) ──
  (function bindCalendarFeeds() {
    const listEl = container.querySelector('#settings-feeds-list');
    const nameEl = container.querySelector('#settings-feed-name');
    const urlEl = container.querySelector('#settings-feed-url');
    const addBtn = container.querySelector('#settings-feed-add');
    const statusEl = container.querySelector('#settings-feed-status');
    const openBtn = container.querySelector('#settings-brightspace-open');
    if (openBtn) openBtn.addEventListener('click', () => window.api.openExternal('https://purdue.brightspace.com/d2l/le/calendar/6606'));
    if (!listEl || !urlEl || !addBtn) return;

    function renderList() {
      const feeds = dataManager.settings.calendarFeeds || [];
      if (!feeds.length) { listEl.innerHTML = '<span style="font-size:13px;color:var(--text-muted)">No calendar feeds yet.</span>'; return; }
      listEl.innerHTML = feeds.map(f => `
        <div style="display:flex;align-items:center;gap:10px;padding:8px 12px;background:var(--bg-card);border:1px solid var(--border-color);border-radius:8px">
          <span style="font-weight:600;color:var(--text-primary);font-size:13px">${escapeHtml(f.name || 'Feed')}</span>
          <span style="flex:1;color:var(--text-muted);font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(f.url)}</span>
          <button data-feed-id="${f.id}" class="feed-remove-btn" title="Remove" style="background:none;border:none;color:var(--text-faint);cursor:pointer;font-size:16px;line-height:1">&times;</button>
        </div>`).join('');
      listEl.querySelectorAll('.feed-remove-btn').forEach(b => b.addEventListener('click', async () => {
        const feeds2 = (dataManager.settings.calendarFeeds || []).filter(x => x.id !== b.dataset.feedId);
        await dataManager.updateSettings({ calendarFeeds: feeds2 });
        renderList();
      }));
    }
    renderList();

    addBtn.addEventListener('click', async () => {
      const url = urlEl.value.trim();
      const name = (nameEl.value || '').trim() || (/brightspace/i.test(url) ? 'Brightspace' : 'Calendar');
      if (!url) { statusEl.textContent = 'Enter a feed URL.'; return; }
      const source = /brightspace/i.test(url) ? 'brightspace' : 'feed';
      addBtn.disabled = true; statusEl.textContent = 'Checking feed…';
      try {
        const events = await window.api.calendar.fetchFeed(url, source); // validate before saving
        const feeds = dataManager.settings.calendarFeeds || [];
        feeds.push({ id: 'feed_' + Date.now(), name, url, source });
        await dataManager.updateSettings({ calendarFeeds: feeds });
        urlEl.value = ''; nameEl.value = '';
        renderList();
        statusEl.textContent = `Added — found ${events.length} event(s). Syncing…`;
        if (window.syncCalendars) { try { await window.syncCalendars(); } catch {} }
        statusEl.textContent = `Synced ${events.length} event(s) from ${name}.`;
      } catch (e) {
        statusEl.textContent = 'Could not read that feed: ' + e.message;
      } finally {
        addBtn.disabled = false;
      }
    });
  })();

  // Note size handlers
  container.querySelectorAll('.settings-size-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const size = btn.dataset.size;
      document.body.dataset.noteSize = size;
      dataManager.updateSettings({ noteSize: size });
      renderSettings();
    });
  });

  container.querySelectorAll('.settings-indicator-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.indicator;
      document.body.dataset.projectIndicator = mode;
      dataManager.updateSettings({ projectIndicator: mode });
      window.dispatchEvent(new CustomEvent('projects-changed')); // rebuild sidebar
      renderSettings();
    });
  });

  // Liquid Glass translucency slider — live preview while dragging, persist on release.
  const glassSlider = document.getElementById('settings-glass-strength');
  if (glassSlider) {
    glassSlider.addEventListener('input', (e) => applyGlassStrength(parseFloat(e.target.value)));
    glassSlider.addEventListener('change', (e) => {
      dataManager.updateSettings({ glassStrength: parseFloat(e.target.value) });
    });
  }

  // Toggle handlers
  document.getElementById('settings-stale-anim').addEventListener('change', (e) => {
    dataManager.updateSettings({ staleAnimations: e.target.checked });
    document.body.classList.toggle('no-stale-anim', !e.target.checked);
  });
  const ecoEaseSel = document.getElementById('settings-eco-ease');
  if (ecoEaseSel) ecoEaseSel.addEventListener('change', (e) => {
    const tree = dataManager.getEcosystem();
    tree.easeSpeed = e.target.value;
    dataManager.saveEcosystem(tree);
  });
  const uiModeSel = document.getElementById('settings-ui-mode');
  if (uiModeSel) uiModeSel.addEventListener('change', (e) => { if (window.applyUiMode) window.applyUiMode(e.target.value); });
  // Desktop mode — main owns the on/off state (appdata/desktop_mode.json, device-local), so
  // this only asks main and mirrors what it reports. Hidden where unsupported (non-Windows).
  const desktopRow = document.getElementById('settings-desktop-mode-row');
  const desktopCb = document.getElementById('settings-desktop-mode');
  const separateRow = document.getElementById('settings-desktop-separate-row');
  const separateCb = document.getElementById('settings-desktop-separate');
  if (desktopRow && desktopCb && window.api?.desktop?.status) {
    window.api.desktop.status().then((s) => {
      if (!s || !s.supported) return;
      desktopRow.style.display = '';
      desktopCb.checked = !!s.active;
      if (separateRow && separateCb) { separateRow.style.display = ''; separateCb.checked = !!s.separate; }
    }).catch(() => {});
    separateCb?.addEventListener('change', async (e) => {
      let res;
      try { res = await window.api.desktop.setSeparate(e.target.checked); }
      catch (err) { res = { ok: false, error: err.message }; }
      if (res) { separateCb.checked = !!res.separate; desktopCb.checked = !!res.active; }
      if (res && res.ok === false) {
        window._showConfirm?.({ title: 'Desktop mode', message: 'Couldn’t switch desktop mode: ' + (res.error || 'unknown error'), confirmText: 'OK' });
      }
    });
    desktopCb.addEventListener('change', async (e) => {
      let res;
      try { res = await window.api.desktop.setEnabled(e.target.checked); }
      catch (err) { res = { ok: false, error: err.message }; }
      desktopCb.checked = !!(res && res.active);
      if (res && res.ok === false) {
        window._showConfirm?.({ title: 'Desktop mode', message: 'Couldn’t switch desktop mode: ' + (res.error || 'unknown error'), confirmText: 'OK' });
      }
    });
  }
  const tabPosSel = document.getElementById('settings-tabbar-pos');
  if (tabPosSel) tabPosSel.addEventListener('change', (e) => { if (window.applyTabBarPos) window.applyTabBarPos(e.target.value); });
  const showCompletedCb = document.getElementById('settings-show-completed');
  if (showCompletedCb) showCompletedCb.addEventListener('change', (e) => { dataManager.updateSettings({ showCompleted: e.target.checked }); });
  const chromeTabsCb = document.getElementById('settings-chrome-tabs');
  if (chromeTabsCb) chromeTabsCb.addEventListener('change', (e) => { if (window.applyChromeTabs) window.applyChromeTabs(e.target.checked); });
  document.getElementById('settings-askew-notes').addEventListener('change', (e) => {
    dataManager.updateSettings({ askewNotes: e.target.checked });
    window.dispatchEvent(new CustomEvent('tasks-changed')); // re-render notes straight/tilted
  });
  document.getElementById('settings-tertiary-sort').addEventListener('change', (e) => {
    const mode = e.target.value;
    dataManager.updateSettings({ noteTertiarySort: mode });
    if (typeof viewRenderer !== 'undefined') viewRenderer.tertiarySort = mode;
    if (typeof notesBoard !== 'undefined') notesBoard.tertiarySort = mode;
    window.dispatchEvent(new CustomEvent('tasks-changed'));
  });
  document.getElementById('settings-day-dots').addEventListener('change', (e) => {
    dataManager.updateSettings({ dayDots: e.target.checked });
  });
  document.getElementById('settings-compact-sidebar').addEventListener('change', (e) => {
    dataManager.updateSettings({ compactSidebar: e.target.checked });
    document.body.classList.toggle('compact-sidebar', e.target.checked);
  });
  const showSidebarCb = document.getElementById('settings-show-sidebar');
  if (showSidebarCb) showSidebarCb.addEventListener('change', (e) => {
    // Per-window / per-pane (local, not synced) — handled by window-split.js.
    if (window.windowSplit) window.windowSplit.setSidebarHidden(!e.target.checked);
  });
  document.getElementById('settings-auto-update').addEventListener('change', (e) => {
    dataManager.updateSettings({ autoCheckUpdates: e.target.checked });
  });
  document.getElementById('settings-printer-enabled').addEventListener('change', async (e) => {
    const enabled = e.target.checked;
    // Install/uninstall the Printer & Slicer utilities alongside the backend toggle
    let installed = Array.isArray(dataManager.settings.installedUtilities)
      ? [...dataManager.settings.installedUtilities] : [];
    if (enabled) {
      for (const id of ['printer', 'slicer']) if (!installed.includes(id)) installed.push(id);
    } else {
      installed = installed.filter(id => id !== 'printer' && id !== 'slicer');
    }
    await dataManager.updateSettings({ printerEnabled: enabled, installedUtilities: installed });
    // Start/stop backend Fluidd server
    if (window.api?.printer?.setEnabled) {
      await window.api.printer.setEnabled(enabled);
    }
    // Start/stop the always-on camera bridge that streams to the PWA
    if (typeof printerController !== 'undefined') {
      if (enabled) printerController.startBackground();
      else printerController.stopBackground();
    }
  });

  // DigiKey credentials — pre-fill with the built-in defaults if unset
  (async () => {
    const idEl = document.getElementById('settings-digikey-id');
    const secretEl = document.getElementById('settings-digikey-secret');
    if (!idEl || !secretEl) return;
    let id = dataManager.settings.digikeyClientId;
    let secret = dataManager.settings.digikeyClientSecret;
    if ((!id || !secret) && window.api?.kicad?.getDigikeyDefaults) {
      const d = await window.api.kicad.getDigikeyDefaults();
      id = id || d.clientId;
      secret = secret || d.clientSecret;
    }
    idEl.value = id || '';
    secretEl.value = secret || '';
  })();
  const dkSave = document.getElementById('settings-digikey-save');
  if (dkSave) dkSave.addEventListener('click', async () => {
    const id = document.getElementById('settings-digikey-id').value.trim();
    const secret = document.getElementById('settings-digikey-secret').value.trim();
    await dataManager.updateSettings({ digikeyClientId: id, digikeyClientSecret: secret });
    const status = document.getElementById('settings-digikey-status');
    if (status) { status.textContent = 'Saved'; setTimeout(() => { status.textContent = ''; }, 2000); }
  });
  // Apple Calendar link handler
  document.getElementById('settings-calendar-link').addEventListener('click', async () => {
    const btn = document.getElementById('settings-calendar-link');
    const status = document.getElementById('settings-calendar-status');
    const urlBox = document.getElementById('settings-calendar-url');

    if (typeof firebase === 'undefined' || !firebase.auth().currentUser) {
      status.textContent = 'Sign in first to generate a calendar link';
      status.style.color = 'var(--danger)';
      return;
    }

    btn.disabled = true;
    btn.textContent = 'Generating...';
    status.textContent = '';

    try {
      const idToken = await firebase.auth().currentUser.getIdToken();
      const resp = await fetch('https://generatecalendartoken-sf7sdunyuq-uc.a.run.app', {
        headers: { 'Authorization': `Bearer ${idToken}` }
      });
      if (!resp.ok) throw new Error('Failed to generate token');
      const { token } = await resp.json();
      // webcal:// triggers iOS calendar subscription prompt automatically
      const webcalUrl = `webcal://calendarfeed-sf7sdunyuq-uc.a.run.app?token=${token}`;

      document.getElementById('settings-calendar-url-input').value = webcalUrl;
      urlBox.style.display = 'block';

      // Generate QR code
      const qrContainer = document.getElementById('settings-calendar-qr');
      qrContainer.innerHTML = '';
      new QRCode(qrContainer, {
        text: webcalUrl,
        width: 180,
        height: 180,
        colorDark: '#000000',
        colorLight: '#ffffff',
        correctLevel: QRCode.CorrectLevel.M
      });

      status.textContent = '';
      btn.textContent = 'Regenerate QR Code';
    } catch (err) {
      status.textContent = `Error: ${err.message}`;
      status.style.color = 'var(--danger)';
      btn.textContent = 'Generate QR Code';
    }
    btn.disabled = false;
  });

  // Copy calendar URL
  document.getElementById('settings-calendar-copy').addEventListener('click', () => {
    const input = document.getElementById('settings-calendar-url-input');
    navigator.clipboard.writeText(input.value);
    const copyBtn = document.getElementById('settings-calendar-copy');
    copyBtn.textContent = 'Copied!';
    setTimeout(() => { copyBtn.textContent = 'Copy'; }, 2000);
  });

  // Lock-screen wallpaper link — same token as the calendar, but points at the
  // scheduleImage function (a daily PNG of the schedule) for the iOS Set-Wallpaper Shortcut.
  const wpLinkBtn = document.getElementById('settings-wallpaper-link');
  if (wpLinkBtn) wpLinkBtn.addEventListener('click', async () => {
    const status = document.getElementById('settings-wallpaper-status');
    const urlBox = document.getElementById('settings-wallpaper-url');
    if (typeof firebase === 'undefined' || !firebase.auth().currentUser) {
      status.textContent = 'Sign in first to generate a wallpaper link';
      status.style.color = 'var(--danger)';
      return;
    }
    wpLinkBtn.disabled = true;
    wpLinkBtn.textContent = 'Generating...';
    status.textContent = '';
    try {
      const idToken = await firebase.auth().currentUser.getIdToken();
      const resp = await fetch('https://generatecalendartoken-sf7sdunyuq-uc.a.run.app', {
        headers: { 'Authorization': `Bearer ${idToken}` }
      });
      if (!resp.ok) throw new Error('Failed to generate token');
      const { token } = await resp.json();
      const wpUrl = `https://us-central1-assistant-taskboard.cloudfunctions.net/scheduleImage?token=${token}`;
      document.getElementById('settings-wallpaper-url-input').value = wpUrl;
      urlBox.style.display = 'block';
      const qr = document.getElementById('settings-wallpaper-qr');
      qr.innerHTML = '';
      new QRCode(qr, { text: wpUrl, width: 180, height: 180, colorDark: '#000000', colorLight: '#ffffff', correctLevel: QRCode.CorrectLevel.M });
      wpLinkBtn.textContent = 'Regenerate wallpaper link';
    } catch (err) {
      status.textContent = `Error: ${err.message}`;
      status.style.color = 'var(--danger)';
      wpLinkBtn.textContent = 'Generate wallpaper link';
    }
    wpLinkBtn.disabled = false;
  });

  const wpCopyBtn = document.getElementById('settings-wallpaper-copy');
  if (wpCopyBtn) wpCopyBtn.addEventListener('click', () => {
    navigator.clipboard.writeText(document.getElementById('settings-wallpaper-url-input').value);
    wpCopyBtn.textContent = 'Copied!';
    setTimeout(() => { wpCopyBtn.textContent = 'Copy'; }, 2000);
  });

  // Mobile Access QR handler — points to the PWA for home-screen install
  document.getElementById('settings-mobile-link').addEventListener('click', () => {
    const urlBox = document.getElementById('settings-mobile-url');
    const pwaUrl = 'https://assistant-taskboard.firebaseapp.com';

    document.getElementById('settings-mobile-url-input').value = pwaUrl;
    urlBox.style.display = 'block';

    const qrContainer = document.getElementById('settings-mobile-qr');
    qrContainer.innerHTML = '';
    new QRCode(qrContainer, {
      text: pwaUrl,
      width: 180,
      height: 180,
      colorDark: '#000000',
      colorLight: '#ffffff',
      correctLevel: QRCode.CorrectLevel.M
    });

    document.getElementById('settings-mobile-link').textContent = 'Hide QR';
  });

  // Copy mobile URL
  document.getElementById('settings-mobile-copy').addEventListener('click', () => {
    const input = document.getElementById('settings-mobile-url-input');
    navigator.clipboard.writeText(input.value);
    const copyBtn = document.getElementById('settings-mobile-copy');
    copyBtn.textContent = 'Copied!';
    setTimeout(() => { copyBtn.textContent = 'Copy'; }, 2000);
  });

  // Open Siri voice setup guide in the default browser
  document.getElementById('settings-mobile-siri-link').addEventListener('click', async (e) => {
    e.preventDefault();
    const status = document.getElementById('settings-mobile-status');
    if (typeof firebase === 'undefined' || !firebase.auth().currentUser) {
      status.textContent = 'Sign in first to get your API token';
      status.style.color = 'var(--danger)';
      return;
    }
    try {
      const idToken = await firebase.auth().currentUser.getIdToken();
      const resp = await fetch('https://assistant-taskboard.firebaseapp.com/api/generateApiToken', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${idToken}` }
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const { token } = await resp.json();
      if (!token) throw new Error('No token returned');
      const guideUrl = `https://assistant-taskboard.firebaseapp.com/shortcuts-setup?token=${token}`;
      if (window.api && window.api.openExternal) {
        window.api.openExternal(guideUrl);
      } else {
        window.open(guideUrl, '_blank');
      }
      status.textContent = '';
    } catch (err) {
      status.textContent = `Error: ${err.message}`;
      status.style.color = 'var(--danger)';
    }
  });

  // Quick Note widget — copy the long-lived API token the Scriptable widget authenticates with
  document.getElementById('settings-widget-token').addEventListener('click', async () => {
    const btn = document.getElementById('settings-widget-token');
    const status = document.getElementById('settings-widget-status');
    if (typeof firebase === 'undefined' || !firebase.auth().currentUser) {
      status.textContent = 'Sign in first to get your API token';
      status.style.color = 'var(--danger)';
      return;
    }
    btn.disabled = true;
    try {
      const idToken = await firebase.auth().currentUser.getIdToken();
      const resp = await fetch('https://assistant-taskboard.firebaseapp.com/api/generateApiToken', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${idToken}` }
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const { token } = await resp.json();
      if (!token) throw new Error('No token returned');
      await navigator.clipboard.writeText(token);
      status.textContent = 'Copied! Send it to your phone and paste it into the widget.';
      status.style.color = 'var(--success, #22C55E)';
    } catch (err) {
      status.textContent = `Error: ${err.message}`;
      status.style.color = 'var(--danger)';
    }
    btn.disabled = false;
  });

  // Claude connector — copy the remote MCP server URL (functions/mcp.js) carrying the API token
  document.getElementById('settings-mcp-link').addEventListener('click', async () => {
    const btn = document.getElementById('settings-mcp-link');
    const status = document.getElementById('settings-mcp-status');
    if (typeof firebase === 'undefined' || !firebase.auth().currentUser) {
      status.textContent = 'Sign in to cloud sync first';
      status.style.color = 'var(--danger)';
      return;
    }
    btn.disabled = true;
    try {
      const idToken = await firebase.auth().currentUser.getIdToken();
      const resp = await fetch('https://assistant-taskboard.firebaseapp.com/api/generateApiToken', {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${idToken}` }
      });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const { token } = await resp.json();
      if (!token) throw new Error('No token returned');
      await navigator.clipboard.writeText(`https://us-central1-assistant-taskboard.cloudfunctions.net/mcp?token=${token}`);
      status.textContent = 'Copied! Paste it into claude.ai → Settings → Connectors.';
      status.style.color = 'var(--success, #22C55E)';
    } catch (err) {
      status.textContent = `Error: ${err.message}`;
      status.style.color = 'var(--danger)';
    }
    btn.disabled = false;
  });

  // Quick Note widget — copy the Scriptable script (hosted with the PWA at /scriptable/quick-note.js)
  document.getElementById('settings-widget-script').addEventListener('click', async () => {
    const btn = document.getElementById('settings-widget-script');
    const status = document.getElementById('settings-widget-status');
    btn.disabled = true;
    try {
      const resp = await fetch('https://assistant-taskboard.web.app/scriptable/quick-note.js', { cache: 'no-cache' });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const src = await resp.text();
      // The hosting catch-all rewrite answers a missing file with index.html — don't copy that.
      if (!src.includes('icon-glyph')) throw new Error('script not deployed yet');
      await navigator.clipboard.writeText(src);
      status.textContent = 'Script copied. Paste it into a new Scriptable script on your phone.';
      status.style.color = 'var(--success, #22C55E)';
    } catch (err) {
      status.textContent = `Error: ${err.message}`;
      status.style.color = 'var(--danger)';
    }
    btn.disabled = false;
  });

  document.getElementById('settings-build-installer').addEventListener('click', async () => {
    const btn = document.getElementById('settings-build-installer');
    const status = document.getElementById('settings-installer-status');
    btn.disabled = true;
    btn.textContent = 'Building...';
    status.textContent = 'This may take a few minutes...';
    status.style.color = 'var(--text-muted)';
    try {
      const result = await window.api.installer.build();
      if (result.success) {
        status.textContent = `Created: ${result.path}`;
        status.style.color = 'var(--success)';
      } else {
        status.textContent = `Error: ${result.error}`;
        status.style.color = 'var(--danger)';
      }
    } catch (err) {
      status.textContent = `Error: ${err.message}`;
      status.style.color = 'var(--danger)';
    }
    btn.disabled = false;
    btn.textContent = 'Build Installer';
  });

  // ── Contribute (submit local changes as a GitHub PR) ──
  bindContribute();
  bindHotbarEditor();
}

// Hotbar editor — an ordered, drag-reorderable list of the tabs + utilities in the
// top bar, with show/hide and promote/demote, plus lock + reset. Mirrors exactly
// what the bar renders (hiddenTabs / hotbarUtilities / tabOrder / tabsLocked).
const HOTBAR_MAIN_TABS = [
  { view: 'notes', label: 'Notes', icon: '📌' }, { view: 'projects', label: 'Projects', icon: '📁' },
  { view: 'ecosystem', label: 'Ecosystem', icon: '🌳' },
  { view: 'calendar', label: 'Calendar', icon: '📅' }, { view: 'email', label: 'Email', icon: '✉️' },
  { view: 'timeline', label: 'Timeline', icon: '📈' }, { view: 'timers', label: 'Timers', icon: '⏱' },
  { view: 'board', label: 'Board', icon: '📋' }, { view: 'purchasing', label: 'Purchases', icon: '📦' },
  { view: 'food', label: 'Food', icon: '🍎' },
  { view: 'stats', label: 'Stats', icon: '📊' }, { view: 'files', label: 'Files', icon: '📁' },
  { view: 'engineering', label: 'Utilities', icon: '🔧' },
];

function bindHotbarEditor() {
  const activeEl = document.getElementById('hotbar-active');
  const availEl = document.getElementById('hotbar-available');
  const lockCb = document.getElementById('hotbar-lock');
  const resetBtn = document.getElementById('hotbar-reset');
  if (!activeEl || !availEl) return;
  const esc = (s) => { const d = document.createElement('div'); d.textContent = s == null ? '' : s; return d.innerHTML; };
  const S = () => dataManager.settings;
  const utilMetas = () => (typeof engineeringUtilities !== 'undefined' && engineeringUtilities.listInstalled) ? engineeringUtilities.listInstalled() : [];
  const apply = () => { if (window.applyHotbar) window.applyHotbar(); };
  let drag = null; // currently-dragged row (shared by row + container handlers)

  // Items currently in the bar (visible tabs + promoted utilities), ordered by tabOrder.
  function inBar() {
    const hidden = S().hiddenTabs || [], promoted = S().hotbarUtilities || [], metas = utilMetas();
    const items = [];
    HOTBAR_MAIN_TABS.forEach(t => { if (!hidden.includes(t.view)) items.push({ kind: 'tab', id: t.view, key: t.view, name: t.label, icon: t.icon }); });
    promoted.forEach(id => { const m = metas.find(x => x.id === id) || { id, name: id }; items.push({ kind: 'util', id, key: 'util:' + id, name: m.name, icon: m.icon || '🧩' }); });
    const order = S().tabOrder || [];
    items.sort((a, b) => { const ia = order.indexOf(a.key), ib = order.indexOf(b.key); return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib); });
    return items;
  }
  function available() {
    const hidden = S().hiddenTabs || [], promoted = S().hotbarUtilities || [];
    const items = [];
    HOTBAR_MAIN_TABS.forEach(t => { if (hidden.includes(t.view)) items.push({ kind: 'tab', id: t.view, name: t.label, icon: t.icon }); });
    utilMetas().forEach(m => { if (!promoted.includes(m.id)) items.push({ kind: 'util', id: m.id, name: m.name, icon: m.icon || '🧩' }); });
    return items;
  }

  function render() {
    const locked = !!S().tabsLocked;
    if (lockCb) lockCb.checked = locked;
    const items = inBar();
    activeEl.classList.toggle('locked', locked);
    activeEl.innerHTML = items.map(it => `
      <div class="hotbar-item" draggable="${locked ? 'false' : 'true'}" data-key="${esc(it.key)}" data-kind="${it.kind}" data-id="${esc(it.id)}">
        <span class="hotbar-grip" title="Drag to reorder">⋮⋮</span>
        <span class="hotbar-item-ico">${it.icon || ''}</span>
        <span class="hotbar-item-name">${esc(it.name)}</span>
        <span class="hotbar-item-tag">${it.kind === 'util' ? 'utility' : 'tab'}</span>
        <button class="hotbar-item-remove" title="${it.kind === 'util' ? 'Remove from bar' : 'Hide tab'}" data-remove>✕</button>
      </div>`).join('') || '<div class="hotbar-empty">Nothing in the bar.</div>';

    const avail = available();
    availEl.innerHTML = avail.length ? avail.map(it => `
      <div class="hotbar-item hotbar-item-avail" data-kind="${it.kind}" data-id="${esc(it.id)}">
        <span class="hotbar-item-ico">${it.icon || ''}</span>
        <span class="hotbar-item-name">${esc(it.name)}</span>
        <span class="hotbar-item-tag">${it.kind === 'util' ? 'utility' : 'tab'}</span>
        <button class="hotbar-item-add" title="Add to bar" data-add>＋ Add</button>
      </div>`).join('') : '<div class="hotbar-empty">Everything is in the bar.</div>';

    bind();
  }

  function bind() {
    // Remove (hide tab / demote utility)
    activeEl.querySelectorAll('[data-remove]').forEach(btn => btn.addEventListener('click', (e) => {
      const el = e.target.closest('.hotbar-item');
      if (el.dataset.kind === 'tab') {
        const h = (S().hiddenTabs || []).slice(); if (!h.includes(el.dataset.id)) h.push(el.dataset.id);
        dataManager.updateSettings({ hiddenTabs: h });
      } else {
        const p = (S().hotbarUtilities || []).filter(x => x !== el.dataset.id);
        dataManager.updateSettings({ hotbarUtilities: p });
      }
      apply(); render();
    }));
    // Add (show tab / promote utility)
    availEl.querySelectorAll('[data-add]').forEach(btn => btn.addEventListener('click', (e) => {
      const el = e.target.closest('.hotbar-item');
      if (el.dataset.kind === 'tab') {
        const h = (S().hiddenTabs || []).filter(x => x !== el.dataset.id);
        dataManager.updateSettings({ hiddenTabs: h });
      } else {
        const p = (S().hotbarUtilities || []).slice(); if (!p.includes(el.dataset.id)) p.push(el.dataset.id);
        dataManager.updateSettings({ hotbarUtilities: p });
      }
      apply(); render();
    }));
    // Drag-reorder the active list (row handlers; the container drop is bound once below).
    activeEl.querySelectorAll('.hotbar-item').forEach(row => {
      row.addEventListener('dragstart', () => { if (S().tabsLocked) return; drag = row; row.classList.add('dragging'); });
      row.addEventListener('dragend', () => { row.classList.remove('dragging'); drag = null; });
      row.addEventListener('dragover', (e) => {
        if (!drag || drag === row || S().tabsLocked) return;
        e.preventDefault();
        const r = row.getBoundingClientRect();
        if (e.clientY > r.top + r.height / 2) row.after(drag); else row.before(drag);
      });
    });
  }

  if (lockCb) lockCb.addEventListener('change', () => { dataManager.updateSettings({ tabsLocked: lockCb.checked }); apply(); render(); });
  if (resetBtn) resetBtn.addEventListener('click', async () => {
    await dataManager.updateSettings({ hiddenTabs: [], hotbarUtilities: [], tabOrder: [], tabsLocked: false });
    apply(); render();
  });

  // Container-level drag plumbing (bound once; rows are re-created on each render).
  activeEl.addEventListener('dragover', (e) => { if (drag && !S().tabsLocked) e.preventDefault(); });
  activeEl.addEventListener('drop', (e) => {
    e.preventDefault();
    if (!drag) return;
    const keys = [...activeEl.querySelectorAll('.hotbar-item')].map(r => r.dataset.key);
    dataManager.updateSettings({ tabOrder: keys });
    apply();
  });

  render();
}

function bindContribute() {
  const openBtn = document.getElementById('settings-contrib-open');
  const repoLink = document.getElementById('settings-contrib-repo');
  const featureBtn = document.getElementById('settings-feature-open');
  if (repoLink) repoLink.addEventListener('click', (e) => { e.preventDefault(); window.api.openExternal('https://github.com/carsonbellak/engorg-taskboard'); });
  if (featureBtn) featureBtn.addEventListener('click', openFeatureModal);
  if (openBtn) openBtn.addEventListener('click', openContributeModal);
}

// Reusable GitHub Device-Flow sign-in widget. Renders the current sign-in state
// into `authEl` and calls onChange(signedIn) whenever it changes. Returns { stop }
// to cancel any pending poll when the host modal closes.
function githubAuthWidget(authEl, esc, onChange) {
  let pollTimer = null;
  const stop = () => { if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; } };
  function signedIn(login) {
    stop(); onChange(true);
    authEl.innerHTML = `<span style="color:var(--success)">✓ Signed in${login ? ' as <b>@' + esc(login) + '</b>' : ''}</span> · <a href="#" data-act="signout" style="color:var(--accent)">Sign out</a>`;
    authEl.querySelector('[data-act="signout"]').addEventListener('click', async (e) => { e.preventDefault(); await window.api.contribute.signOut(); signedOut(); });
  }
  function signedOut(msg) {
    onChange(false);
    authEl.innerHTML = `${msg ? `<div style="color:var(--danger);margin-bottom:6px">${esc(msg)}</div>` : ''}<button data-act="signin" class="kicad-btn kicad-btn-start">Sign in with GitHub</button>`;
    authEl.querySelector('[data-act="signin"]').addEventListener('click', start);
  }
  async function start() {
    authEl.innerHTML = 'Starting GitHub sign-in…';
    const r = await window.api.contribute.signInStart();
    if (r.error) { signedOut(r.error); return; }
    authEl.innerHTML = `Your browser is opening GitHub. Enter this code to authorize:
      <div style="font:700 22px/1.4 ui-monospace,Consolas,monospace;letter-spacing:3px;margin:6px 0;color:var(--text-primary)">${esc(r.userCode)}</div>
      <a href="#" data-act="openverify" style="color:var(--accent)">Open ${esc(r.verificationUri)}</a> · waiting for authorization…`;
    authEl.querySelector('[data-act="openverify"]').addEventListener('click', (e) => { e.preventDefault(); window.api.openExternal(r.verificationUri); });
    const deadline = Date.now() + (r.expiresIn || 900) * 1000;
    let interval = (r.interval || 5) * 1000;
    const poll = async () => {
      if (Date.now() > deadline) { signedOut('Sign-in timed out — try again.'); return; }
      const p = await window.api.contribute.signInPoll(r.deviceCode);
      if (p.ok) { signedIn(p.login); return; }
      if (p.error) { signedOut(p.error); return; }
      if (p.interval) interval = p.interval * 1000; // honor slow_down
      pollTimer = setTimeout(poll, interval);
    };
    pollTimer = setTimeout(poll, interval);
  }
  (async () => {
    try {
      const st = await window.api.contribute.status();
      if (st.signedIn) signedIn(st.login);
      else if (!st.configured) { onChange(false); authEl.innerHTML = `<span style="color:var(--danger)">GitHub sign-in isn’t configured on this build. Set a GitHub OAuth App client ID (Device Flow) in <code>config.GITHUB_OAUTH_CLIENT_ID</code> or <code>settings.json → githubOAuthClientId</code>.</span>`; }
      else signedOut();
    } catch (e) { signedOut(e.message); }
  })();
  return { stop };
}

// Feature request → opens a GitHub issue (label: enhancement) via the shared sign-in.
function openFeatureModal() {
  const esc = (s) => { const d = document.createElement('div'); d.textContent = s == null ? '' : s; return d.innerHTML; };
  const ov = document.createElement('div');
  ov.className = 'wifi-modal-overlay';
  ov.innerHTML = `
    <div class="wifi-modal" style="max-width:560px">
      <div class="wifi-modal-title">Request a Feature</div>
      <div class="wifi-modal-section">
        <label>Title</label>
        <input id="feat-title" class="kicad-input" placeholder="Short summary of the feature">
        <label>Details</label>
        <textarea id="feat-body" class="kicad-input" rows="5" placeholder="What should it do? Why is it useful?"></textarea>
      </div>
      <div class="wifi-modal-section">
        <label>GitHub account</label>
        <div id="feat-auth" class="settings-section-desc">Checking sign-in…</div>
      </div>
      <div id="feat-status" class="settings-section-desc"></div>
      <div class="wifi-modal-actions">
        <button id="feat-cancel" class="kicad-btn kicad-btn-outline">Cancel</button>
        <button id="feat-submit" class="kicad-btn kicad-btn-start" disabled>Send Request</button>
      </div>
    </div>`;
  let auth = null;
  const close = () => { if (auth) auth.stop(); ov.remove(); };
  ov.addEventListener('click', (e) => { if (e.target === ov) close(); });
  document.body.appendChild(ov);

  const statusEl = ov.querySelector('#feat-status');
  const submitBtn = ov.querySelector('#feat-submit');
  ov.querySelector('#feat-cancel').addEventListener('click', close);
  auth = githubAuthWidget(ov.querySelector('#feat-auth'), esc, (signedIn) => { submitBtn.disabled = !signedIn; });

  submitBtn.addEventListener('click', async () => {
    const title = ov.querySelector('#feat-title').value.trim();
    const body = ov.querySelector('#feat-body').value.trim();
    if (!title) { statusEl.textContent = 'Enter a title.'; statusEl.style.color = 'var(--danger)'; return; }
    submitBtn.disabled = true; statusEl.style.color = 'var(--text-muted)'; statusEl.textContent = 'Sending…';
    try {
      const res = await window.api.contribute.submitFeature({ title, body });
      if (res.error) { statusEl.textContent = 'Error: ' + res.error; statusEl.style.color = 'var(--danger)'; submitBtn.disabled = false; return; }
      statusEl.innerHTML = `✓ Request #${res.number} sent. <a href="#" id="feat-link" style="color:var(--accent)">View on GitHub</a>`;
      statusEl.style.color = 'var(--success)';
      ov.querySelector('#feat-link').addEventListener('click', (e) => { e.preventDefault(); window.api.openExternal(res.url); });
    } catch (e) { statusEl.textContent = 'Error: ' + e.message; statusEl.style.color = 'var(--danger)'; submitBtn.disabled = false; }
  });
}

async function openContributeModal() {
  const esc = (s) => { const d = document.createElement('div'); d.textContent = s == null ? '' : s; return d.innerHTML; };
  const ov = document.createElement('div');
  ov.className = 'wifi-modal-overlay';
  ov.innerHTML = `
    <div class="wifi-modal" style="max-width:680px">
      <div class="wifi-modal-title">Submit Changes</div>
      <div class="wifi-modal-section">
        <label>Changed files (vs upstream <code>main</code>)</label>
        <div id="contrib-files" class="wifi-meter-list" style="max-height:240px">Scanning…</div>
      </div>
      <div class="wifi-modal-section">
        <label>Pull request title</label>
        <input id="contrib-title" class="kicad-input" placeholder="Short summary of your changes">
        <label>Description</label>
        <textarea id="contrib-body" class="kicad-input" rows="3" placeholder="What did you change and why?"></textarea>
      </div>
      <div class="wifi-modal-section">
        <label>GitHub account</label>
        <div id="contrib-auth" class="settings-section-desc">Checking sign-in…</div>
      </div>
      <div id="contrib-status" class="settings-section-desc"></div>
      <div class="wifi-modal-actions">
        <button id="contrib-cancel" class="kicad-btn kicad-btn-outline">Cancel</button>
        <button id="contrib-submit" class="kicad-btn kicad-btn-start" disabled>Open Pull Request</button>
      </div>
    </div>`;
  // ── GitHub sign-in (OAuth Device Flow — shared helper, no token to paste) ──
  let auth = null;
  const closeModal = () => { if (auth) auth.stop(); ov.remove(); };

  ov.addEventListener('click', (e) => { if (e.target === ov) closeModal(); });
  document.body.appendChild(ov);

  const filesEl = ov.querySelector('#contrib-files');
  const statusEl = ov.querySelector('#contrib-status');
  const authEl = ov.querySelector('#contrib-auth');
  const submitBtn = ov.querySelector('#contrib-submit');
  ov.querySelector('#contrib-cancel').addEventListener('click', closeModal);

  auth = githubAuthWidget(authEl, esc, (signedIn) => { submitBtn.disabled = !signedIn; });

  // load changes
  let changes = [];
  try {
    const res = await window.api.contribute.getChanges();
    if (res.error) { filesEl.innerHTML = `<div class="kicad-empty">${esc(res.error)}</div>`; }
    else {
      changes = res.changes || [];
      if (!changes.length) filesEl.innerHTML = '<div class="kicad-empty">No differences from upstream — nothing to submit.</div>';
      else filesEl.innerHTML = changes.map((c, i) => `
        <label class="wifi-meter-row"><input type="checkbox" data-i="${i}" checked>
          <span><b style="color:var(--${c.status === 'added' ? 'success' : c.status === 'deleted' ? 'danger' : 'accent'})">${c.status[0].toUpperCase()}</b> ${esc(c.path)}</span></label>`).join('');
    }
  } catch (e) { filesEl.innerHTML = `<div class="kicad-empty">${esc(e.message)}</div>`; }

  submitBtn.addEventListener('click', async () => {
    const picked = [...filesEl.querySelectorAll('input:checked')].map((c) => changes[+c.dataset.i]);
    const title = ov.querySelector('#contrib-title').value.trim();
    const body = ov.querySelector('#contrib-body').value.trim();
    if (!picked.length) { statusEl.textContent = 'Select at least one file.'; statusEl.style.color = 'var(--danger)'; return; }
    if (!title) { statusEl.textContent = 'Enter a PR title.'; statusEl.style.color = 'var(--danger)'; return; }
    const btn = submitBtn;
    btn.disabled = true; statusEl.style.color = 'var(--text-muted)'; statusEl.textContent = 'Forking, committing, and opening PR… (this can take a few seconds)';
    try {
      const res = await window.api.contribute.submit({ title, body, files: picked });
      if (res.error) { statusEl.textContent = 'Error: ' + res.error; statusEl.style.color = 'var(--danger)'; btn.disabled = false; return; }
      statusEl.innerHTML = `✓ Pull request #${res.number} opened. <a href="#" id="contrib-prlink" style="color:var(--accent)">View it on GitHub</a>`;
      statusEl.style.color = 'var(--success)';
      const link = ov.querySelector('#contrib-prlink');
      if (link) link.addEventListener('click', (e) => { e.preventDefault(); window.api.openExternal(res.url); });
    } catch (e) {
      statusEl.textContent = 'Error: ' + e.message; statusEl.style.color = 'var(--danger)'; btn.disabled = false;
    }
  });
}

// Printer & Slicer are now installable utilities inside the always-visible
// Utilities tab, so there are no dedicated tabs to show/hide.
// Kept as a no-op for backward-compatible call sites.
function updatePrinterTabVisibility() {}

// ── Linked Accounts hub ─────────────────────────────────────────────────────
// One aesthetic card grid covering cloud sync, GitHub, and email accounts. The
// registry of linked accounts lives in synced settings (`linkedAccounts`) so it
// shows on every device; secrets stay device-local (OS keystore) and each device
// reconnects its own — which is why some cards show "Reconnect on this device".
function escapeHtmlS(str) { const d = document.createElement('div'); d.textContent = str == null ? '' : str; return d.innerHTML; }

function getLinkedRegistry() {
  const r = dataManager.settings.linkedAccounts;
  return (r && typeof r === 'object') ? r : {};
}
async function setLinkedRegistry(patch) {
  await dataManager.updateSettings({ linkedAccounts: { ...getLinkedRegistry(), ...patch } });
}

function accountCard({ icon, name, sub, status, statusClass, actions }) {
  return `
    <div class="acct-card">
      <div class="acct-icon">${icon}</div>
      <div class="acct-main">
        <div class="acct-name">${escapeHtmlS(name)}</div>
        <div class="acct-sub">${sub || ''}</div>
      </div>
      <div class="acct-side">
        <span class="acct-status ${statusClass || ''}">${status || ''}</span>
        <div class="acct-actions">${actions || ''}</div>
      </div>
    </div>`;
}

// ── Raspberry Pi companion (Integrations tab; desktop-only — ipc/pi-link.js) ────────────
async function refreshPiLink() {
  const body = document.getElementById('settings-pi-body');
  if (!body || !window.api.pi) return;
  let st;
  try { st = await window.api.pi.status(); } catch (e) { body.textContent = 'Could not check the Pi link: ' + e.message; return; }
  if (!body.isConnected) return;
  if (!st.linked) return renderPiPairing(body);

  const fmtUp = (s) => (s >= 86400 ? Math.floor(s / 86400) + ' d ' : '') + Math.floor((s % 86400) / 3600) + ' h';
  if (!st.online) {
    body.innerHTML = `
      <div class="settings-pi-head"><span class="settings-pi-dot off"></span><b>${escapeHtml(st.name || 'Raspberry Pi')}</b><span class="settings-pi-meta">${escapeHtml(st.host)}:${st.port}</span></div>
      <p class="settings-section-hint">Can't reach the Pi right now (${escapeHtml(st.error || 'offline')}). This PC is doing the work itself until it's back.</p>
      <div class="settings-pi-actions"><button class="settings-btn settings-btn-sm" data-pi="retry">Retry</button><button class="settings-btn settings-btn-sm settings-btn-danger" data-pi="unpair">Unpair</button></div>`;
  } else {
    const i = st.info, sys = i.system || {}, pr = i.printer || {}, cal = i.calendar || {}, up = i.update || {};
    const printer = !pr.enabled ? 'off (printer support is off on this PC)'
      : !pr.online ? 'watching — printer offline'
      : pr.currentJob ? `printing ${escapeHtml(pr.currentJob.filename || '')}${pr.status && pr.status.progress != null ? ' · ' + Math.round(pr.status.progress * 100) + '%' : ''}`
      : `online · ${escapeHtml((pr.status && pr.status.state) || 'idle')}`;
    const version = up.updating ? `updating to v${escapeHtml(up.updating)}…`
      : st.protocolMismatch ? `v${escapeHtml(i.version)} — <b>needs an update</b> to talk to this app`
      : st.behind ? `v${escapeHtml(i.version)} — behind this app (v${escapeHtml(st.appVersion)})`
      : `v${escapeHtml(i.version)} ✓`;
    body.innerHTML = `
      <div class="settings-pi-head"><span class="settings-pi-dot"></span><b>${escapeHtml(i.name || st.name || 'Raspberry Pi')}</b><span class="settings-pi-meta">${escapeHtml(st.host)}:${st.port}${sys.model ? ' · ' + escapeHtml(sys.model) : ''}</span></div>
      <div class="settings-pi-grid">
        <span>Version</span><span>${version}</span>
        <span>Health</span><span>up ${fmtUp(sys.uptimeSec || 0)}${sys.cpuTempC != null ? ' · ' + sys.cpuTempC + ' °C' : ''} · ${sys.memMB ? sys.memMB.free + ' MB free' : ''}</span>
        <span>3D printer</span><span>${printer}</span>
        <span>Calendar feeds</span><span>${cal.feeds || 0} pre-fetched${cal.errors ? ` · ${cal.errors} failing` : ''}</span>
      </div>
      <label class="settings-toggle-row settings-pi-auto"><input type="checkbox" class="settings-checkbox" data-pi="auto" ${i.autoUpdate !== false ? 'checked' : ''}> <span>Keep the Pi updated automatically</span></label>
      <div class="settings-pi-actions">
        ${(st.behind || st.protocolMismatch) && !up.updating ? '<button class="settings-btn settings-btn-sm" data-pi="update">Update Pi now</button>' : ''}
        <button class="settings-btn settings-btn-sm" data-pi="retry">Refresh</button>
        <button class="settings-btn settings-btn-sm" data-pi="open">Status page ↗</button>
        <button class="settings-btn settings-btn-sm settings-btn-danger" data-pi="unpair">Unpair</button>
      </div>
      <span class="settings-inline-status" data-pi-status></span>`;
  }
  const status = (t) => { const s = body.querySelector('[data-pi-status]'); if (s) s.textContent = t; };
  body.querySelectorAll('[data-pi]').forEach((el) => el.addEventListener(el.type === 'checkbox' ? 'change' : 'click', async () => {
    const act = el.dataset.pi;
    if (act === 'retry') { body.textContent = 'Checking…'; refreshPiLink(); }
    else if (act === 'open') window.api.openExternal(`http://${st.host}:${st.port}/`);
    else if (act === 'auto') { const r = await window.api.pi.setAutoUpdate(el.checked); status(r && r.error ? r.error : (el.checked ? 'Auto-update on' : 'Auto-update off')); }
    else if (act === 'update') {
      el.disabled = true; status('Asking the Pi to update…');
      const r = await window.api.pi.update();
      status(r.error ? r.error : r.updating ? `Updating to v${r.to} — it restarts on its own in a minute.` : r.upToDate ? `Already on the newest published build (v${r.latest}).` : 'Done.');
      setTimeout(refreshPiLink, 20000);
    } else if (act === 'unpair') {
      const ok = await window._showConfirm({ title: 'Unpair Raspberry Pi?', message: 'This PC goes back to doing the printer and calendar work itself. You can pair again any time with the Pi’s code.', confirmText: 'Unpair', danger: true });
      if (!ok) return;
      await window.api.pi.unpair();
      refreshPiLink();
    }
  }));
}

function renderPiPairing(body) {
  body.innerHTML = `
    <div class="settings-pi-actions"><button class="settings-btn settings-btn-sm" data-pi="find">Find Pi on this network</button><span class="settings-inline-status" data-pi-status></span></div>
    <div class="settings-pi-found" data-pi-found></div>
    <div class="settings-pi-pair">
      <input type="text" class="settings-input" data-pi-host placeholder="Pi address (e.g. 192.168.0.40)">
      <input type="text" class="settings-input settings-pi-code" data-pi-code inputmode="numeric" maxlength="6" placeholder="6-digit code">
      <button class="settings-btn settings-btn-sm" data-pi="pair">Pair</button>
    </div>
    <p class="settings-section-hint">The code is shown when you install EngOrg Pi, or any time with <code>sudo engorg-pi code</code> on the Pi.</p>`;
  const $ = (s) => body.querySelector(s);
  const status = (t) => { $('[data-pi-status]').textContent = t; };
  let port = 0;
  $('[data-pi="find"]').addEventListener('click', async () => {
    status('Looking…');
    const list = await window.api.pi.discover();
    status(list.length ? '' : 'No Pi answered. Check it is on the same network, or type its address below.');
    $('[data-pi-found]').innerHTML = list.map((p, n) => `<button class="settings-pi-row" data-n="${n}"><span class="settings-pi-dot"></span><b>${escapeHtml(p.name || 'Raspberry Pi')}</b><span class="settings-pi-meta">${escapeHtml(p.host)} · v${escapeHtml(p.version || '?')}${p.paired ? ' · paired with another PC' : ''}</span></button>`).join('');
    $('[data-pi-found]').querySelectorAll('[data-n]').forEach((b) => b.addEventListener('click', () => {
      const p = list[+b.dataset.n];
      $('[data-pi-host]').value = p.host; port = p.port || 0;
      $('[data-pi-code]').focus();
    }));
  });
  const pair = async () => {
    status('Pairing…');
    const r = await window.api.pi.pair($('[data-pi-host]').value, port, $('[data-pi-code]').value);
    if (r.error) { status(r.error); return; }
    refreshPiLink();
  };
  $('[data-pi="pair"]').addEventListener('click', pair);
  $('[data-pi-code]').addEventListener('keydown', (e) => { if (e.key === 'Enter') pair(); });
}

async function refreshLinkedAccounts() {
  const body = document.getElementById('settings-accounts-body');
  if (!body) return;
  const reg = getLinkedRegistry();

  // --- gather state ---
  const cloudUser = (typeof firebaseSync !== 'undefined' && firebaseSync.user) ? firebaseSync.user : null;

  let gh = { connected: false };
  try { if (window.api && window.api.github) gh = await window.api.github.status(); } catch {}
  const ghReg = reg.github || null;

  let gs = { connected: false };
  try { if (window.api && window.api.gradescope) gs = await window.api.gradescope.status(); } catch {}
  const gsReg = reg.gradescope || null;

  let vt = { connected: false };
  try { if (window.api && window.api.variate) vt = await window.api.variate.status(); } catch {}
  const vtReg = reg.variate || null;

  let cl = { connected: false };
  try { if (window.api && window.api.claude) cl = await window.api.claude.status(); } catch {}

  let emailAccts = [];
  try { if (window.api && window.api.email) emailAccts = await window.api.email.listAccounts() || []; } catch {}
  // Mirror local email accounts into the synced registry (metadata only).
  mirrorEmailRegistry(emailAccts, reg);

  // --- Cloud Sync card ---
  let cloudCard;
  if (cloudUser) {
    cloudCard = accountCard({
      icon: '<span class="acct-emoji">☁️</span>',
      name: cloudUser.displayName || cloudUser.email || 'Cloud account',
      sub: `<span class="acct-sub-line">${escapeHtmlS(cloudUser.email || '')} · syncs your data across devices</span>`,
      status: 'Connected', statusClass: 'ok',
      actions: '<button class="settings-btn settings-btn-sm settings-btn-danger" data-act="cloud-out">Sign out</button>',
    });
  } else {
    cloudCard = accountCard({
      icon: '<span class="acct-emoji">☁️</span>',
      name: 'Cloud Sync (Google)',
      sub: '<span class="acct-sub-line">Sign in to sync your board and linked-account list across devices.</span>',
      status: 'Not signed in', statusClass: 'warn',
      actions: '<button class="settings-btn settings-btn-sm" data-act="cloud-in">Sign in</button>',
    });
  }

  // --- GitHub card ---
  let githubCard;
  if (gh.connected) {
    const n = (dataManager.settings.gitActivity || []).length;
    githubCard = accountCard({
      icon: '<span class="acct-emoji">🐙</span>',
      name: `GitHub · ${escapeHtmlS(gh.username || '')}`,
      sub: `<span class="acct-sub-line">${n} commit${n === 1 ? '' : 's'} on your Timeline${dataManager.settings.gitLastSync ? ' · synced ' + new Date(dataManager.settings.gitLastSync).toLocaleString() : ''}</span>`,
      status: 'Connected', statusClass: 'ok',
      actions: '<button class="settings-btn settings-btn-sm" data-act="gh-refresh">Refresh</button><button class="settings-btn settings-btn-sm settings-btn-danger" data-act="gh-out">Disconnect</button>',
    });
  } else if (ghReg && ghReg.username) {
    githubCard = accountCard({
      icon: '<span class="acct-emoji">🐙</span>',
      name: `GitHub · ${escapeHtmlS(ghReg.username)}`,
      sub: '<span class="acct-sub-line acct-reconnect">Linked on another device — reconnect here to load commits.</span>'
        + '<div class="acct-inline-form"><input type="password" class="settings-input acct-input" id="gh-token" placeholder="Paste a GitHub token" autocomplete="off"></div>',
      status: 'Reconnect', statusClass: 'warn',
      actions: '<button class="settings-btn settings-btn-sm" data-act="gh-connect">Connect</button><button class="settings-btn settings-btn-sm settings-btn-danger" data-act="gh-forget">Remove</button>',
    });
  } else {
    githubCard = accountCard({
      icon: '<span class="acct-emoji">🐙</span>',
      name: 'GitHub',
      sub: '<span class="acct-sub-line">Show commits from the repos you own on your Timeline.</span>'
        + '<div class="acct-inline-form"><input type="password" class="settings-input acct-input" id="gh-token" placeholder="Personal access token (ghp_… / github_pat_…)" autocomplete="off">'
        + '<a href="#" class="acct-help" data-act="gh-help">Create one ↗</a></div>'
        + '<p class="settings-field-hint">Needs read access to your repos (classic: <code>repo</code>; fine-grained: Contents + Metadata → Read).</p>',
      status: 'Not linked', statusClass: '',
      actions: '<button class="settings-btn settings-btn-sm" data-act="gh-connect">Connect</button>',
    });
  }

  // --- Gradescope card ---
  const gsForm = '<div class="acct-inline-form">'
    + '<input type="email" class="settings-input acct-input" id="gs-email" placeholder="Gradescope email" autocomplete="off">'
    + '<input type="password" class="settings-input acct-input" id="gs-password" placeholder="Password" autocomplete="off"></div>';
  let gradescopeCard;
  if (gs.connected) {
    gradescopeCard = accountCard({
      icon: '<span class="acct-emoji">🎓</span>',
      name: `Gradescope · ${escapeHtmlS(gs.email || '')}`,
      sub: '<span class="acct-sub-line">Classes → projects, assignments → notes + calendar entries with auto priority. Syncs every 30 min.</span>',
      status: 'Connected', statusClass: 'ok',
      actions: '<button class="settings-btn settings-btn-sm" data-act="gs-sync">Sync now</button><button class="settings-btn settings-btn-sm settings-btn-danger" data-act="gs-out">Disconnect</button>',
    });
  } else if (gsReg && gsReg.email) {
    gradescopeCard = accountCard({
      icon: '<span class="acct-emoji">🎓</span>',
      name: `Gradescope · ${escapeHtmlS(gsReg.email)}`,
      sub: '<span class="acct-sub-line acct-reconnect">Linked on another device — sign in here to sync due dates.</span>' + gsForm,
      status: 'Reconnect', statusClass: 'warn',
      actions: '<button class="settings-btn settings-btn-sm" data-act="gs-connect">Connect</button><button class="settings-btn settings-btn-sm settings-btn-danger" data-act="gs-forget">Remove</button>',
    });
  } else {
    gradescopeCard = accountCard({
      icon: '<span class="acct-emoji">🎓</span>',
      name: 'Gradescope',
      sub: '<span class="acct-sub-line">Turn your classes into projects and assignments into notes + calendar entries, with attachments and auto-updating priority.</span>' + gsForm
        + '<p class="settings-field-hint">Your password is encrypted on this device (OS keystore) and never leaves it. Won\'t work with Google/School SSO logins.</p>',
      status: 'Not linked', statusClass: '',
      actions: '<button class="settings-btn settings-btn-sm" data-act="gs-connect">Connect</button>',
    });
  }

  // --- Variate card (Purdue StudioKit — SSO login, no stored password) ---
  const vtName = (o) => `Variate${o && (o.name || o.email) ? ' · ' + escapeHtmlS(o.name || o.email) : ''}`;
  let variateCard;
  if (vt.connected) {
    variateCard = accountCard({
      icon: '<span class="acct-emoji">✖️</span>',
      name: vtName(vt),
      sub: '<span class="acct-sub-line">Classes → projects, assignments → notes with auto priority. Syncs every 30 min.</span>',
      status: 'Connected', statusClass: 'ok',
      actions: '<button class="settings-btn settings-btn-sm" data-act="vt-sync">Sync now</button><button class="settings-btn settings-btn-sm settings-btn-danger" data-act="vt-out">Disconnect</button>',
    });
  } else if (vtReg && (vtReg.email || vtReg.name)) {
    variateCard = accountCard({
      icon: '<span class="acct-emoji">✖️</span>',
      name: vtName(vtReg),
      sub: '<span class="acct-sub-line acct-reconnect">Linked on another device — sign in here to sync due dates.</span>',
      status: 'Reconnect', statusClass: 'warn',
      actions: '<button class="settings-btn settings-btn-sm" data-act="vt-connect">Connect</button><button class="settings-btn settings-btn-sm settings-btn-danger" data-act="vt-forget">Remove</button>',
    });
  } else {
    variateCard = accountCard({
      icon: '<span class="acct-emoji">✖️</span>',
      name: 'Variate',
      sub: '<span class="acct-sub-line">Purdue’s assessment platform. Turn your classes into projects and assignments into notes + calendar entries with auto-updating priority.</span>'
        + '<p class="settings-field-hint">Signs in with your Purdue Career Account (BoilerKey + Duo) in a secure window — no password is stored on this device.</p>',
      status: 'Not linked', statusClass: '',
      actions: '<button class="settings-btn settings-btn-sm" data-act="vt-connect">Connect</button>',
    });
  }

  // --- Claude (Anthropic) card — the user's own API key powers AI features ---
  const clModelSelect = (sel) => {
    const models = (cl.models && cl.models.length) ? cl.models : [{ id: sel || 'claude-opus-5', label: 'Claude Opus 5' }];
    return '<select class="settings-input acct-input" id="cl-model">'
      + models.map(m => `<option value="${escapeHtmlS(m.id)}"${m.id === sel ? ' selected' : ''}>${escapeHtmlS(m.label)}</option>`).join('')
      + '</select>';
  };
  let claudeCard;
  if (cl.connected) {
    claudeCard = accountCard({
      icon: '<span class="acct-emoji">✳️</span>',
      name: 'Claude (Anthropic)',
      sub: '<span class="acct-sub-line">Powers the syllabus importer (Calendar → “Import syllabus”) and future AI features.</span>'
        + '<div class="acct-inline-form"><label class="settings-field-hint" style="margin:0 8px 0 0">Model</label>' + clModelSelect(cl.model) + '</div>',
      status: 'Connected', statusClass: 'ok',
      actions: '<button class="settings-btn settings-btn-sm settings-btn-danger" data-act="cl-out">Disconnect</button>',
    });
  } else {
    claudeCard = accountCard({
      icon: '<span class="acct-emoji">✳️</span>',
      name: 'Claude (Anthropic)',
      sub: '<span class="acct-sub-line">Add your Anthropic API key to import syllabi into your calendar and unlock AI features.</span>'
        + '<div class="acct-inline-form"><input type="password" class="settings-input acct-input" id="cl-key" placeholder="sk-ant-…" autocomplete="off">'
        + '<a href="#" class="acct-help" data-act="cl-help">Get a key ↗</a></div>'
        + '<div class="acct-inline-form"><label class="settings-field-hint" style="margin:0 8px 0 0">Model</label>' + clModelSelect(cl.model || 'claude-opus-5') + '</div>'
        + '<p class="settings-field-hint">When creating the key, choose the <strong>Default workspace</strong> scope (not <strong>Organization</strong>). Your key is encrypted on this device (OS keystore) and never leaves it. Usage is billed to your Anthropic account.</p>',
      status: 'Not linked', statusClass: '',
      actions: '<button class="settings-btn settings-btn-sm" data-act="cl-connect">Connect</button>',
    });
  }

  // --- Email cards ---
  const provIcon = (p) => ({ gmail: '📧', outlook: '📨', office365: '📨', yahoo: '📬', icloud: '✉️' }[(p || '').toLowerCase()] || '✉️');
  const localEmails = new Set(emailAccts.map(a => (a.email || a.user || '').toLowerCase()));
  let emailCards = emailAccts.map(a => accountCard({
    icon: `<span class="acct-emoji">${provIcon(a.provider)}</span>`,
    name: a.name || a.email || a.user,
    sub: `<span class="acct-sub-line">${escapeHtmlS(a.email || a.user || '')} · ${escapeHtmlS(a.provider || 'IMAP')}${a.authType === 'oauth' ? ' · OAuth' : ''}</span>`,
    status: 'Connected', statusClass: 'ok',
    actions: '<button class="settings-btn settings-btn-sm" data-act="email-manage">Manage</button>',
  })).join('');
  // Registry email accounts that aren't set up on this device.
  (reg.email || []).filter(e => !localEmails.has((e.email || '').toLowerCase())).forEach(e => {
    emailCards += accountCard({
      icon: `<span class="acct-emoji">${provIcon(e.provider)}</span>`,
      name: e.name || e.email,
      sub: `<span class="acct-sub-line acct-reconnect">${escapeHtmlS(e.email || '')} · set up on another device</span>`,
      status: 'Reconnect', statusClass: 'warn',
      actions: `<button class="settings-btn settings-btn-sm" data-act="email-add">Set up here</button><button class="settings-btn settings-btn-sm settings-btn-danger" data-act="email-forget" data-email="${escapeHtmlS(e.email || '')}">Remove</button>`,
    });
  });

  body.innerHTML = `
    <div class="acct-group-label">Cloud</div>
    ${cloudCard}
    <div class="acct-group-label">Developer</div>
    ${githubCard}
    <div class="acct-group-label">AI</div>
    ${claudeCard}
    <div class="acct-group-label">School</div>
    ${gradescopeCard}
    ${variateCard}
    <div class="acct-group-label">Email <button class="settings-btn settings-btn-sm acct-add-btn" data-act="email-add">+ Add account</button></div>
    ${emailCards || '<div class="acct-empty">No email accounts linked yet.</div>'}
    <div id="acct-status" class="settings-inline-status"></div>`;

  bindLinkedAccounts(body);
}

// Keep the synced registry's email list in step with what's set up locally.
function mirrorEmailRegistry(localAccts, reg) {
  const existing = Array.isArray(reg.email) ? reg.email : [];
  const byEmail = new Map(existing.map(e => [(e.email || '').toLowerCase(), e]));
  let changed = false;
  for (const a of localAccts) {
    const key = (a.email || a.user || '').toLowerCase();
    if (!key) continue;
    const meta = { email: a.email || a.user, name: a.name || a.email || a.user, provider: a.provider || 'imap' };
    const prev = byEmail.get(key);
    if (!prev || prev.name !== meta.name || prev.provider !== meta.provider) { byEmail.set(key, meta); changed = true; }
  }
  if (changed) setLinkedRegistry({ email: [...byEmail.values()] });
}

// Human-readable summary of a Gradescope sync result (assignments + attachments).
function gsSyncSummary(r) {
  if (!r || r.imported == null) return '';
  const a = r.imported || 0;
  let msg = `Synced ${a} assignment${a === 1 ? '' : 's'}`;
  if (r.attach) {
    if (r.attach.added) msg += `, downloaded ${r.attach.added} attachment${r.attach.added === 1 ? '' : 's'}`;
    else if (r.attach.scanned) msg += `, no attachments found on ${r.attach.scanned} checked`;
  }
  return msg + '.';
}

function bindLinkedAccounts(body) {
  const st = (m) => { const s = document.getElementById('acct-status'); if (s) s.textContent = m || ''; };
  const goEmailTab = () => { const t = document.querySelector('.header-tab[data-view="email"]'); if (t) t.click(); };
  const onClick = async (act, el) => {
    if (act === 'cloud-in') { try { await firebaseSync.signInWithGoogle(); } catch (e) { st('Sign-in failed: ' + e.message); } refreshLinkedAccounts(); }
    else if (act === 'cloud-out') { try { await firebaseSync.signOut(); } catch {} refreshLinkedAccounts(); }
    else if (act === 'gh-help') { window.api.openExternal('https://github.com/settings/tokens'); }
    else if (act === 'gh-refresh') { st('Syncing…'); try { if (window.syncGitHub) await window.syncGitHub(); } catch (e) { st('Failed: ' + e.message); } refreshLinkedAccounts(); }
    else if (act === 'gh-out') {
      try { await window.api.github.disconnect(); } catch {}
      await setLinkedRegistry({ github: null });
      await dataManager.updateSettings({ gitActivity: [] });
      if (typeof viewRenderer !== 'undefined' && viewRenderer.currentView === 'timeline') viewRenderer.renderTimeline();
      refreshLinkedAccounts();
    }
    else if (act === 'gh-forget') { await setLinkedRegistry({ github: null }); refreshLinkedAccounts(); }
    else if (act === 'gh-connect') {
      const token = (document.getElementById('gh-token') || {}).value;
      if (!token || !token.trim()) { st('Enter a token.'); return; }
      st('Connecting…');
      try {
        const res = await window.api.github.connect(token.trim());
        if (res.error) { st('Failed: ' + res.error); return; }
        await setLinkedRegistry({ github: { username: res.username, addedAt: new Date().toISOString() } });
        st('Connected — syncing commits…');
        if (window.syncGitHub) await window.syncGitHub();
        if (typeof viewRenderer !== 'undefined' && viewRenderer.currentView === 'timeline') viewRenderer.renderTimeline();
        refreshLinkedAccounts();
      } catch (e) { st('Failed: ' + (e.message || e)); }
    }
    else if (act === 'gs-connect') {
      const email = (document.getElementById('gs-email') || {}).value;
      const password = (document.getElementById('gs-password') || {}).value;
      if (!email || !email.trim() || !password) { st('Enter your Gradescope email and password.'); return; }
      st('Signing in…');
      try {
        const res = await window.api.gradescope.connect(email.trim(), password);
        if (res.error) { st('Failed: ' + res.error); return; }
        await setLinkedRegistry({ gradescope: { email: res.email, addedAt: new Date().toISOString() } });
        st('Connected — pulling due dates…');
        let r = {};
        if (window.syncGradescope) r = await window.syncGradescope(false);
        st(gsSyncSummary(r) || 'Connected. No upcoming due dates found yet.');
        refreshLinkedAccounts();
      } catch (e) { st('Failed: ' + (e.message || e)); }
    }
    else if (act === 'gs-sync') {
      st('Syncing…');
      try { const r = window.syncGradescope ? await window.syncGradescope(false) : {}; st(r && r.error ? 'Failed: ' + r.error : gsSyncSummary(r)); }
      catch (e) { st('Failed: ' + (e.message || e)); }
      refreshLinkedAccounts();
    }
    else if (act === 'gs-out') {
      try { await window.api.gradescope.disconnect(); } catch {}
      await setLinkedRegistry({ gradescope: null });
      refreshLinkedAccounts();
    }
    else if (act === 'gs-forget') { await setLinkedRegistry({ gradescope: null }); refreshLinkedAccounts(); }
    else if (act === 'cl-help') { window.api.openExternal('https://console.anthropic.com/settings/keys'); }
    else if (act === 'cl-connect') {
      const key = (document.getElementById('cl-key') || {}).value;
      const model = (document.getElementById('cl-model') || {}).value;
      if (!key || !key.trim()) { st('Enter your Anthropic API key.'); return; }
      st('Verifying key…');
      try {
        const res = await window.api.claude.connect(key.trim(), model);
        if (res.error) { st('Failed: ' + res.error); return; }
        st('Connected. You can now import a syllabus from the Calendar.');
        refreshLinkedAccounts();
      } catch (e) { st('Failed: ' + (e.message || e)); }
    }
    else if (act === 'cl-out') {
      try { await window.api.claude.disconnect(); } catch {}
      refreshLinkedAccounts();
    }
    else if (act === 'vt-connect') {
      st('Opening Purdue sign-in…');
      try {
        const res = await window.api.variate.connect();
        if (res.error) { st('Failed: ' + res.error); return; }
        await setLinkedRegistry({ variate: { name: res.name || null, email: res.email || null, addedAt: new Date().toISOString() } });
        st('Connected — pulling due dates…');
        let r = {};
        if (window.syncVariate) r = await window.syncVariate(false);
        st(r && r.error ? 'Failed: ' + r.error : (gsSyncSummary(r) || 'Connected. No upcoming due dates found yet.'));
        refreshLinkedAccounts();
      } catch (e) { st('Failed: ' + (e.message || e)); }
    }
    else if (act === 'vt-sync') {
      st('Syncing…');
      try { const r = window.syncVariate ? await window.syncVariate(false) : {}; st(r && r.error ? 'Failed: ' + r.error : gsSyncSummary(r)); }
      catch (e) { st('Failed: ' + (e.message || e)); }
      refreshLinkedAccounts();
    }
    else if (act === 'vt-out') {
      try { await window.api.variate.disconnect(); } catch {}
      await setLinkedRegistry({ variate: null });
      refreshLinkedAccounts();
    }
    else if (act === 'vt-forget') { await setLinkedRegistry({ variate: null }); refreshLinkedAccounts(); }
    else if (act === 'email-add' || act === 'email-manage') { goEmailTab(); }
    else if (act === 'email-forget') {
      const email = (el.dataset.email || '').toLowerCase();
      const list = (getLinkedRegistry().email || []).filter(e => (e.email || '').toLowerCase() !== email);
      await setLinkedRegistry({ email: list });
      refreshLinkedAccounts();
    }
  };
  body.querySelectorAll('[data-act]').forEach(el => el.addEventListener('click', (e) => { e.preventDefault(); onClick(el.dataset.act, el); }));
  // Claude model picker — persist immediately when already connected.
  const clModel = body.querySelector('#cl-model');
  if (clModel) clModel.addEventListener('change', async () => {
    try { await window.api.claude.setModel(clModel.value); st('Model set to ' + clModel.options[clModel.selectedIndex].text + '.'); } catch (e) { st('Failed: ' + (e.message || e)); }
  });
}

// ── Version (synced with the repo's package.json on GitHub) ─────────────────
async function refreshVersionInfo() {
  const el = document.getElementById('settings-version-body');
  if (!el) return;
  let local = '—';
  try { if (window.api && window.api.updates) local = (await window.api.updates.version()).version || '—'; } catch {}
  el.innerHTML = `
    <div class="settings-version-row">
      <div class="settings-version-info">
        <div class="settings-version-num">EngOrg <strong>v${escapeHtmlS(local)}</strong></div>
        <div class="settings-version-sub" id="settings-version-sub">Checking GitHub…</div>
      </div>
      <button class="settings-btn settings-btn-sm" id="settings-version-check">Check for updates</button>
    </div>`;
  const sub = el.querySelector('#settings-version-sub');
  const btn = el.querySelector('#settings-version-check');
  const runCheck = async () => {
    sub.textContent = 'Checking GitHub…';
    btn.disabled = true;
    try {
      const r = await window.api.updates.check();
      if (r.error) { sub.textContent = 'Could not reach GitHub: ' + r.error; }
      else if (r.latestVersion && r.versionBehind) { sub.innerHTML = `🔔 Update available — <strong>v${escapeHtmlS(r.latestVersion)}</strong> is on GitHub.`; sub.className = 'settings-version-sub update'; }
      else if (r.latestVersion) { sub.innerHTML = `✓ Up to date with GitHub (v${escapeHtmlS(r.latestVersion)}).`; sub.className = 'settings-version-sub ok'; }
      else if (r.updatesAvailable) { sub.textContent = 'Newer changes are available on GitHub.'; sub.className = 'settings-version-sub update'; }
      else { sub.textContent = '✓ Up to date.'; sub.className = 'settings-version-sub ok'; }
    } catch (e) { sub.textContent = 'Could not check: ' + e.message; }
    btn.disabled = false;
  };
  btn.addEventListener('click', runCheck);
  runCheck();
}

// ── Publish a Release (owner-only) ──────────────────────────────────────────
// Reveals a bump selector + "Cut release" button only when the linked GitHub
// account is the repository owner (checked in the main process). Cutting runs the
// same release.js pipeline as the terminal: bump version → push to main → tag
// vX.Y.Z → CI builds the installer/APK (+ PWA when configured). Desktop/dev-only.
async function refreshReleasePanel() {
  const section = document.getElementById('settings-release-section');
  if (!section || !window.api || !window.api.release) return;
  let info;
  try { info = await window.api.release.info(); } catch { section.style.display = 'none'; return; }
  if (!info || !info.canRelease) { section.style.display = 'none'; return; }
  section.style.display = '';

  const cur = info.currentVersion || '0.0.0';
  const who = document.getElementById('settings-release-who');
  if (who) who.textContent = `Signed in as ${info.username} (repository owner).`;
  const bumpSel = document.getElementById('settings-release-bump');
  const target = document.getElementById('settings-release-target');
  const msg = document.getElementById('settings-release-msg');
  const btn = document.getElementById('settings-release-cut');
  const status = document.getElementById('settings-release-status');
  const log = document.getElementById('settings-release-log');
  if (!bumpSel || !btn) return;

  const nextVer = (bump) => {
    const [a, b, c] = String(cur).split('.').map(n => parseInt(n, 10) || 0);
    return bump === 'major' ? `${a + 1}.0.0` : bump === 'minor' ? `${a}.${b + 1}.0` : `${a}.${b}.${c + 1}`;
  };
  const syncTarget = () => { target.textContent = `Current v${cur} → new v${nextVer(bumpSel.value)}`; };
  bumpSel.onchange = syncTarget;
  syncTarget();

  btn.onclick = async () => {
    const bump = bumpSel.value;
    const ver = nextVer(bump);
    const confirmMsg = `This bumps the version to v${ver}, pushes it to main, and tags v${ver} — CI then builds the installer + Android APK and (if configured) deploys the PWA. This publishes to everyone.`;
    const ok = window._showConfirm
      ? await window._showConfirm({ title: `Publish v${ver}?`, message: confirmMsg, confirmText: `Cut v${ver}` })
      : confirm(`Publish v${ver}?\n\n${confirmMsg}`);
    if (!ok) return;

    btn.disabled = true; bumpSel.disabled = true;
    status.textContent = `Releasing v${ver}… (bumping, pushing, tagging)`;
    status.style.color = 'var(--text-muted)';
    if (log) { log.style.display = 'none'; log.textContent = ''; }
    try {
      const res = await window.api.release.cut(bump, (msg.value || '').trim());
      if (res && res.success) {
        status.innerHTML = `✅ Published <strong>${escapeHtmlS(res.tag)}</strong> — CI is building the installer + APK. `;
        const a = document.createElement('a');
        a.href = '#'; a.textContent = 'View release'; a.style.color = 'var(--accent)';
        a.addEventListener('click', (e) => { e.preventDefault(); window.api.openExternal(res.url); });
        status.appendChild(a);
        status.style.color = 'var(--success)';
        if (msg) msg.value = '';
        if (log && res.output) { log.style.display = ''; log.textContent = res.output; }
        refreshVersionInfo();                 // reflect the new version in the box above
        setTimeout(refreshReleasePanel, 500); // re-read current version → next target
      } else {
        status.textContent = `Error: ${(res && res.error) || 'release failed'}`;
        status.style.color = 'var(--danger)';
        if (log && res && res.output) { log.style.display = ''; log.textContent = res.output; }
      }
    } catch (e) {
      status.textContent = `Error: ${e.message}`;
      status.style.color = 'var(--danger)';
    }
    btn.disabled = false; bumpSel.disabled = false;
  };
}

// Apply saved theme on load
function initTheme() {
  let theme = dataManager.settings.theme || 'default';
  // The old single 'glass' theme was split into Liquid Glass light/dark.
  if (theme === 'glass') { theme = 'glassDark'; dataManager.settings.theme = theme; }
  // A local (non-synced) per-window theme override wins for display only — set via
  // View → Set Theme, stored in localStorage (top window) or passed to split panes.
  const override = window.windowSplit && window.windowSplit.startupThemeOverride && window.windowSplit.startupThemeOverride();
  if (override && COLOR_THEMES[override]) theme = override;
  applyTheme(theme);
  const noteSize = dataManager.settings.noteSize || 'medium';
  document.body.dataset.noteSize = noteSize;
  document.body.dataset.projectIndicator = dataManager.settings.projectIndicator || 'dot';
  if (dataManager.settings.staleAnimations === false) {
    document.body.classList.add('no-stale-anim');
  }
  if (dataManager.settings.compactSidebar) {
    document.body.classList.add('compact-sidebar');
  }
  // Show/hide printer & slicer tabs
  updatePrinterTabVisibility(dataManager.settings.printerEnabled === true);
}
