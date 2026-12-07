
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
} from "lucide-react";

import type { LucideProps } from "lucide-react";

interface Props {
  name: string;
  color?: string;
  size?: number;
}

function renderIcon(name: string, props: LucideProps) {
  switch (name) {
    case "utensils":
      return <Utensils {...props} />;
    case "house":
      return <House {...props} />;
    case "car":
      return <Car {...props} />;
    case "shopping-cart":
      return <ShoppingCart {...props} />;
    case "heart-pulse":
      return <HeartPulse {...props} />;
    case "graduation-cap":
      return <GraduationCap {...props} />;
    case "gamepad-2":
      return <Gamepad2 {...props} />;
    case "plane":
      return <Plane {...props} />;
    case "paw-print":
      return <PawPrint {...props} />;
    case "briefcase-business":
      return <BriefcaseBusiness {...props} />;
    case "piggy-bank":
      return <PiggyBank {...props} />;
    case "wallet":
      return <Wallet {...props} />;
    case "landmark":
      return <Landmark {...props} />;
    case "smartphone":
      return <Smartphone {...props} />;
    case "wrench":
      return <Wrench {...props} />;
    case "zap":
      return <Zap {...props} />;
    case "gift":
      return <Gift {...props} />;
    case "coffee":
      return <Coffee {...props} />;
    case "dumbbell":
      return <Dumbbell {...props} />;
    case "clapperboard":
      return <Clapperboard {...props} />;
    case "receipt-text":
      return <ReceiptText {...props} />;
    case "stethoscope":
      return <Stethoscope {...props} />;
    default:
      return <CircleDollarSign {...props} />;
  }
}

export default function CategoryIcon({
  name,
  color = "currentColor",
  size = 20,
}: Props) {
  return renderIcon(name, {
    size,
    color,
    strokeWidth: 1.8,
    "aria-hidden": true,
  });
}
