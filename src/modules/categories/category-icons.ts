
import {
  BriefcaseBusiness,
  Car,
  CircleDollarSign,
  Clapperboard,
  Coffee,
  Dumbbell,
  Gamepad2,
  Gift,
  GraduationCap,
  HeartPulse,
  House,
  Landmark,
  PawPrint,
  Plane,
  PiggyBank,
  ReceiptText,
  ShoppingCart,
  Smartphone,
  Stethoscope,
  Utensils,
  Wallet,
  Wrench,
  Zap,
  type LucideIcon,
} from "lucide-react";

export const CATEGORY_ICONS: {
  name: string;
  label: string;
  icon: LucideIcon;
}[] = [
  { name: "circle-dollar-sign", label: "General", icon: CircleDollarSign },
  { name: "utensils", label: "Alimentación", icon: Utensils },
  { name: "house", label: "Vivienda", icon: House },
  { name: "car", label: "Transporte", icon: Car },
  { name: "shopping-cart", label: "Compras", icon: ShoppingCart },
  { name: "heart-pulse", label: "Salud", icon: HeartPulse },
  { name: "graduation-cap", label: "Educación", icon: GraduationCap },
  { name: "gamepad-2", label: "Entretenimiento", icon: Gamepad2 },
  { name: "plane", label: "Viajes", icon: Plane },
  { name: "paw-print", label: "Mascotas", icon: PawPrint },
  { name: "briefcase-business", label: "Trabajo", icon: BriefcaseBusiness },
  { name: "piggy-bank", label: "Ahorro", icon: PiggyBank },
  { name: "wallet", label: "Finanzas", icon: Wallet },
  { name: "landmark", label: "Bancos", icon: Landmark },
  { name: "smartphone", label: "Tecnología", icon: Smartphone },
  { name: "wrench", label: "Reparaciones", icon: Wrench },
  { name: "zap", label: "Servicios", icon: Zap },
  { name: "gift", label: "Regalos", icon: Gift },
  { name: "coffee", label: "Cafetería", icon: Coffee },
  { name: "dumbbell", label: "Deporte", icon: Dumbbell },
  { name: "clapperboard", label: "Cine", icon: Clapperboard },
  { name: "receipt-text", label: "Facturas", icon: ReceiptText },
  { name: "stethoscope", label: "Medicina", icon: Stethoscope },
];

export function getCategoryIcon(name: string): LucideIcon {
  return (
    CATEGORY_ICONS.find((item) => item.name === name)?.icon ??
    CircleDollarSign
  );
}
