// Mirrors .kiro/steering/visual-design.md. Change both together.
export const C = {
  ink: '#2A1745',
  lime100: '#EEFCC8', lime300: '#D2F77E', lime500: '#A5E040', lime700: '#6CB52F', lime900: '#3D8526',
  grape300: '#A98BFF', grape500: '#7A4DF0', grape700: '#5230B8', grape900: '#321C78',
  coral300: '#FFA392', coral500: '#FF6B57', coral700: '#D6433A',
  cyan300: '#8BE7FF', cyan500: '#27C0EE', cyan700: '#1687B8',
  sunny300: '#FFE38A', sunny500: '#FFC531', sunny700: '#E09A12',
  cream50: '#FFF9EE', cream100: '#FFF1DA', cream300: '#F2DDBA',
  sand500: '#E3BF86', sand700: '#B98E55',
  lilac100: '#E9E1FF', lilac300: '#CDBDFF',
};

// Three-tone ramps used by characters and buttons: light / base / shadow / deep.
export const RAMP = {
  lime: { light: C.lime300, base: C.lime500, shadow: C.lime700, deep: C.lime900, pale: C.lime100 },
  coral: { light: C.coral300, base: C.coral500, shadow: C.coral700, deep: '#A8302E', pale: '#FFE0D9' },
  cyan: { light: C.cyan300, base: C.cyan500, shadow: C.cyan700, deep: '#0F5E86', pale: '#DDF8FF' },
  grape: { light: C.grape300, base: C.grape500, shadow: C.grape700, deep: C.grape900, pale: C.lilac100 },
  sunny: { light: C.sunny300, base: C.sunny500, shadow: C.sunny700, deep: '#B4720A', pale: '#FFF4CC' },
  cream: { light: C.cream50, base: C.cream100, shadow: C.cream300, deep: C.sand700, pale: C.cream50 },
};

export const FONT = { display: 'Lilita One', ui: 'Nunito' };
