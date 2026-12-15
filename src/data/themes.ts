export type CreatureKind =
  | 'leviathan'
  | 'behemoth'
  | 'shenlong_yang'
  | 'shenlong_yin'
  | 'fenghuang'
  | 'kyuubi';

export type ThemeId = 'leviathan' | 'behemoth' | 'yinyang' | 'fenghuang' | 'kyuubi';

export interface ThemePreset {
  id: ThemeId;
  guardian: CreatureKind;
  rival: CreatureKind;
  lightGuardian?: CreatureKind;
  lightRival?: CreatureKind;
  rivalDotHex: string;
  pairMode: 'duel' | 'harmony';
  name: { id: string; en: string };
  rivalCallout: { id: string; en: string };
  canvasBg: { dark: string; light: string };
  particles: {
    starColor: { dark: string; light: string };
    lineColor: { dark: string; light: string };
    grabLineColor: { dark: string; light: string };
    palette: { dark: string[]; light: string[] };
  };
}

export const THEME_ORDER: ThemeId[] = ['leviathan', 'behemoth', 'yinyang', 'fenghuang', 'kyuubi'];

export const THEME_PRESETS: Record<ThemeId, ThemePreset> = {
  leviathan: {
    id: 'leviathan',
    guardian: 'leviathan',
    rival: 'behemoth',
    rivalDotHex: '#fb923c',
    pairMode: 'duel',
    name: { id: 'Leviathan', en: 'Leviathan' },
    rivalCallout: { id: 'Lawan Behemoth', en: 'Duel Behemoth' },
    canvasBg: { dark: '#020617', light: '#f8fafc' },
    particles: {
      starColor: { dark: '#a9c2d4', light: '#5c7895' },
      lineColor: { dark: '#6e96b3', light: '#6887a3' },
      grabLineColor: { dark: '#7397b1', light: '#66829d' },
      palette: {
        dark: ['#6f8fa8', '#8ca9bd', '#b1c5d2'],
        light: ['#7188a0', '#58738f', '#849bae'],
      },
    },
  },
  behemoth: {
    id: 'behemoth',
    guardian: 'behemoth',
    rival: 'leviathan',
    rivalDotHex: '#38bdf8',
    pairMode: 'duel',
    name: { id: 'Behemoth', en: 'Behemoth' },
    rivalCallout: { id: 'Lawan Leviathan', en: 'Duel Leviathan' },
    canvasBg: { dark: '#0c0607', light: '#fffaf7' },
    particles: {
      starColor: { dark: '#e5b89b', light: '#9a5b3c' },
      lineColor: { dark: '#c26d48', light: '#b06442' },
      grabLineColor: { dark: '#d97757', light: '#a85838' },
      palette: {
        dark: ['#b86b4b', '#d48c6a', '#f0b899'],
        light: ['#a66347', '#8c4f35', '#bf7e62'],
      },
    },
  },
  yinyang: {
    id: 'yinyang',
    guardian: 'shenlong_yang',
    rival: 'shenlong_yin',
    lightGuardian: 'shenlong_yin',
    lightRival: 'shenlong_yang',
    rivalDotHex: '#2dd4bf',
    pairMode: 'harmony',
    name: { id: 'Yin & Yang', en: 'Yin & Yang' },
    rivalCallout: { id: 'Formasi Yin-Yang', en: 'Yin-Yang Orbit' },
    canvasBg: { dark: '#04090e', light: '#f4f8f7' },
    particles: {
      starColor: { dark: '#cbd5e1', light: '#334e58' },
      lineColor: { dark: '#3d6b6b', light: '#5a8280' },
      grabLineColor: { dark: '#2dd4bf', light: '#0f766e' },
      palette: {
        dark: ['#99f6e4', '#cbd5e1', '#fde68a'],
        light: ['#0f766e', '#475569', '#b45309'],
      },
    },
  },
  fenghuang: {
    id: 'fenghuang',
    guardian: 'fenghuang',
    rival: 'kyuubi',
    rivalDotHex: '#c084fc',
    pairMode: 'duel',
    name: { id: 'Fenghuang', en: 'Fenghuang' },
    rivalCallout: { id: 'Lawan Kyuubi', en: 'Duel Kyuubi' },
    canvasBg: { dark: '#0e0604', light: '#fffbeb' },
    particles: {
      starColor: { dark: '#fde68a', light: '#b45309' },
      lineColor: { dark: '#d97706', light: '#d97706' },
      grabLineColor: { dark: '#f59e0b', light: '#b45309' },
      palette: {
        dark: ['#fbbf24', '#f97316', '#ef4444'],
        light: ['#d97706', '#dc2626', '#b45309'],
      },
    },
  },
  kyuubi: {
    id: 'kyuubi',
    guardian: 'kyuubi',
    rival: 'fenghuang',
    rivalDotHex: '#f59e0b',
    pairMode: 'duel',
    name: { id: 'Kyuubi', en: 'Kyuubi' },
    rivalCallout: { id: 'Lawan Fenghuang', en: 'Duel Fenghuang' },
    canvasBg: { dark: '#080412', light: '#faf5ff' },
    particles: {
      starColor: { dark: '#e9d5ff', light: '#7e22ce' },
      lineColor: { dark: '#9333ea', light: '#9333ea' },
      grabLineColor: { dark: '#c084fc', light: '#7e22ce' },
      palette: {
        dark: ['#c084fc', '#e879f9', '#cbd5e1'],
        light: ['#9333ea', '#c026d3', '#6b21a8'],
      },
    },
  },
};
