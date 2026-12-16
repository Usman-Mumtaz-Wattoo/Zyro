import { WorkspaceTabs } from "@/components/workspace-tabs";

const tabs = [
  ["/workspace/customers", "Customers"],
  ["/workspace/customers/khata", "Khata"],
  ["/workspace/customers/loyalty", "Loyalty & segments"],
] as const;

export function CustomerTabs({ selected }: { selected: typeof tabs[number][0] }) {
  return <WorkspaceTabs label="Customer sections" tabs={tabs} selected={selected} />;
}
