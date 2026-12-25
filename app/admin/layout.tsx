/* The workbench, the Leads desk and the proofs desk load their own rules (admin.css), so public pages never carry them. */
import "../styles/admin.css";
import { ForgetPastedKeys } from "@/components/admin/forget-pasted-keys";
import { WholeStyles } from "@/components/admin/whole-styles";

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <ForgetPastedKeys />
      <WholeStyles />
      {children}
    </>
  );
}
