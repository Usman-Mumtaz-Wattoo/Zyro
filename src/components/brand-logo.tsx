import Image from "next/image";
import { brand } from "@/lib/brand";

export function BrandLogo({ onDark = false, compact = false }: { onDark?: boolean; compact?: boolean }) {
  return compact
    ? <Image src="/brand/icon-192.png" alt={brand.name} width={36} height={36} />
    : <Image src={onDark ? "/brand/zyro-dark.svg" : "/brand/zyro-light.svg"} alt={brand.name} width={108} height={32} className="zyro-logo" />;
}
