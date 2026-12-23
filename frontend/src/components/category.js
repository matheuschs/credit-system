import { Boxes, Bus, CreditCard, Droplets, FileText, Fuel, Landmark, Package, Receipt, Ticket, Utensils, Wrench, Zap } from 'lucide-react';

const ICONS = {
  Gasolina: Fuel, 'Alimentação': Utensils, Transporte: Bus, 'Manutenção': Wrench, Material: Package, Lazer: Ticket,
  'Água': Droplets, Energia: Zap, 'Cartão de crédito': CreditCard, Financiamento: Landmark, 'Outras contas': FileText, Mercadorias: Boxes,
};
const TONES = ['teal', 'green', 'amber', 'blue', 'violet'];

export const iconFor = (name) => ICONS[name] ?? Receipt;
// cada categoria tem sempre a mesma cor
export const toneFor = (name) => TONES[[...String(name ?? '')].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 997, 7) % TONES.length];
