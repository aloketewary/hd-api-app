import Aura from '@openng/optimus-ui-themes/aura';
import { definePreset } from '@openng/optimus-ui-themes';

export const GoldenAuraPreset = definePreset(Aura, {
  semantic: {
    primary: {
      50: '#FFFBEB', 100: '#FEF3C7', 200: '#FDE68A', 300: '#FCD34D', 400: '#FBC530',
      500: '#F5B800', 600: '#D99A00', 700: '#B17D00', 800: '#7F5700', 900: '#573B00', 950: '#2E2000',
      color: 'light-dark({primary.500}, {primary.400})',
      contrastColor: '#1C1500',
      hoverColor: 'light-dark({primary.600}, {primary.300})',
      activeColor: 'light-dark({primary.700}, {primary.200})'
    }
  },
  components: {
    button: {
      text: {
        primary: {
          // 800 is the lightest shade at 4.5:1 or better on white (6.43:1). 500 is 1.79:1 on white.
          color: 'light-dark({primary.800}, {primary.400})'
        }
      }
    }
  }
});
